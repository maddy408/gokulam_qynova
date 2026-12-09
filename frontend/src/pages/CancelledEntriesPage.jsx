import React, { useEffect, useState } from 'react';
import { RefreshCw, AlertCircle, CheckCircle2, Search, RotateCcw, Printer, ChevronDown, ChevronUp, Ban, WifiOff } from 'lucide-react';
import { subscribeNetworkStatus } from '../services/networkStatus';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import DataTablePagination from '../components/DataTablePagination';
import ReceiptModal from '../components/ReceiptModal';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

const money = (v) => `₹${(parseFloat(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

const formatDateTime = (value) => {
  if (!value) return '-';
  const [datePart, timePart] = String(value).split(/[T ]/);
  return `${formatDate(datePart)}${timePart ? ' ' + timePart.slice(0, 5) : ''}`;
};

const emptyFilters = {
  status: 'cancelled',
  entryType: 'all',
  dateField: 'cancelled',
  startDate: '',
  endDate: '',
  search: '',
  staffId: ''
};

export default function CancelledEntriesPage() {
  const { t, lang } = useLanguage();
  const [filters, setFilters] = useState(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyFilters);
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ total_entries: 0, total_payments: 0, total_amount: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [warnings, setWarnings] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [users, setUsers] = useState([]);
  const [restoringKey, setRestoringKey] = useState(null);
  const [receiptTarget, setReceiptTarget] = useState(null);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    return subscribeNetworkStatus((s) => setIsOnline(s.isOnline));
  }, []);

  const cancelledSelection = useTableSelection({
    rows: entries,
    getRowKey: (entry) => String(entry.entry_key),
    getAmount: (entry) => entry.amount_received,
    resetTrigger: `${JSON.stringify(appliedFilters)}|${page}|${pageSize}`,
  });

  const fetchEntries = async (f = appliedFilters, p = page, size = pageSize) => {
    setLoading(true);
    setError('');
    cancelledSelection.clearSelection();
    try {
      const res = await api.getCancelledCollections({ ...f, page: p, limit: size });
      setEntries(res.data || []);
      setTotal(res.total || 0);
      setSummary(res.summary || { total_entries: 0, total_payments: 0, total_amount: 0 });
    } catch (err) {
      setError(err.message || 'Error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.getUsers().then(setUsers).catch(() => setUsers([]));
  }, []);

  useEffect(() => {
    fetchEntries(appliedFilters, page, pageSize);
  }, [appliedFilters, page, pageSize]);

  const setFilter = (key, value) => setFilters(prev => ({ ...prev, [key]: value }));

  const handleApply = (e) => {
    if (e) e.preventDefault();
    setSuccessMsg('');
    setWarnings([]);
    setPage(1);
    setAppliedFilters({ ...filters });
  };

  const handleReset = () => {
    setFilters(emptyFilters);
    setSuccessMsg('');
    setWarnings([]);
    setPage(1);
    setAppliedFilters(emptyFilters);
  };

  const toggleExpanded = (key) => setExpanded(prev => ({ ...prev, [key]: !prev[key] }));

  const runRestore = async (key, action, confirmMsg) => {
    if (!window.confirm(confirmMsg)) return;
    setRestoringKey(key);
    setError('');
    setSuccessMsg('');
    setWarnings([]);
    try {
      const res = await action();
      setSuccessMsg(t.restoredSuccess);
      setWarnings(res.warnings || []);
      await fetchEntries();
    } catch (err) {
      setError(err.message || 'Error');
    } finally {
      setRestoringKey(null);
    }
  };

  const restoreEntry = (entry) => {
    if (entry.is_bulk) {
      return runRestore(entry.entry_key, () => api.restoreBulkCollection(entry.collection_group), t.restoreBulkConfirm);
    }
    return runRestore(entry.entry_key, () => api.restoreCollection(entry.collection_id), t.restoreConfirm);
  };

  const restoreItem = (item) =>
    runRestore(`item-${item.id}`, () => api.restoreCollection(item.id), t.restoreConfirm);

  const describeEntry = (entry) => {
    const first = entry.items && entry.items[0];
    if (!entry.is_bulk && first) {
      return (
        <>
          <strong>{first.customer_name}</strong>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {first.customer_code} · <span className="badge badge-info" style={{ fontSize: '0.65rem' }}>{first.loan_code}</span> · #{first.installment_number}
          </div>
        </>
      );
    }
    return (
      <>
        <strong>
          {entry.customer_count === 1 && first ? first.customer_name : `${entry.customer_count} ${t.customersCount}`}
        </strong>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {entry.loan_count} {t.loansCount} · {entry.payment_count} {t.totalPayments.toLowerCase()}
          {entry.paid_by_nominee_name ? ` · ${t.paidBy}: ${entry.paid_by_nominee_name}` : ''}
        </div>
      </>
    );
  };

  const modeLabel = (mode) => {
    if (mode === 'Cash') return t.cash;
    if (mode === 'UPI') return t.upi;
    if (mode === 'Excess Balance') return t.excessBalance;
    return mode;
  };

  return (
    <div className="page-fixed-shell" style={{ gap: '0.45rem' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: 0 }}>
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Ban size={22} className="brand-icon" /> {t.cancelledEntries}
        </h1>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => fetchEntries()} disabled={loading}>
          {loading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : t.refresh}
        </button>
      </div>

      {!isOnline && (
        <div className="alert alert-warning" style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <WifiOff size={18} />
          <span>Offline Mode — Showing cached cancelled entries and pending offline cancellations/restores.</span>
        </div>
      )}

      {successMsg && <div className="alert alert-success"><CheckCircle2 size={18} /> {successMsg}</div>}
      {warnings.length > 0 && (
        <div className="alert" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', alignItems: 'flex-start' }}>
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div>{warnings.map((w, i) => <div key={i}>{w}</div>)}</div>
        </div>
      )}
      {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

      {/* Filters */}
      <form className="card" onSubmit={handleApply} style={{ padding: '0.55rem 0.75rem', marginBottom: 0 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.45rem', alignItems: 'end' }}>
          <div>
            <label className="form-label">{t.statusLabel}</label>
            <select className="form-control" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="cancelled">{t.statusCancelled}</option>
              <option value="restored">{t.statusRestored}</option>
              <option value="all">{t.all}</option>
            </select>
          </div>
          <div>
            <label className="form-label">{t.entryType}</label>
            <select className="form-control" value={filters.entryType} onChange={(e) => setFilter('entryType', e.target.value)}>
              <option value="all">{t.all}</option>
              <option value="single">{t.singleEntry}</option>
              <option value="bulk">{t.bulkEntry}</option>
            </select>
          </div>
          <div>
            <label className="form-label">{t.dateBasedOn}</label>
            <select className="form-control" value={filters.dateField} onChange={(e) => setFilter('dateField', e.target.value)}>
              <option value="cancelled">{t.cancelledDateOption}</option>
              <option value="payment">{t.paymentDateOption}</option>
              <option value="restored">{t.restoredDateOption}</option>
            </select>
          </div>
          <div>
            <label className="form-label">{t.startDate}</label>
            <FormattedDateInput className="form-control" value={filters.startDate} onChange={(e) => setFilter('startDate', e.target.value)} />
          </div>
          <div>
            <label className="form-label">{t.endDate}</label>
            <FormattedDateInput className="form-control" value={filters.endDate} onChange={(e) => setFilter('endDate', e.target.value)} />
          </div>
          <div>
            <label className="form-label">{t.cancelledBy}</label>
            <select className="form-control" value={filters.staffId} onChange={(e) => setFilter('staffId', e.target.value)}>
              <option value="">{t.all}</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
            <label className="form-label">{t.search}</label>
            <div className="search-input-wrapper" style={{ margin: 0 }}>
              <Search className="search-icon" size={18} />
              <input
                type="text"
                className="form-control"
                placeholder={t.searchCancelledPlaceholder}
                value={filters.search}
                onChange={(e) => setFilter('search', e.target.value)}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>{t.apply}</button>
            <button type="button" className="btn btn-secondary" onClick={handleReset}>{t.reset}</button>
          </div>
        </div>
      </form>

      {/* Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem' }}>
        <div className="card" style={{ margin: 0, padding: '0.4rem 0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t.totalEntries}</span>
          <strong style={{ fontSize: '1.1rem' }}>{summary.total_entries}</strong>
        </div>
        <div className="card" style={{ margin: 0, padding: '0.4rem 0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t.totalPayments}</span>
          <strong style={{ fontSize: '1.1rem' }}>{summary.total_payments}</strong>
        </div>
        <div className="card" style={{ margin: 0, padding: '0.4rem 0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t.totalAmountLabel}</span>
          <strong style={{ fontSize: '1.1rem', color: 'var(--danger)' }}>{money(summary.total_amount)}</strong>
        </div>
      </div>

      {/* Entries */}
      <div className="card table-card" style={{ padding: '0.75rem', margin: 0 }}>
        <TableSelectionSummary
          selectedCount={cancelledSelection.selectedCount}
          totalAmount={cancelledSelection.selectedTotalAmount}
          amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்தத் தொகை:' : 'Selected Total Amount:'}
          onClear={cancelledSelection.clearSelection}
        />
        <div className="table-wrapper">
          <table className="table" style={{ fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                  <SelectAllCheckbox
                    checked={cancelledSelection.allDisplayedSelected}
                    indeterminate={cancelledSelection.someDisplayedSelected}
                    disabled={entries.length === 0}
                    onChange={cancelledSelection.toggleAll}
                  />
                </th>
                <th>{t.receiptNo}</th>
                <th>{t.cancelledOn}</th>
                <th>{t.paymentDate}</th>
                <th>{t.customerName}</th>
                <th style={{ textAlign: 'right' }}>{t.amount || t.totalAmountLabel}</th>
                <th>{t.paymentMode}</th>
                <th>{t.remarks}</th>
                <th>{t.reasonLabel}</th>
                <th>{t.statusLabel}</th>
                <th style={{ textAlign: 'right' }}>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    {t.noCancelledEntries}
                  </td>
                </tr>
              ) : entries.map((entry, idx) => (
                <React.Fragment key={entry.entry_key}>
                  <tr>
                    <td className="no-print" style={{ textAlign: 'center' }}>
                      <RowCheckbox
                        checked={cancelledSelection.isSelected(entry, idx)}
                        onChange={(checked) => cancelledSelection.toggleRow(entry, idx, checked)}
                        ariaLabel={`Select ${entry.receipt_no || `entry ${idx + 1}`}`}
                      />
                    </td>
                    <td>
                      <span className="badge badge-info" style={{ fontSize: '0.7rem', textTransform: 'none' }}>{entry.receipt_no}</span>
                      <div style={{ marginTop: '3px' }}>
                        <span className={`badge ${entry.is_bulk ? 'badge-warning' : 'badge-success'}`} style={{ fontSize: '0.6rem' }}>
                          {entry.is_bulk ? t.bulkEntry : t.singleEntry}
                        </span>
                      </div>
                    </td>
                    <td>
                      {formatDateTime(entry.cancelled_at)}
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{entry.cancelled_by_name || '-'}</div>
                    </td>
                    <td>{formatDate(entry.payment_date)}</td>
                    <td>{describeEntry(entry)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--primary)' }}>
                      {money(entry.amount_received)}
                      {entry.document_charges > 0 && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          {t.docChargesShort}: {money(entry.document_charges)}
                        </div>
                      )}
                    </td>
                    <td><span className="badge badge-warning">{modeLabel(entry.payment_mode)}</span></td>
                    <td style={{ maxWidth: '160px', fontSize: '0.8rem' }} title={entry.remarks || ''}>{entry.remarks || '-'}</td>
                    <td style={{ maxWidth: '180px', fontSize: '0.8rem', color: 'var(--danger)' }} title={entry.cancel_reason || ''}>{entry.cancel_reason || '-'}</td>
                    <td>
                      {entry.status === 'restored' ? (
                        <>
                          <span className="badge badge-success">{t.statusRestored}</span>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {formatDateTime(entry.restored_at)}{entry.restored_by_name ? ` · ${entry.restored_by_name}` : ''}
                          </div>
                        </>
                      ) : (
                        <span className="badge badge-danger">{t.statusCancelled}</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '0.3rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleExpanded(entry.entry_key)} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          {expanded[entry.entry_key] ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          {expanded[entry.entry_key] ? t.hideDetails : t.details}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setReceiptTarget(entry.is_bulk ? { groupCode: entry.collection_group } : { collectionId: entry.collection_id })}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                        >
                          <Printer size={13} /> {t.receipt}
                        </button>
                        {entry.status === 'cancelled' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => restoreEntry(entry)}
                            disabled={!entry.can_restore || restoringKey !== null}
                            title={entry.can_restore ? '' : t.cannotRestore}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                          >
                            {restoringKey === entry.entry_key ? <RefreshCw size={13} style={{ animation: 'spin 1.5s linear infinite' }} /> : <RotateCcw size={13} />}
                            {entry.is_bulk && entry.payment_count > 1 ? t.restoreAll : t.restore}
                          </button>
                        )}
                      </div>
                      {entry.status === 'cancelled' && !entry.can_restore && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '3px' }}>{t.cannotRestore}</div>
                      )}
                    </td>
                  </tr>
                  {expanded[entry.entry_key] && (
                    <tr>
                      <td colSpan="11" style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.5rem 0.75rem' }}>
                        <table className="table" style={{ fontSize: '0.8rem', margin: 0, background: 'transparent' }}>
                          <thead>
                            <tr>
                              <th>{t.customerName}</th>
                              <th>{t.loanCode}</th>
                              <th>{t.installmentNo}</th>
                              <th style={{ textAlign: 'right' }}>{t.paidAmount}</th>
                              <th style={{ textAlign: 'right' }}>{t.docChargesShort}</th>
                              <th>{t.statusLabel}</th>
                              <th style={{ textAlign: 'right' }}>{t.actions}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(entry.items || []).map(item => (
                              <tr key={item.id}>
                                <td>
                                  <strong>{item.customer_name}</strong>
                                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.customer_code}{item.mobile ? ` · ${item.mobile}` : ''}</div>
                                </td>
                                <td><span className="badge badge-info">{item.loan_code}</span></td>
                                <td>#{item.installment_number ?? '-'}</td>
                                <td style={{ textAlign: 'right', fontWeight: 600 }}>{money(item.amount_received)}</td>
                                <td style={{ textAlign: 'right' }}>{item.document_charges > 0 ? money(item.document_charges) : '-'}</td>
                                <td>
                                  {item.is_deleted === 1
                                    ? <span className="badge badge-danger">{t.statusCancelled}</span>
                                    : <span className="badge badge-success">{t.statusRestored}</span>}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  {item.is_deleted === 1 && entry.is_bulk && entry.payment_count > 1 && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => restoreItem(item)}
                                      disabled={!item.can_restore || restoringKey !== null}
                                      title={item.can_restore ? '' : t.cannotRestore}
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                    >
                                      {restoringKey === `item-${item.id}` ? <RefreshCw size={12} style={{ animation: 'spin 1.5s linear infinite' }} /> : <RotateCcw size={12} />}
                                      {t.restore}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {entry.collector_name && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
                            {t.collectedBy}: {entry.collector_name}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <DataTablePagination
          currentPage={page}
          totalItems={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </div>

      {receiptTarget && (
        <ReceiptModal
          collectionId={receiptTarget.collectionId}
          groupCode={receiptTarget.groupCode}
          onClose={() => setReceiptTarget(null)}
        />
      )}
    </div>
  );
}
