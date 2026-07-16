import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { FileDown, Printer, Filter, Calendar, Search, RefreshCw, Landmark, User } from 'lucide-react';

export default function ReportsPage() {
  const getTodayDateString = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const [activeTab, setActiveTab] = useState('collected'); // 'collected' or 'pending'
  
  // Filter states
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState(getTodayDateString());
  const [loanType, setLoanType] = useState('all');

  // Customer filter states
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustDropdown, setShowCustDropdown] = useState(false);
  const [selectedCustomerText, setSelectedCustomerText] = useState('All Customers');

  // Employee/Staff filter states
  const [employees, setEmployees] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');

  // Data states
  const [collectedData, setCollectedData] = useState([]);
  const [pendingData, setPendingData] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isPrinting, setIsPrinting] = useState(false);
  const [fullPrintData, setFullPrintData] = useState([]);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 10;

  // Load customer directory and employees list on mount
  useEffect(() => {
    const fetchCustomersList = async () => {
      try {
        const data = await api.getCustomers();
        setCustomers(data);
      } catch (err) {
        console.error('Error fetching customers in reports:', err);
      }
    };
    const fetchEmployeesList = async () => {
      try {
        const data = await api.getUsers();
        setEmployees(data);
      } catch (err) {
        console.error('Error fetching employees in reports:', err);
      }
    };
    fetchCustomersList();
    fetchEmployeesList();
  }, []);

  // Filter customers matching text search query
  const filteredCustomers = customers.filter(c => {
    const q = customerSearch.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.customer_code.toLowerCase().includes(q)
    );
  });

  // Fetch report data based on active tab and filters
  const fetchReportData = async (pageNumber = currentPage) => {
    setLoading(true);
    setError('');
    const page = typeof pageNumber === 'number' ? pageNumber : 1;
    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      loanType,
      page: page,
      limit: pageSize,
      ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
      ...(selectedStaffId ? { staffId: selectedStaffId } : {})
    };

    try {
      if (activeTab === 'collected') {
        const res = await api.getCollectedReport(filters);
        setCollectedData(res.data || []);
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else if (activeTab === 'pending') {
        const res = await api.getPendingReport(filters);
        setPendingData(res.data || []);
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else {
        const res = await api.getAuditLogs({ page: page, limit: pageSize });
        setAuditLogs(res.data || []);
        setTotalItems(res.total || 0);
        setReportSummary(null);
      }
    } catch (err) {
      setError(err.message || 'Error fetching report.');
    } finally {
      setLoading(false);
    }
  };

  // Reset currentPage to 1 when tab or filters change
  useEffect(() => {
    setCurrentPage(1);
    if (currentPage === 1) {
      fetchReportData(1);
    }
  }, [activeTab, loanType, selectedCustomerId, selectedStaffId]);

  // Fetch when page changes
  useEffect(() => {
    fetchReportData(currentPage);
  }, [currentPage]);

  // Helper for CSV escaping
  const escapeCSV = (val) => {
    if (val === null || val === undefined) return '';
    let str = String(val);
    str = str.replace(/"/g, '""');
    if (str.includes(',') || str.includes('\n') || str.includes('"')) {
      return `"${str}"`;
    }
    return str;
  };

  // Export CSV Handler
  const handleExportCSV = async () => {
    let headers = [];
    let rows = [];
    let filename = '';

    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      loanType,
      ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
      ...(selectedStaffId ? { staffId: selectedStaffId } : {})
    };

    try {
      if (activeTab === 'collected') {
        const fullData = await api.getCollectedReport(filters);
        headers = ['Payment Date', 'Cust Name', 'Cust Code', 'Mobile', 'Loan Code', 'Loan Type', 'Collected (₹)', 'Cash Portion (₹)', 'UPI Portion (₹)', 'Mode', 'Bulk Group ID', 'Collector', 'Remarks'];
        rows = fullData.map(c => [
          c.payment_date.split(/[T ]/)[0],
          c.customer_name,
          c.customer_code,
          c.mobile,
          c.loan_code,
          c.loan_type,
          c.amount_received,
          c.amount_cash,
          c.amount_upi,
          c.payment_mode,
          c.collection_group || '',
          c.collector_name || 'Staff',
          c.remarks || ''
        ]);
        filename = `Collected_List_${new Date().toISOString().split('T')[0]}.csv`;
      } else if (activeTab === 'pending') {
        const fullData = await api.getPendingReport(filters);
        headers = ['Due Date', 'Cust Name', 'Cust Code', 'Mobile', 'Loan Code', 'Loan Type', 'EMI Due (₹)', 'Paid (₹)', 'Outstanding (₹)', 'Inst No', 'Disbursed By'];
        rows = fullData.map(p => [
          p.due_date.split(/[T ]/)[0],
          p.customer_name,
          p.customer_code,
          p.mobile,
          p.loan_code,
          p.loan_type,
          p.amount_due,
          p.amount_paid,
          parseFloat(p.amount_due) - parseFloat(p.amount_paid),
          `#${p.installment_number}`,
          p.disbursed_by_name || 'Staff'
        ]);
        filename = `Pending_Due_List_${new Date().toISOString().split('T')[0]}.csv`;
      } else {
        const fullData = await api.getAuditLogs();
        headers = ['Action Type', 'Date/Time', 'User (Staff)', 'Details'];
        rows = fullData.map(l => [
          l.action_type,
          new Date(l.action_date).toLocaleString('en-IN'),
          l.staff_name,
          l.details
        ]);
        filename = `Audit_Logs_${new Date().toISOString().split('T')[0]}.csv`;
      }

      const csvContent = "\uFEFF" // Include UTF-8 BOM
        + [headers.map(escapeCSV).join(","), ...rows.map(row => row.map(escapeCSV).join(","))].join("\n");
      
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Export CSV error:', err);
      alert('Error exporting CSV: ' + err.message);
    }
  };

  // Print PDF Trigger
  const handlePrint = async () => {
    setLoading(true);
    setError('');
    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      loanType,
      ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
      ...(selectedStaffId ? { staffId: selectedStaffId } : {})
    };

    try {
      let data = [];
      if (activeTab === 'collected') {
        const res = await api.getCollectedReport(filters);
        data = res.data || res;
      } else if (activeTab === 'pending') {
        const res = await api.getPendingReport(filters);
        data = res.data || res;
      } else {
        const res = await api.getAuditLogs();
        data = res.data || res;
      }
      setFullPrintData(data);
      setIsPrinting(true);

      // Short delay for React render cycle
      setTimeout(() => {
        window.print();
        setIsPrinting(false);
        setFullPrintData([]);
      }, 300);
    } catch (err) {
      console.error(err);
      setError('Failed to prepare printing data: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {/* Print Only Banner Header (Styled by CSS print query) */}
      <div className="print-banner">
        <h1 className="print-title">Gokulam Finance</h1>
        <div className="print-date">
          Report: {activeTab === 'collected' ? 'Collected Payments Ledger' : 'Outstanding / Pending Dues Ledger'}<br />
          Generated: {new Date().toLocaleString('en-IN')}<br />
          Filters: Loan Type = {loanType.toUpperCase()} | Range = {startDate || 'All'} to {endDate || 'All'}
        </div>
      </div>

      <div className="page-header no-print">
        <h1 className="page-title">Financial Reports</h1>
        <div className="action-buttons">
          <button className="btn btn-secondary" onClick={handleExportCSV} disabled={loading || (activeTab === 'collected' ? collectedData.length === 0 : pendingData.length === 0)}>
            <FileDown size={18} /> Export Excel
          </button>
          <button className="btn btn-primary" onClick={handlePrint} disabled={loading || (activeTab === 'collected' ? collectedData.length === 0 : pendingData.length === 0)}>
            <Printer size={18} /> Print PDF / Slip
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs no-print">
        <button
          className={`tab ${activeTab === 'collected' ? 'active' : ''}`}
          onClick={() => setActiveTab('collected')}
        >
          Collected List
        </button>
        <button
          className={`tab ${activeTab === 'pending' ? 'active' : ''}`}
          onClick={() => setActiveTab('pending')}
        >
          Pending List
        </button>
        <button
          className={`tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          Audit Logs
        </button>
      </div>

      {/* Filter toolbar */}
      {activeTab !== 'logs' && (
        <div className="card report-toolbar no-print">
          <div className="filters-wrapper">
            <div className="filter-group">
              <span className="filter-label"><Calendar size={16} /> From:</span>
              <input
                type="date"
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="filter-group">
              <span className="filter-label"><Calendar size={16} /> To:</span>
              <input
                type="date"
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="filter-group">
              <span className="filter-label"><Filter size={16} /> Type:</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={loanType}
                onChange={(e) => setLoanType(e.target.value)}
              >
                <option value="all">All Chits</option>
                <option value="weekly">Weekly Chit</option>
                <option value="monthly">Monthly Chit</option>
              </select>
            </div>

            {/* Customer Search Filter */}
            <div className="filter-group" style={{ position: 'relative', minWidth: '220px' }}>
              <span className="filter-label"><User size={16} /> Customer:</span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
                <input
                  type="text"
                  className="form-control"
                  style={{ padding: '0.4rem 2rem 0.4rem 0.65rem', fontSize: '0.85rem' }}
                  placeholder="All Customers"
                  value={showCustDropdown ? customerSearch : selectedCustomerText}
                  onFocus={() => {
                    setCustomerSearch('');
                    setShowCustDropdown(true);
                  }}
                  onChange={(e) => {
                    if (!showCustDropdown) setShowCustDropdown(true);
                    setCustomerSearch(e.target.value);
                  }}
                  onBlur={() => {
                    setTimeout(() => setShowCustDropdown(false), 200);
                  }}
                />
                {selectedCustomerId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId('');
                      setSelectedCustomerText('All Customers');
                      setCustomerSearch('');
                    }}
                    style={{
                      position: 'absolute',
                      right: '8px',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      color: 'var(--text-muted)'
                    }}
                  >
                    &times;
                  </button>
                ) : (
                  <span style={{ position: 'absolute', right: '10px', pointerEvents: 'none', fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                    &#9662;
                  </span>
                )}
              </div>

              {showCustDropdown && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--border-radius-sm)',
                    boxShadow: 'var(--card-shadow)',
                    zIndex: 200,
                    maxHeight: '180px',
                    overflowY: 'auto',
                    marginTop: '4px'
                  }}
                >
                  <div
                    onClick={() => {
                      setSelectedCustomerId('');
                      setSelectedCustomerText('All Customers');
                      setShowCustDropdown(false);
                    }}
                    style={{
                      padding: '0.5rem 0.75rem',
                      cursor: 'pointer',
                      borderBottom: '1px solid var(--bg-tertiary)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      color: 'var(--primary)'
                    }}
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    [All Customers]
                  </div>
                  {filteredCustomers.length === 0 ? (
                    <div style={{ padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      No matches
                    </div>
                  ) : (
                    filteredCustomers.map(c => (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedCustomerId(c.id.toString());
                          setSelectedCustomerText(`${c.name} (${c.customer_code})`);
                          setShowCustDropdown(false);
                        }}
                        style={{
                          padding: '0.5rem 0.75rem',
                          cursor: 'pointer',
                          borderBottom: '1px solid var(--bg-tertiary)',
                          fontSize: '0.85rem'
                        }}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={(e) => e.target.style.backgroundColor = 'var(--bg-tertiary)'}
                        onMouseLeave={(e) => e.target.style.backgroundColor = 'transparent'}
                      >
                        <strong>{c.name}</strong> <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({c.customer_code})</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Staff / Employee Filter */}
            <div className="filter-group">
              <span className="filter-label"><User size={16} /> Employee:</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem', minWidth: '150px' }}
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
              >
                <option value="">All Staff</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchReportData(1); }} disabled={loading}>
            {loading ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : 'Apply Filters'}
          </button>
        </div>
      )}

      {error && <div className="alert alert-danger no-print">{error}</div>}

      {/* Financial Summary Dashboard Cards */}
      {reportSummary && activeTab !== 'logs' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '1rem',
          marginBottom: '1.5rem'
        }}>
          {activeTab === 'collected' ? (
            <>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Collections</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalCollected).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Cash Collections</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalCash).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>UPI Collections</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalUpi).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--danger)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Outstanding Dues</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--danger)' }}>₹{parseFloat(reportSummary.totalOutstanding).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Expected Due</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalDue).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Collected/Paid Portion</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalPaid).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          )}
        </div>
      )}

      {/* Report Table */}
      {(() => {
        const getActiveData = () => {
          if (activeTab === 'collected') return collectedData;
          if (activeTab === 'pending') return pendingData;
          return auditLogs;
        };

        const activeData = getActiveData();
        const totalPages = Math.ceil(totalItems / pageSize) || 1;
        const startIndex = (currentPage - 1) * pageSize;
        const endIndex = Math.min(startIndex + pageSize, totalItems);
        const paginatedData = isPrinting ? fullPrintData : activeData;

        return (
          <>
            {loading ? (
              <div className="empty-state">
                <RefreshCw className="empty-icon" size={24} style={{ animation: 'spin 1.5s linear infinite' }} />
                <p>Compiling database ledger entries...</p>
              </div>
            ) : activeTab === 'collected' ? (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">Collected Payments Ledger</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Customer Name</th>
                        <th>Code</th>
                        <th>Loan Code</th>
                        <th>Type</th>
                        <th>Amount (₹)</th>
                        <th>Cash Portion</th>
                        <th>UPI Portion</th>
                        <th>Mode</th>
                        <th className="no-print">Collector</th>
                        <th className="no-print">Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="11" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            No collection records found for matching filters.
                          </td>
                        </tr>
                      ) : (
                        paginatedData.map(c => (
                          <tr key={c.id}>
                            <td>{c.payment_date.split(/[T ]/)[0]}</td>
                            <td><strong>{c.customer_name}</strong></td>
                            <td><span className="badge badge-info">{c.customer_code}</span></td>
                            <td><span className="badge badge-info">{c.loan_code}</span></td>
                            <td style={{ textTransform: 'capitalize' }}>{c.loan_type}</td>
                            <td><strong>₹{c.amount_received}</strong></td>
                            <td>₹{c.amount_cash}</td>
                            <td>₹{c.amount_upi}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'center' }}>
                                <span className={`badge badge-${
                                  c.payment_mode === 'Cash' ? 'success' : (c.payment_mode === 'UPI' ? 'info' : 'warning')
                                }`}>
                                  {c.payment_mode}
                                </span>
                                {c.collection_group && (
                                  <span className="badge badge-secondary" style={{ fontSize: '0.65rem', padding: '0.1rem 0.25rem' }} title={`Group ID: ${c.collection_group}`}>
                                    Bulk Pay
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="no-print">{c.collector_name || 'Staff'}</td>
                            <td className="no-print" style={{ fontSize: '0.8rem', maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {c.remarks || '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                {totalItems > pageSize && (
                  <div className="pagination-container no-print">
                    <div className="pagination-info">
                      Showing {startIndex + 1} to {endIndex} of {totalItems} entries
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        Prev
                      </button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                        <button
                          key={page}
                          className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                          onClick={() => setCurrentPage(page)}
                        >
                          {page}
                        </button>
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === 'pending' ? (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">Outstanding / Pending Dues Ledger</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Due Date</th>
                        <th>Customer Name</th>
                        <th>Code</th>
                        <th>Loan Code</th>
                        <th>Type</th>
                        <th>EMI Due (₹)</th>
                        <th>EMI Paid (₹)</th>
                        <th>Outstanding (₹)</th>
                        <th>Inst No.</th>
                        <th className="no-print">Disbursed By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="10" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            No pending due records found for matching filters.
                          </td>
                        </tr>
                      ) : (
                        paginatedData.map(p => {
                          const outstanding = parseFloat(p.amount_due) - parseFloat(p.amount_paid);
                          return (
                            <tr key={p.id}>
                              <td>{p.due_date.split(/[T ]/)[0]}</td>
                              <td><strong>{p.customer_name}</strong></td>
                              <td><span className="badge badge-info">{p.customer_code}</span></td>
                              <td><span className="badge badge-info">{p.loan_code}</span></td>
                              <td style={{ textTransform: 'capitalize' }}>{p.loan_type}</td>
                              <td>₹{p.amount_due}</td>
                              <td>₹{p.amount_paid}</td>
                              <td style={{ color: 'var(--danger)', fontWeight: 700 }}>₹{outstanding}</td>
                              <td><span className="badge badge-warning">#{p.installment_number}</span></td>
                              <td className="no-print">{p.disbursed_by_name || 'Staff'}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                {totalItems > pageSize && (
                  <div className="pagination-container no-print">
                    <div className="pagination-info">
                      Showing {startIndex + 1} to {endIndex} of {totalItems} entries
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        Prev
                      </button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                        <button
                          key={page}
                          className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                          onClick={() => setCurrentPage(page)}
                        >
                          {page}
                        </button>
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">Audit Logs / History</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date & Time</th>
                        <th>Action Type</th>
                        <th>Performed By (Staff)</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            No audit logs found.
                          </td>
                        </tr>
                      ) : (
                        paginatedData.map((log, index) => (
                          <tr key={index}>
                            <td>{new Date(log.action_date).toLocaleString('en-IN')}</td>
                            <td>
                              <span className={`badge badge-${
                                log.action_type.includes('Register') ? 'info' : (log.action_type.includes('Disbursed') ? 'warning' : 'success')
                              }`}>
                                {log.action_type}
                              </span>
                            </td>
                            <td><strong>{log.staff_name}</strong></td>
                            <td>{log.details}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                {totalItems > pageSize && (
                  <div className="pagination-container no-print">
                    <div className="pagination-info">
                      Showing {startIndex + 1} to {endIndex} of {totalItems} entries
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        Prev
                      </button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                        <button
                          key={page}
                          className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                          onClick={() => setCurrentPage(page)}
                        >
                          {page}
                        </button>
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        );
      })()}
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
