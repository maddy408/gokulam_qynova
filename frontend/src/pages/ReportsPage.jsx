import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { FileDown, Printer, Filter, Calendar, Search, RefreshCw, Landmark } from 'lucide-react';

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState('collected'); // 'collected' or 'pending'
  
  // Filter states
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loanType, setLoanType] = useState('all');

  // Data states
  const [collectedData, setCollectedData] = useState([]);
  const [pendingData, setPendingData] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 10;

  // Fetch report data based on active tab and filters
  const fetchReportData = async (pageNumber = currentPage) => {
    setLoading(true);
    setError('');
    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      loanType,
      page: pageNumber,
      limit: pageSize
    };

    try {
      if (activeTab === 'collected') {
        const res = await api.getCollectedReport(filters);
        setCollectedData(res.data || []);
        setTotalItems(res.total || 0);
      } else if (activeTab === 'pending') {
        const res = await api.getPendingReport(filters);
        setPendingData(res.data || []);
        setTotalItems(res.total || 0);
      } else {
        const res = await api.getAuditLogs({ page: pageNumber, limit: pageSize });
        setAuditLogs(res.data || []);
        setTotalItems(res.total || 0);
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
  }, [activeTab, loanType]);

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
      loanType
    };

    try {
      if (activeTab === 'collected') {
        const fullData = await api.getCollectedReport(filters);
        headers = ['Payment Date', 'Cust Name', 'Cust Code', 'Mobile', 'Loan Code', 'Loan Type', 'Collected (₹)', 'Cash Portion (₹)', 'UPI Portion (₹)', 'Mode', 'Collector', 'Remarks'];
        rows = fullData.map(c => [
          c.payment_date.split('T')[0],
          c.customer_name,
          c.customer_code,
          c.mobile,
          c.loan_code,
          c.loan_type,
          c.amount_received,
          c.amount_cash,
          c.amount_upi,
          c.payment_mode,
          c.collector_name || 'Staff',
          c.remarks || ''
        ]);
        filename = `Collected_List_${new Date().toISOString().split('T')[0]}.csv`;
      } else if (activeTab === 'pending') {
        const fullData = await api.getPendingReport(filters);
        headers = ['Due Date', 'Cust Name', 'Cust Code', 'Mobile', 'Loan Code', 'Loan Type', 'EMI Due (₹)', 'Paid (₹)', 'Outstanding (₹)', 'Inst No', 'Disbursed By'];
        rows = fullData.map(p => [
          p.due_date.split('T')[0],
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
  const handlePrint = () => {
    window.print();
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
          </div>

          <button className="btn btn-secondary btn-sm" onClick={fetchReportData} disabled={loading}>
            {loading ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : 'Apply Filters'}
          </button>
        </div>
      )}

      {error && <div className="alert alert-danger no-print">{error}</div>}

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
        const paginatedData = activeData;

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
                            <td>{c.payment_date.split('T')[0]}</td>
                            <td><strong>{c.customer_name}</strong></td>
                            <td><span className="badge badge-info">{c.customer_code}</span></td>
                            <td><span className="badge badge-info">{c.loan_code}</span></td>
                            <td style={{ textTransform: 'capitalize' }}>{c.loan_type}</td>
                            <td><strong>₹{c.amount_received}</strong></td>
                            <td>₹{c.amount_cash}</td>
                            <td>₹{c.amount_upi}</td>
                            <td>
                              <span className={`badge badge-${
                                c.payment_mode === 'Cash' ? 'success' : (c.payment_mode === 'UPI' ? 'info' : 'warning')
                              }`}>
                                {c.payment_mode}
                              </span>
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
                              <td>{p.due_date.split('T')[0]}</td>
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
