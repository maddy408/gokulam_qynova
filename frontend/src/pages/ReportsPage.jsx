import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { FileDown, Printer, Filter, Calendar, Search, RefreshCw, Landmark, User } from 'lucide-react';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import { getPaginationRange } from '../utils/pagination';

export default function ReportsPage() {
  const { t, lang } = useLanguage();
  const getTodayDateString = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const [activeTab, setActiveTab] = useState('collected'); // 'collected', 'pending', 'pending_summary', or 'logs'
  
  // Filter states
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState(getTodayDateString());
  const [loanType, setLoanType] = useState('all');

  // Customer filter states
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustDropdown, setShowCustDropdown] = useState(false);
  const [selectedCustomerText, setSelectedCustomerText] = useState('');

  // Member filter states
  const [employees, setEmployees] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');

  // Data states
  const [collectedData, setCollectedData] = useState([]);
  const [pendingData, setPendingData] = useState([]);
  const [pendingSummaryData, setPendingSummaryData] = useState([]);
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
      } else if (activeTab === 'pending_summary') {
        const res = await api.getPendingSummaryReport(filters);
        setPendingSummaryData(res.data || []);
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

  // Export CSV Handler (Exports ALL records across all pages)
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
        const fullRes = await api.getCollectedReport(filters);
        const fullData = Array.isArray(fullRes) ? fullRes : (fullRes.data || []);
        headers = [t.date, t.fullName, t.customerCode, t.mobileNumber, t.loanCode, t.loanType, t.collectionAmount, t.cashPortion, t.upiPortion, t.mode, t.batchCode, t.collectedBy, t.remarks];
        rows = fullData.map(c => [
          c.payment_date ? c.payment_date.split(/[T ]/)[0] : '',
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
          (c.collector_name && c.collector_name !== 'Staff' && c.collector_name !== 'Employee') ? c.collector_name : t.member,
          c.remarks || ''
        ]);
        filename = `Collected_List_All_${new Date().toISOString().split('T')[0]}.csv`;
      } else if (activeTab === 'pending') {
        const fullRes = await api.getPendingReport(filters);
        const fullData = Array.isArray(fullRes) ? fullRes : (fullRes.data || []);
        headers = [t.dueDate, t.fullName, t.customerCode, t.mobileNumber, t.loanCode, t.loanType, t.emiAmount, t.paidAmount, t.outstandingAmount, t.installmentNo, t.disbursedBy];
        rows = fullData.map(p => [
          p.due_date ? p.due_date.split(/[T ]/)[0] : '',
          p.customer_name,
          p.customer_code,
          p.mobile,
          p.loan_code,
          p.loan_type,
          p.amount_due,
          p.amount_paid,
          parseFloat(p.amount_due || 0) - parseFloat(p.amount_paid || 0),
          `#${p.installment_number}`,
          (p.disbursed_by_name && p.disbursed_by_name !== 'Staff' && p.disbursed_by_name !== 'Employee') ? p.disbursed_by_name : t.member
        ]);
        filename = `Pending_Due_List_All_${new Date().toISOString().split('T')[0]}.csv`;
      } else if (activeTab === 'pending_summary') {
        const fullRes = await api.getPendingSummaryReport(filters);
        const fullData = Array.isArray(fullRes) ? fullRes : (fullRes.data || []);
        headers = [t.fullName, t.customerCode, t.mobileNumber, t.nominee, t.loanCode, t.loanType, t.totalLoanAmount, t.disbursedAmountText, t.paidAmount, t.remainingUndisbursedBalance, 'Pending EMIs'];
        rows = fullData.map(p => [
          p.customer_name,
          p.customer_code,
          p.mobile,
          p.nominee_name || '',
          p.loan_code,
          p.loan_type,
          p.loan_amount,
          p.disbursed_amount,
          p.total_paid,
          p.pending_amount,
          p.pending_emi_count
        ]);
        filename = `Pending_Collections_By_Customer_All_${new Date().toISOString().split('T')[0]}.csv`;
      } else {
        const fullRes = await api.getAuditLogs();
        const fullData = Array.isArray(fullRes) ? fullRes : (fullRes.data || []);
        headers = [t.auditAction, t.auditDateTime, t.auditUser, t.auditDetails];
        rows = fullData.map(l => [
          l.action_type,
          new Date(l.action_date).toLocaleString('en-IN'),
          l.staff_name,
          l.details
        ]);
        filename = `Audit_Logs_All_${new Date().toISOString().split('T')[0]}.csv`;
      }

      const csvContent = "\uFEFF"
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
      alert('CSV Export error: ' + err.message);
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
      } else if (activeTab === 'pending_summary') {
        const res = await api.getPendingSummaryReport(filters);
        data = res.data || res;
      } else {
        const res = await api.getAuditLogs();
        data = res.data || res;
      }
      setFullPrintData(data);
      setIsPrinting(true);

      setTimeout(() => {
        window.print();
        setIsPrinting(false);
        setFullPrintData([]);
      }, 300);
    } catch (err) {
      console.error(err);
      setError('Print preparation error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {/* Print Only Banner Header - Official Banking Statement Style */}
      <div className="print-banner">
        <div className="print-header-top">
          <div>
            <div className="print-company-name">GOKULAM FINANCE</div>
            <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px', fontWeight: 600 }}>OFFICIAL FINANCIAL LEDGER & STATEMENT REPORT</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="print-doc-title">
              {activeTab === 'collected'
                ? (lang === 'ta' ? 'வசூல் அறிக்கை' : 'COLLECTION REPORT STATEMENT')
                : activeTab === 'pending'
                ? (lang === 'ta' ? 'நிலுவை அறிக்கை' : 'PENDING SCHEDULE REPORT')
                : activeTab === 'pending_summary'
                ? (lang === 'ta' ? 'வசூல் செய்ய வேண்டிய நிலுவைகள் (வாடிக்கையாளர்)' : 'PENDING COLLECTIONS BY CUSTOMER')
                : (lang === 'ta' ? 'தணிக்கை பதிவு' : 'AUDIT LOGS REPORT')}
            </div>
            <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px' }}>
              <strong>Date:</strong> {new Date().toLocaleDateString('en-IN')} {new Date().toLocaleTimeString('en-IN')}
            </div>
          </div>
        </div>

        <div className="print-meta-grid">
          <div className="print-meta-item">
            <strong>{t.loanType}:</strong> {loanType.toUpperCase()}
          </div>
          {activeTab !== 'pending_summary' && (
            <div className="print-meta-item">
              <strong>Period:</strong> {startDate || 'All'} to {endDate || 'All'}
            </div>
          )}
          {selectedCustomerText && (
            <div className="print-meta-item">
              <strong>{t.navCustomers}:</strong> {selectedCustomerText}
            </div>
          )}
          <div className="print-meta-item">
            <strong>Total Records:</strong> {totalItems} {t.entries}
          </div>
        </div>
      </div>

      <div className="page-header no-print">
        <h1 className="page-title">{t.navReports}</h1>
        <div className="action-buttons">
          <button className="btn btn-secondary" onClick={handleExportCSV} disabled={loading}>
            <FileDown size={18} /> {t.exportExcel}
          </button>
          {/* Print PDF commented out for now - can be enabled in future
          <button className="btn btn-primary" onClick={handlePrint} disabled={loading}>
            <Printer size={18} /> {t.printPDF}
          </button>
          */}
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs no-print">
        <button
          className={`tab ${activeTab === 'collected' ? 'active' : ''}`}
          onClick={() => setActiveTab('collected')}
        >
          {t.collectedReport}
        </button>
        <button
          className={`tab ${activeTab === 'pending' ? 'active' : ''}`}
          onClick={() => setActiveTab('pending')}
        >
          {t.pendingReport}
        </button>
        <button
          className={`tab ${activeTab === 'pending_summary' ? 'active' : ''}`}
          onClick={() => setActiveTab('pending_summary')}
        >
          📋 {lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை (வாடிக்கையாளர்)' : 'Pending Collections (By Customer)'}
        </button>
        <button
          className={`tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          {t.auditLogs}
        </button>
      </div>

      {/* Filters Card */}
      {activeTab !== 'logs' && (
        <div className="card no-print" style={{ padding: '1rem', marginBottom: '1rem', display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {activeTab !== 'pending_summary' && (
              <>
                <div className="filter-group">
                  <span className="filter-label"><Calendar size={16} /> {t.fromDate}:</span>
                  <FormattedDateInput
                    className="form-control"
                    style={{ padding: '0.4rem 0.65rem' }}
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label"><Calendar size={16} /> {t.endDate}:</span>
                  <FormattedDateInput
                    className="form-control"
                    style={{ padding: '0.4rem 0.65rem' }}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
              </>
            )}
            <div className="filter-group">
              <span className="filter-label"><Filter size={16} /> {t.loanType}:</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={loanType}
                onChange={(e) => setLoanType(e.target.value)}
              >
                <option value="all">{t.allChits}</option>
                <option value="weekly">{t.weekly}</option>
                <option value="monthly">{t.monthly}</option>
              </select>
            </div>

            {/* Customer Search Filter */}
            <div className="filter-group" style={{ position: 'relative', minWidth: '220px' }}>
              <span className="filter-label"><User size={16} /> {t.navCustomers}:</span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
                <input
                  type="text"
                  className="form-control"
                  style={{ padding: '0.4rem 2rem 0.4rem 0.65rem', fontSize: '0.85rem' }}
                  placeholder={t.allCustomers}
                  value={showCustDropdown ? customerSearch : (selectedCustomerText || t.allCustomers)}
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
                      setSelectedCustomerText('');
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
                      setSelectedCustomerText('');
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
                    [{t.allCustomers}]
                  </div>
                  {filteredCustomers.length === 0 ? (
                    <div style={{ padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {t.noLoansFound}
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

            {/* Member Filter */}
            <div className="filter-group">
              <span className="filter-label"><User size={16} /> {t.userLabel}</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem', minWidth: '150px' }}
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
              >
                <option value="">{t.allUsers}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({(emp.role?.toLowerCase() === 'employee' || emp.role?.toLowerCase() === 'staff') ? t.member : emp.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchReportData(1); }} disabled={loading}>
            {loading ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : t.applyFilters}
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
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalCollection}</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalCollected).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.cashCollection}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalCash).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.upiCollection}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalUpi).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : activeTab === 'pending' ? (
            <>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--danger)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalOutstandingDue}</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--danger)' }}>₹{parseFloat(reportSummary.totalOutstanding).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalExpectedDue}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalDue).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.paidPartialAmount}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalPaid).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்தக் கடன்கள்' : 'Total Active Loans'}</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--primary)' }}>{reportSummary.totalLoans || 0}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்தக் கடன் தொகை' : 'Total Loan Amount'}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalLoanAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்த வசூலான தொகை' : 'Total Collected So Far'}</span>
                <strong style={{ fontSize: '1.25rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalPaid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--danger)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'வசூல் செய்ய வேண்டிய நிலுவை' : 'Pending Amount To Collect'}</span>
                <strong style={{ fontSize: '1.5rem', color: 'var(--danger)' }}>₹{parseFloat(reportSummary.totalPending || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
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
          if (activeTab === 'pending_summary') return pendingSummaryData;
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
                <p>{t.loading}</p>
              </div>
            ) : activeTab === 'collected' ? (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">{t.collectedPaymentsLedger}</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t.date}</th>
                        <th>{t.fullName}</th>
                        <th>{t.nominee}</th>
                        <th>{t.customerCode}</th>
                        <th>{t.loanCode}</th>
                        <th>{t.loanType}</th>
                        <th>{t.collectionAmount}</th>
                        <th>{t.cashPortion}</th>
                        <th>{t.upiPortion}</th>
                        <th>{t.mode}</th>
                        <th className="no-print">{t.collectedBy}</th>
                        <th className="no-print">{t.remarks}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="12" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {t.noCollectionRecords}
                          </td>
                        </tr>
                      ) : (
                        paginatedData.map(c => (
                          <tr key={c.id}>
                            <td>{formatDate(c.payment_date)}</td>
                            <td><strong>{c.customer_name}</strong></td>
                            <td>{c.nominee_name || '-'}</td>
                            <td><span className="badge badge-info">{c.customer_code}</span></td>
                            <td><span className="badge badge-info">{c.loan_code}</span></td>
                            <td style={{ textTransform: 'capitalize' }}>{c.loan_type === 'weekly' ? t.weekly : t.monthly}</td>
                            <td><strong>₹{c.amount_received}</strong></td>
                            <td>₹{c.amount_cash}</td>
                            <td>₹{c.amount_upi}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'center' }}>
                                <span className={`badge badge-${
                                  c.payment_mode === 'Cash' ? 'success' : (c.payment_mode === 'UPI' ? 'info' : 'warning')
                                }`}>
                                  {c.payment_mode === 'Cash' ? t.cash : (c.payment_mode === 'UPI' ? t.upi : t.split)}
                                </span>
                                {c.collection_group && (
                                  <span className="badge badge-secondary" style={{ fontSize: '0.65rem', padding: '0.1rem 0.25rem' }} title={`Group ID: ${c.collection_group}`}>
                                    {t.bulkCollection}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="no-print">{(c.collector_name && c.collector_name !== 'Staff' && c.collector_name !== 'Employee') ? c.collector_name : t.member}</td>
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
                      {t.showing} {startIndex + 1} - {endIndex} ({totalItems} {t.entries})
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        {t.prev}
                      </button>
                      {getPaginationRange(currentPage, totalPages).map((page, index) => (
                        page === '...' ? (
                          <span key={`ellipsis-${index}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '32px', height: '32px', color: 'var(--text-secondary)' }}>...</span>
                        ) : (
                          <button
                            key={page}
                            className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        )
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        {t.next}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === 'pending' ? (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">{t.pendingDuesLedger}</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t.dueDate}</th>
                        <th>{t.fullName}</th>
                        <th>{t.nominee}</th>
                        <th>{t.customerCode}</th>
                        <th>{t.loanCode}</th>
                        <th>{t.loanType}</th>
                        <th>{t.emiAmount}</th>
                        <th>{t.paidAmount}</th>
                        <th>{t.outstandingAmount}</th>
                        <th>{t.installmentNo}</th>
                        <th className="no-print">{t.disbursedBy}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="11" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {t.noPendingRecords}
                          </td>
                        </tr>
                      ) : (
                        paginatedData.map(p => {
                          const outstanding = parseFloat(p.amount_due) - parseFloat(p.amount_paid);
                          return (
                            <tr key={p.id}>
                              <td>{formatDate(p.due_date)}</td>
                              <td><strong>{p.customer_name}</strong></td>
                              <td>{p.nominee_name || '-'}</td>
                              <td><span className="badge badge-info">{p.customer_code}</span></td>
                              <td><span className="badge badge-info">{p.loan_code}</span></td>
                              <td style={{ textTransform: 'capitalize' }}>{p.loan_type === 'weekly' ? t.weekly : t.monthly}</td>
                              <td>₹{p.amount_due}</td>
                              <td>₹{p.amount_paid}</td>
                              <td style={{ color: 'var(--danger)', fontWeight: 700 }}>₹{outstanding}</td>
                              <td><span className="badge badge-warning">#{p.installment_number}</span></td>
                              <td className="no-print">{(p.disbursed_by_name && p.disbursed_by_name !== 'Staff' && p.disbursed_by_name !== 'Employee') ? p.disbursed_by_name : t.member}</td>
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
                      {t.showing} {startIndex + 1} - {endIndex} ({totalItems} {t.entries})
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        {t.prev}
                      </button>
                      {getPaginationRange(currentPage, totalPages).map((page, index) => (
                        page === '...' ? (
                          <span key={`ellipsis-${index}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '32px', height: '32px', color: 'var(--text-secondary)' }}>...</span>
                        ) : (
                          <button
                            key={page}
                            className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        )
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        {t.next}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === 'pending_summary' ? (() => {
              // Pre-compute rowSpan map for customer grouping
              const customerRowSpans = [];
              let spanIdx = 0;
              while (spanIdx < paginatedData.length) {
                const currentCustId = paginatedData[spanIdx].customer_id;
                let spanCount = 1;
                while (
                  spanIdx + spanCount < paginatedData.length &&
                  paginatedData[spanIdx + spanCount].customer_id === currentCustId
                ) {
                  spanCount++;
                }
                customerRowSpans[spanIdx] = { span: spanCount, skip: false };
                for (let k = 1; k < spanCount; k++) {
                  customerRowSpans[spanIdx + k] = { span: 0, skip: true };
                }
                spanIdx += spanCount;
              }

              return (
                <div className="card" style={{ margin: 0, padding: '1rem' }}>
                  <h3 className="card-title print-only">{lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை (வாடிக்கையாளர் வாரியாக)' : 'Pending Collections List (By Customer)'}</h3>
                  <div className="table-wrapper">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>{t.fullName}</th>
                          <th>{t.customerCode}</th>
                          <th>{t.mobileNumber}</th>
                          <th>{t.nominee}</th>
                          <th>{t.loanCode} & {t.loanType}</th>
                          <th>{t.totalLoanAmount}</th>
                          <th>{t.disbursedAmountText}</th>
                          <th>{t.paidAmount}</th>
                          <th>{lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை' : 'Pending to Collect'}</th>
                          <th>{lang === 'ta' ? 'நிலுவை தவணைகள்' : 'Pending EMIs'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedData.length === 0 ? (
                          <tr>
                            <td colSpan="10" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                              {t.noPendingRecords}
                            </td>
                          </tr>
                        ) : (
                          paginatedData.map((row, index) => (
                            <tr key={row.loan_id}>
                              {!customerRowSpans[index].skip && (
                                <>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      fontWeight: 700,
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.customer_name}
                                    {customerRowSpans[index].span > 1 && (
                                      <div style={{ fontSize: '0.7rem', color: 'var(--primary)', fontWeight: 600, marginTop: '2px' }}>
                                        ({customerRowSpans[index].span} {lang === 'ta' ? 'கடன்கள்' : 'Loans'})
                                      </div>
                                    )}
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    <span className="badge badge-info">{row.customer_code}</span>
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.mobile}
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.nominee_name || '-'}
                                  </td>
                                </>
                              )}
                              <td>
                                <span className="badge badge-primary">{row.loan_code}</span>{' '}
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                  ({row.loan_type === 'weekly' ? (lang === 'ta' ? 'வாராந்திரம்' : 'Weekly') : (lang === 'ta' ? 'மாதாந்திரம்' : 'Monthly')})
                                </span>
                              </td>
                              <td>₹{row.loan_amount.toLocaleString('en-IN')}</td>
                              <td>₹{row.disbursed_amount.toLocaleString('en-IN')}</td>
                              <td style={{ color: 'var(--success)', fontWeight: 700 }}>₹{row.total_paid.toLocaleString('en-IN')}</td>
                              <td style={{ color: 'var(--danger)', fontWeight: 700 }}>₹{row.pending_amount.toLocaleString('en-IN')}</td>
                              <td>
                                <span className="badge badge-warning">
                                  {row.pending_emi_count} {lang === 'ta' ? 'தவணைகள்' : 'EMIs'}
                                </span>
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
                        {t.showing} {startIndex + 1} - {endIndex} ({totalItems} {t.entries})
                      </div>
                      <div className="pagination-buttons">
                        <button
                          className="pagination-btn"
                          onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                          disabled={currentPage === 1}
                        >
                          {t.prev}
                        </button>
                        {getPaginationRange(currentPage, totalPages).map((page, index) => (
                          page === '...' ? (
                            <span key={`ellipsis-${index}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '32px', height: '32px', color: 'var(--text-secondary)' }}>...</span>
                          ) : (
                            <button
                              key={page}
                              className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                              onClick={() => setCurrentPage(page)}
                            >
                              {page}
                            </button>
                          )
                        ))}
                        <button
                          className="pagination-btn"
                          onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                          disabled={currentPage === totalPages}
                        >
                          {t.next}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })() : (
              <div className="card" style={{ margin: 0, padding: '1rem' }}>
                <h3 className="card-title print-only">{t.auditLogsLedger}</h3>
                <div className="table-wrapper">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t.auditDateTime}</th>
                        <th>{t.auditAction}</th>
                        <th>{t.auditUser}</th>
                        <th>{t.auditDetails}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.length === 0 ? (
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {t.noPendingRecords}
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
                            <td><strong>{(log.staff_name && log.staff_name !== 'Staff' && log.staff_name !== 'Employee') ? log.staff_name : t.member}</strong></td>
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
                      {t.showing} {startIndex + 1} - {endIndex} ({totalItems} {t.entries})
                    </div>
                    <div className="pagination-buttons">
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        {t.prev}
                      </button>
                      {getPaginationRange(currentPage, totalPages).map((page, index) => (
                        page === '...' ? (
                          <span key={`ellipsis-${index}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '32px', height: '32px', color: 'var(--text-secondary)' }}>...</span>
                        ) : (
                          <button
                            key={page}
                            className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        )
                      ))}
                      <button
                        className="pagination-btn"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                        disabled={currentPage === totalPages}
                      >
                        {t.next}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Print Only Official Verification Signatures & Legal Disclaimer */}
            <div className="print-only">
              <div className="print-footer-signatures">
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'தயாரித்தவர் கையொப்பம்' : 'PREPARED BY'}</div>
                </div>
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'சரிபார்த்தவர் கையொப்பம்' : 'VERIFIED BY'}</div>
                </div>
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'அதிகாரப்பூர்வ கையொப்பம் & முத்திரை' : 'AUTHORIZED SIGNATORY & SEAL'}</div>
                </div>
              </div>
              <div className="print-disclaimer">
                This is an official computer-generated financial statement report from Gokulam Finance System. Generated on {new Date().toLocaleString('en-IN')}. Page 1 of 1.
              </div>
            </div>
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
