import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  User,
  Phone,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  Calendar,
  IndianRupee,
  Printer,
  FileDown,
  FileSpreadsheet,
  X,
  AlertCircle,
  RefreshCw,
  Award,
  History,
  ArrowUpRight,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDate } from '../utils/dateFormatter';
import { printReport, downloadReportPdf, exportReportExcel } from '../utils/reportExport';

const formatHistoryDate = (val) => {
  if (!val) return 'Not Available';
  const formatted = formatDate(val);
  return formatted && formatted !== '-' ? formatted : 'Not Available';
};

const formatMoney = (val) => {
  const num = parseFloat(val);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

export default function CustomerChitHistory({ customerType = 'normal', onOpenLoan = null }) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);

  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [expandedChitIds, setExpandedChitIds] = useState({});

  const containerRef = useRef(null);
  const abortRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Reset when switching between normal and special collection pages
  useEffect(() => {
    setQuery('');
    setSuggestions([]);
    setShowDropdown(false);
    setSelectedCustomer(null);
    setHistoryData(null);
    setHistoryError('');
    setExpandedChitIds({});
  }, [customerType]);

  // Debounced live customer search while typing
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    // If the input already matches the selected customer label, don't re-open dropdown
    if (selectedCustomer && trimmed === `${selectedCustomer.name}${selectedCustomer.mobile ? ` (${selectedCustomer.mobile})` : ''}`.trim()) {
      return;
    }

    const timer = setTimeout(async () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setSearching(true);
      try {
        const res = await api.searchCustomers(trimmed, {
          customerType: customerType === 'special' ? 'special' : undefined,
          limit: 20,
          signal: controller.signal,
        });
        setSuggestions(Array.isArray(res) ? res : []);
        setShowDropdown(true);
        setHighlightedIdx(-1);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setSearching(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [query, customerType, selectedCustomer]);

  const handleSelectCustomer = async (cust) => {
    setSelectedCustomer(cust);
    setQuery(`${cust.name}${cust.mobile ? ` (${cust.mobile})` : ''}`);
    setShowDropdown(false);
    setSuggestions([]);
    setHistoryError('');
    setLoadingHistory(true);
    setExpandedChitIds({});

    try {
      const data = await api.getCustomerChitHistory(cust.id);
      setHistoryData(data);
    } catch (err) {
      setHistoryError(err.message || 'Failed to load customer chit history');
      setHistoryData(null);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleClear = () => {
    setQuery('');
    setSuggestions([]);
    setShowDropdown(false);
    setSelectedCustomer(null);
    setHistoryData(null);
    setHistoryError('');
    setExpandedChitIds({});
  };

  const toggleChitExpand = (chitId) => {
    setExpandedChitIds((prev) => ({
      ...prev,
      [chitId]: !prev[chitId],
    }));
  };

  const handleKeyDown = (e) => {
    if (!showDropdown || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIdx >= 0) {
      e.preventDefault();
      handleSelectCustomer(suggestions[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    }
  };

  const buildExportReport = () => {
    if (!historyData) return null;
    const { customer, summary, chits } = historyData;
    return {
      title: 'Customer Complete Chit History',
      fileBase: `Chit_History_${(customer.name || 'Customer').replace(/\s+/g, '_')}`,
      sheetName: 'Chit History',
      meta: [
        ['Customer Name', customer.name || 'Not Available'],
        ['Customer Code', customer.customer_code || 'Not Available'],
        ['Mobile Number', customer.mobile || 'Not Available'],
      ],
      summary: [
        ['Total Chits Joined', summary.total_chits, 'number'],
        ['Completed Chits', summary.completed_chits, 'number'],
        ['Running Chits', summary.running_chits, 'number'],
        ['Pending Chits', summary.pending_chits, 'number'],
        ['Total Pending Amount', summary.total_pending_amount, 'money'],
      ],
      columns: [
        { header: 'Chit ID', type: 'text', width: 14 },
        { header: 'Type', type: 'text', width: 10 },
        { header: 'Chit Amount', type: 'money', width: 14, sum: true },
        { header: 'Joining Date', type: 'text', width: 14 },
        { header: 'Start Date', type: 'text', width: 14 },
        { header: 'Completion / Expected', type: 'text', width: 18 },
        { header: 'Duration', type: 'text', width: 12 },
        { header: 'Paid / Total', type: 'text', width: 12 },
        { header: 'Unpaid', type: 'number', width: 10 },
        { header: 'Pending Amt', type: 'money', width: 14, sum: true },
        { header: 'Prize / Disbursed', type: 'money', width: 15, sum: true },
        { header: 'Status', type: 'text', width: 12 },
      ],
      rows: chits.map((c) => [
        c.loan_code,
        c.loan_type === 'weekly' ? 'Weekly' : 'Monthly',
        c.loan_amount,
        formatHistoryDate(c.joining_date),
        formatHistoryDate(c.actual_start_date),
        c.chit_status === 'Completed'
          ? formatHistoryDate(c.actual_completion_date)
          : `Exp: ${formatHistoryDate(c.expected_completion_date)}`,
        `${c.no_of_count} ${c.loan_type === 'weekly' ? 'Weeks' : 'Months'}`,
        `${c.paid_installments} / ${c.total_installments}`,
        c.unpaid_installments,
        c.pending_amount,
        c.disbursed_amount || 0,
        c.chit_status,
      ]),
    };
  };

  return (
    <div className="card no-print" style={{ marginBottom: '0.75rem', padding: '0.85rem 1rem' }}>
      {/* Header + Search Input */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <History size={19} className="brand-icon" />
          <h3 className="card-title" style={{ margin: 0, fontSize: '1rem' }}>
            Customer Chit History
          </h3>
        </div>

        <div
          ref={containerRef}
          style={{ position: 'relative', flex: '1 1 320px', maxWidth: '480px' }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={17}
              style={{
                position: 'absolute',
                left: '0.7rem',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              className="form-control"
              placeholder="Search customer by name or mobile number..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (selectedCustomer) {
                  setSelectedCustomer(null);
                }
              }}
              onFocus={() => {
                if (suggestions.length > 0) setShowDropdown(true);
              }}
              onKeyDown={handleKeyDown}
              style={{ paddingLeft: '2.2rem', paddingRight: '2.2rem', height: '38px' }}
              aria-label="Search customer for chit history"
            />
            {searching ? (
              <RefreshCw
                size={15}
                style={{
                  position: 'absolute',
                  right: '0.7rem',
                  color: 'var(--text-muted)',
                  animation: 'spin 1s linear infinite',
                }}
              />
            ) : (query || selectedCustomer) ? (
              <button
                type="button"
                onClick={handleClear}
                title="Clear customer search"
                style={{
                  position: 'absolute',
                  right: '0.55rem',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={16} />
              </button>
            ) : null}
          </div>

          {/* Live Matching Customer Dropdown */}
          {showDropdown && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 4px)',
                left: 0,
                right: 0,
                zIndex: 50,
                backgroundColor: 'var(--bg-primary, #fff)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--border-radius-md, 8px)',
                boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
                maxHeight: '280px',
                overflowY: 'auto',
              }}
            >
              {suggestions.length === 0 ? (
                <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  No matching customers found
                </div>
              ) : (
                suggestions.map((cust, idx) => (
                  <button
                    key={cust.id}
                    type="button"
                    onClick={() => handleSelectCustomer(cust)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.6rem 0.85rem',
                      border: 'none',
                      borderBottom: '1px solid var(--border-color)',
                      backgroundColor:
                        highlightedIdx === idx ? 'var(--bg-tertiary, #f1f5f9)' : 'transparent',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                    }}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                        {cust.name}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {cust.customer_code}
                        {cust.nominee_name ? ` • Nominee: ${cust.nominee_name}` : ''}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--primary)' }}>
                      {cust.mobile || 'No Mobile'}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Loading / Error State */}
      {loadingHistory && (
        <div style={{ padding: '1.25rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          <RefreshCw size={18} style={{ animation: 'spin 1.2s linear infinite', verticalAlign: 'middle', marginRight: '0.4rem' }} />
          Loading customer chit history...
        </div>
      )}

      {historyError && (
        <div className="alert alert-danger" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
          <AlertCircle size={17} /> {historyError}
        </div>
      )}

      {/* Selected Customer Summary & Chit History */}
      {!loadingHistory && historyData && (
        <div style={{ marginTop: '0.9rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem' }}>
          {/* Customer Summary Header + Export Buttons */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
              marginBottom: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <User size={17} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                  {historyData.customer.name}
                </span>
                <span className="badge badge-info">{historyData.customer.customer_code}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                <Phone size={15} />
                <strong>{historyData.customer.mobile || 'Not Available'}</strong>
              </div>
            </div>

            {historyData.chits.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => printReport(buildExportReport())}
                  title="Print Customer Chit History"
                >
                  <Printer size={14} /> Print
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => downloadReportPdf(buildExportReport())}
                  title="Download PDF"
                >
                  <FileDown size={14} /> PDF
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => exportReportExcel(buildExportReport())}
                  title="Export Excel"
                >
                  <FileSpreadsheet size={14} /> Excel
                </button>
              </div>
            )}
          </div>

          {/* Summary KPI Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: '0.6rem',
              marginBottom: '1rem',
            }}
          >
            <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.6rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Chits Joined</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {historyData.summary.total_chits}
              </div>
            </div>
            <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.08)', padding: '0.6rem 0.75rem', borderRadius: 'var(--border-radius-md)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Completed Chits</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#059669' }}>
                {historyData.summary.completed_chits}
              </div>
            </div>
            <div style={{ backgroundColor: 'rgba(37, 99, 235, 0.08)', padding: '0.6rem 0.75rem', borderRadius: 'var(--border-radius-md)', border: '1px solid rgba(37, 99, 235, 0.25)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Running Chits</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#2563eb' }}>
                {historyData.summary.running_chits}
              </div>
            </div>
            <div style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', padding: '0.6rem 0.75rem', borderRadius: 'var(--border-radius-md)', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pending Chits</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#d97706' }}>
                {historyData.summary.pending_chits}
              </div>
            </div>
            <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.08)', padding: '0.6rem 0.75rem', borderRadius: 'var(--border-radius-md)', border: '1px solid rgba(239, 68, 68, 0.25)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Pending Amount</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#dc2626' }}>
                ₹{formatMoney(historyData.summary.total_pending_amount)}
              </div>
            </div>
          </div>

          {/* Chit List */}
          {historyData.chits.length === 0 ? (
            <div
              style={{
                padding: '1.5rem',
                textAlign: 'center',
                backgroundColor: 'var(--bg-tertiary)',
                borderRadius: 'var(--border-radius-md)',
                color: 'var(--text-muted)',
                fontSize: '0.9rem',
              }}
            >
              No chit history found for this customer.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {historyData.chits.map((chit) => {
                const isCompleted = chit.chit_status === 'Completed';
                const isExpanded = !!expandedChitIds[chit.id];

                return (
                  <div
                    key={chit.id}
                    style={{
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--border-radius-md)',
                      backgroundColor: 'var(--bg-primary, #fff)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Chit Card Header */}
                    <div
                      style={{
                        padding: '0.75rem 0.9rem',
                        backgroundColor: 'var(--bg-tertiary)',
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                        borderBottom: '1px solid var(--border-color)',
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-primary)' }}>
                          {chit.loan_code}
                        </span>
                        <span className={`badge badge-${chit.loan_type === 'weekly' ? 'success' : 'info'}`} style={{ textTransform: 'capitalize' }}>
                          {chit.loan_type}
                        </span>
                        {/* Distinct Visual Status Indicator */}
                        {isCompleted ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.18rem 0.55rem',
                              borderRadius: '999px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: '#047857',
                              border: '1px solid rgba(16, 185, 129, 0.4)',
                            }}
                          >
                            <CheckCircle2 size={13} /> Completed
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.18rem 0.55rem',
                              borderRadius: '999px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              backgroundColor: 'rgba(37, 99, 235, 0.12)',
                              color: '#1d4ed8',
                              border: '1px solid rgba(37, 99, 235, 0.35)',
                            }}
                          >
                            <Clock size={13} /> Running
                          </span>
                        )}
                        {chit.is_recycled && (
                          <span
                            className="badge badge-warning"
                            title={chit.recycled_at ? `Moved to Recycle Bin on ${formatHistoryDate(chit.recycled_at)}` : 'In Recycle Bin'}
                          >
                            Recycle Bin
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                          <IndianRupee size={13} style={{ verticalAlign: 'middle' }} />
                          {formatMoney(chit.loan_amount)}
                        </span>
                        {onOpenLoan && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onOpenLoan({ id: chit.id })}
                            title="Open this chit in Collection view"
                          >
                            Open <ArrowUpRight size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggleChitExpand(chit.id)}
                          aria-expanded={isExpanded}
                        >
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          {isExpanded ? 'Hide Payments' : `Payments (${chit.payments.length})`}
                        </button>
                      </div>
                    </div>

                    {/* Chit Details Grid */}
                    <div
                      style={{
                        padding: '0.75rem 0.9rem',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                        gap: '0.65rem 1rem',
                        fontSize: '0.83rem',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Chit Amount / EMI</div>
                        <div style={{ fontWeight: 600 }}>
                          ₹{formatMoney(chit.loan_amount)} / ₹{formatMoney(chit.emi_amount)}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Customer Joining Date</div>
                        <div style={{ fontWeight: 600 }}>
                          <Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle', color: 'var(--text-muted)' }} />
                          {formatHistoryDate(chit.joining_date)}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Actual Chit Starting Date</div>
                        <div style={{ fontWeight: 600 }}>
                          <Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle', color: 'var(--text-muted)' }} />
                          {formatHistoryDate(chit.actual_start_date)}
                        </div>
                      </div>

                      {isCompleted ? (
                        <div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Actual Chit Completion Date</div>
                          <div style={{ fontWeight: 600, color: '#047857' }}>
                            <Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                            {formatHistoryDate(chit.actual_completion_date)}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Expected Completion Date</div>
                          <div style={{ fontWeight: 600, color: '#1d4ed8' }}>
                            <Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                            {formatHistoryDate(chit.expected_completion_date)}
                          </div>
                        </div>
                      )}

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Duration</div>
                        <div style={{ fontWeight: 600 }}>
                          {chit.no_of_count} {chit.loan_type === 'weekly' ? 'Weeks' : 'Months'}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Installments (Total / Paid / Unpaid)</div>
                        <div style={{ fontWeight: 600 }}>
                          {chit.total_installments} / <span style={{ color: '#059669' }}>{chit.paid_installments}</span> /{' '}
                          <span style={{ color: chit.unpaid_installments > 0 ? '#dc2626' : 'inherit' }}>
                            {chit.unpaid_installments}
                          </span>
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Paid / Pending Amount</div>
                        <div style={{ fontWeight: 600 }}>
                          <span style={{ color: '#059669' }}>₹{formatMoney(chit.total_paid)}</span>
                          {' / '}
                          <span style={{ color: chit.pending_amount > 0 ? '#dc2626' : 'inherit' }}>
                            ₹{formatMoney(chit.pending_amount)}
                          </span>
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Prize / Distributed Amount</div>
                        <div style={{ fontWeight: 600, color: chit.disbursed_amount ? 'var(--primary)' : 'var(--text-muted)' }}>
                          {chit.disbursed_amount ? (
                            <>
                              <Award size={13} style={{ marginRight: '3px', verticalAlign: 'middle' }} />
                              ₹{formatMoney(chit.disbursed_amount)}
                              {chit.disbursed_date ? ` (${formatHistoryDate(chit.disbursed_date)})` : ''}
                            </>
                          ) : (
                            'Not Available'
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Expandable Payment History & Disbursement Details */}
                    {isExpanded && (
                      <div style={{ borderTop: '1px solid var(--border-color)', padding: '0.75rem 0.9rem', backgroundColor: 'var(--bg-secondary, #fafafa)' }}>
                        {chit.disbursements && chit.disbursements.length > 0 && (
                          <div style={{ marginBottom: '0.85rem' }}>
                            <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                              Prize / Distributed Amount History
                            </div>
                            <div className="table-wrapper">
                              <table className="table" style={{ fontSize: '0.8rem', marginBottom: 0 }}>
                                <thead>
                                  <tr>
                                    <th>Date</th>
                                    <th>Distributed Amount</th>
                                    <th>Doc Charges</th>
                                    <th>Remaining Balance</th>
                                    <th>Remarks</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {chit.disbursements.map((d) => (
                                    <tr key={d.id}>
                                      <td>{formatHistoryDate(d.disbursed_date)}</td>
                                      <td style={{ fontWeight: 600 }}>₹{formatMoney(d.disbursed_amount)}</td>
                                      <td>₹{formatMoney(d.document_charges)}</td>
                                      <td>₹{formatMoney(d.remaining_balance)}</td>
                                      <td>{d.remarks || '-'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                          Payment History ({chit.payments.length})
                        </div>
                        {chit.payments.length === 0 ? (
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>
                            No payments recorded for this chit yet.
                          </div>
                        ) : (
                          <div className="table-wrapper" style={{ maxHeight: '280px', overflowY: 'auto' }}>
                            <table className="table" style={{ fontSize: '0.8rem', marginBottom: 0 }}>
                              <thead>
                                <tr>
                                  <th>Payment Date</th>
                                  <th>Inst #</th>
                                  <th>Amount Received</th>
                                  <th>Cash / UPI</th>
                                  <th>Doc Charges</th>
                                  <th>Mode</th>
                                  <th>Collected By</th>
                                  <th>Remarks</th>
                                </tr>
                              </thead>
                              <tbody>
                                {chit.payments.map((p) => (
                                  <tr key={p.id}>
                                    <td>{formatHistoryDate(p.payment_date)}</td>
                                    <td>{p.installment_number ? `#${p.installment_number}` : '-'}</td>
                                    <td style={{ fontWeight: 600, color: '#059669' }}>₹{formatMoney(p.amount_received)}</td>
                                    <td>
                                      ₹{formatMoney(p.amount_cash)} / ₹{formatMoney(p.amount_upi)}
                                    </td>
                                    <td>₹{formatMoney(p.document_charges)}</td>
                                    <td><span className="badge badge-info">{p.payment_mode}</span></td>
                                    <td>{p.collector_name || '-'}</td>
                                    <td>{p.remarks || '-'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
