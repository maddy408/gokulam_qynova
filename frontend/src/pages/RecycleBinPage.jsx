import React, { useState, useEffect, useCallback } from 'react';
import {
  Trash2,
  Search,
  RotateCcw,
  Eye,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
  Calendar,
  User,
  Phone,
  IndianRupee,
  Clock,
  Award,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDate } from '../utils/dateFormatter';

const formatSafeDate = (val) => {
  if (!val) return 'Not Available';
  const formatted = formatDate(val);
  return formatted && formatted !== '-' ? formatted : 'Not Available';
};

const formatMoney = (val) => {
  const num = parseFloat(val);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

export default function RecycleBinPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 25;

  // Detail modal state
  const [detailItem, setDetailItem] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Restore confirmation modal state
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoring, setRestoring] = useState(false);

  const fetchRecycleBin = useCallback(async (override = {}) => {
    setLoading(true);
    setError('');
    try {
      const q = override.search !== undefined ? override.search : searchQuery;
      const r = override.reason !== undefined ? override.reason : reasonFilter;
      const p = override.page !== undefined ? override.page : page;
      const res = await api.getRecycleBin({
        search: q.trim(),
        reason: r,
        page: p,
        limit,
      });
      setItems(Array.isArray(res?.items) ? res.items : []);
      setTotal(Number(res?.total || 0));
    } catch (err) {
      setError(err.message || 'Failed to load Recycle Bin');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, reasonFilter, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRecycleBin();
    }, 220);
    return () => clearTimeout(timer);
  }, [fetchRecycleBin]);

  const handleOpenDetail = async (item) => {
    setDetailLoading(true);
    setDetailItem(null);
    setError('');
    try {
      const data = await api.getRecycleBinItem(item.id);
      setDetailItem(data);
    } catch (err) {
      setError(err.message || 'Failed to load archived chit details');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await api.restoreFromRecycleBin(restoreTarget.id);
      setSuccessMsg(
        `Restored chit ${restoreTarget.loan_code} (${restoreTarget.customer_name}) with status "${res.restored_status}".`
      );
      setRestoreTarget(null);
      if (detailItem && detailItem.id === restoreTarget.id) {
        setDetailItem(null);
      }
      await fetchRecycleBin();
    } catch (err) {
      setError(err.message || 'Failed to restore chit');
    } finally {
      setRestoring(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="page-fixed-shell">
      <div className="page-header no-print">
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Trash2 size={22} className="brand-icon" />
          Chit Recycle Bin
        </h1>
      </div>

      {successMsg && (
        <div className="alert alert-success no-print">
          <CheckCircle2 size={18} /> {successMsg}
        </div>
      )}
      {error && (
        <div className="alert alert-danger no-print">
          <AlertCircle size={18} /> {error}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="card no-print" style={{ marginBottom: '0.75rem', padding: '0.75rem 1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ position: 'relative', flex: '1 1 300px', maxWidth: '460px' }}>
            <Search
              size={17}
              style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              className="form-control"
              placeholder="Search by customer name, mobile number, or chit ID..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              style={{ paddingLeft: '2.2rem', paddingRight: '2rem', height: '38px' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                style={{
                  position: 'absolute',
                  right: '0.55rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <select
              className="form-control"
              value={reasonFilter}
              onChange={(e) => {
                setReasonFilter(e.target.value);
                setPage(1);
              }}
              style={{ height: '38px', fontSize: '0.85rem' }}
            >
              <option value="all">All Archived Chits</option>
              <option value="auto_completed">Auto-Moved (Completed)</option>
              <option value="manual_admin">Moved by Admin</option>
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fetchRecycleBin()}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Recycle Bin Table */}
      <div className="card table-card" style={{ margin: 0 }}>
        <div className="table-wrapper">
          <table className="table" style={{ fontSize: '0.84rem' }}>
            <thead>
              <tr>
                <th>Chit Group / ID</th>
                <th>Customer Name</th>
                <th>Mobile</th>
                <th>Chit Amount</th>
                <th>Start Date</th>
                <th>Completion Date</th>
                <th>Duration</th>
                <th>Paid / Unpaid</th>
                <th>Original Status</th>
                <th>Recycle Bin Date</th>
                <th>Moved By</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="12" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    <RefreshCw size={18} style={{ animation: 'spin 1.2s linear infinite', verticalAlign: 'middle', marginRight: '0.4rem' }} />
                    Loading Recycle Bin...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan="12" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    No archived chits found in Recycle Bin.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="badge badge-info">{item.loan_code}</span>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'capitalize', marginTop: '2px' }}>
                        {item.loan_type}
                      </div>
                    </td>
                    <td>
                      <strong>{item.customer_name}</strong>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{item.customer_code}</div>
                    </td>
                    <td>{item.mobile || 'Not Available'}</td>
                    <td><strong>₹{formatMoney(item.loan_amount)}</strong></td>
                    <td>{formatSafeDate(item.start_date)}</td>
                    <td>{formatSafeDate(item.completion_date)}</td>
                    <td>{item.no_of_count} {item.loan_type === 'weekly' ? 'Wks' : 'Mos'}</td>
                    <td>
                      <span style={{ color: '#059669', fontWeight: 600 }}>{item.paid_installments}</span>
                      {' / '}
                      <span style={{ color: item.unpaid_installments > 0 ? '#dc2626' : 'inherit', fontWeight: 600 }}>
                        {item.unpaid_installments}
                      </span>
                    </td>
                    <td>
                      <span className={`badge badge-${item.original_status === 'completed' ? 'success' : 'info'}`} style={{ textTransform: 'capitalize' }}>
                        {item.original_status === 'completed' ? 'Completed' : (item.original_status === 'active' ? 'Running' : item.original_status)}
                      </span>
                    </td>
                    <td>{formatSafeDate(item.recycled_at)}</td>
                    <td>
                      <span className={`badge badge-${item.recycle_reason === 'auto_completed' ? 'info' : 'warning'}`}>
                        {item.moved_by_label}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleOpenDetail(item)}
                          title="Inspect full chit & payment history"
                        >
                          <Eye size={13} /> View
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setRestoreTarget(item)}
                          title="Restore chit"
                        >
                          <RotateCcw size={13} /> Restore
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            <span>Showing {items.length} of {total} archived chits</span>
            {totalPages > 1 && (
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                <span>Page {page} of {totalPages}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inspect Archived Chit Modal */}
      {(detailLoading || detailItem) && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '1rem',
          }}
        >
          <div
            className="card"
            style={{
              width: '100%',
              maxWidth: '920px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.25rem',
              margin: 0,
            }}
          >
            {detailLoading ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                <RefreshCw size={20} style={{ animation: 'spin 1.2s linear infinite' }} /> Loading archived chit details...
              </div>
            ) : detailItem && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', marginBottom: '0.9rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.1rem' }}>
                      Archived Chit: {detailItem.loan_code}{' '}
                      <span className={`badge badge-${detailItem.original_status === 'completed' ? 'success' : 'info'}`}>
                        {detailItem.original_status === 'completed' ? 'Completed' : 'Running'}
                      </span>
                    </h3>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Moved to Recycle Bin on {formatSafeDate(detailItem.recycled_at)} ({detailItem.moved_by_label})
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setRestoreTarget({
                        id: detailItem.id,
                        loan_code: detailItem.loan_code,
                        customer_name: detailItem.customer.name,
                        original_status: detailItem.original_status,
                      })}
                    >
                      <RotateCcw size={14} /> Restore Chit
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setDetailItem(null)}
                    >
                      <X size={15} /> Close
                    </button>
                  </div>
                </div>

                {/* Customer & Chit Metadata */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.65rem', fontSize: '0.84rem', marginBottom: '1rem' }}>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><User size={12} /> Customer</div>
                    <div style={{ fontWeight: 700 }}>{detailItem.customer.name} ({detailItem.customer.customer_code})</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><Phone size={12} /> Mobile</div>
                    <div style={{ fontWeight: 700 }}>{detailItem.customer.mobile || 'Not Available'}</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><IndianRupee size={12} /> Chit Amount / EMI</div>
                    <div style={{ fontWeight: 700 }}>₹{formatMoney(detailItem.loan_amount)} / ₹{formatMoney(detailItem.emi_amount)}</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><Calendar size={12} /> Joining Date</div>
                    <div style={{ fontWeight: 700 }}>{formatSafeDate(detailItem.joining_date)}</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><Calendar size={12} /> Starting Date</div>
                    <div style={{ fontWeight: 700 }}>{formatSafeDate(detailItem.start_date)}</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      <Clock size={12} /> {detailItem.original_status === 'completed' ? 'Completion Date' : 'Expected Completion'}
                    </div>
                    <div style={{ fontWeight: 700 }}>
                      {detailItem.original_status === 'completed'
                        ? formatSafeDate(detailItem.completion_date)
                        : formatSafeDate(detailItem.expected_completion_date)}
                    </div>
                  </div>
                  <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.55rem 0.75rem', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}><Award size={12} /> Prize / Distributed</div>
                    <div style={{ fontWeight: 700 }}>
                      {detailItem.disbursed_amount ? `₹${formatMoney(detailItem.disbursed_amount)} (${formatSafeDate(detailItem.disbursed_date)})` : 'Not Available'}
                    </div>
                  </div>
                </div>

                {/* Distribution History */}
                {detailItem.disbursements && detailItem.disbursements.length > 0 && (
                  <div style={{ marginBottom: '1rem' }}>
                    <h4 style={{ fontSize: '0.9rem', marginBottom: '0.4rem' }}>Prize / Distribution Details</h4>
                    <div className="table-wrapper">
                      <table className="table" style={{ fontSize: '0.8rem' }}>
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
                          {detailItem.disbursements.map((d) => (
                            <tr key={d.id}>
                              <td>{formatSafeDate(d.disbursed_date)}</td>
                              <td><strong>₹{formatMoney(d.disbursed_amount)}</strong></td>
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

                {/* Payment History */}
                <div style={{ marginBottom: '1rem' }}>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: '0.4rem' }}>Payment History ({detailItem.payments.length})</h4>
                  {detailItem.payments.length === 0 ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No payments recorded.</div>
                  ) : (
                    <div className="table-wrapper" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                      <table className="table" style={{ fontSize: '0.8rem' }}>
                        <thead>
                          <tr>
                            <th>Payment Date</th>
                            <th>Inst #</th>
                            <th>Amount Received</th>
                            <th>Cash / UPI</th>
                            <th>Mode</th>
                            <th>Collected By</th>
                            <th>Remarks</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailItem.payments.map((p) => (
                            <tr key={p.id}>
                              <td>{formatSafeDate(p.payment_date)}</td>
                              <td>{p.installment_number ? `#${p.installment_number}` : '-'}</td>
                              <td style={{ fontWeight: 600, color: '#059669' }}>₹{formatMoney(p.amount_received)}</td>
                              <td>₹{formatMoney(p.amount_cash)} / ₹{formatMoney(p.amount_upi)}</td>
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

                {/* Installment History */}
                <div>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: '0.4rem' }}>Installment Schedule ({detailItem.schedules.length})</h4>
                  <div className="table-wrapper" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                    <table className="table" style={{ fontSize: '0.8rem' }}>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Due Date</th>
                          <th>Amount Due</th>
                          <th>Amount Paid</th>
                          <th>Paid Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailItem.schedules.map((s) => (
                          <tr key={s.id}>
                            <td>#{s.installment_number}</td>
                            <td>{formatSafeDate(s.due_date)}</td>
                            <td>₹{formatMoney(s.amount_due)}</td>
                            <td>₹{formatMoney(s.amount_paid)}</td>
                            <td>{formatSafeDate(s.paid_date)}</td>
                            <td>
                              <span className={`badge badge-${s.status === 'paid' ? 'success' : (s.status === 'partially_paid' ? 'warning' : 'danger')}`}>
                                {s.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {restoreTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
        >
          <div className="card" style={{ width: '100%', maxWidth: '430px', padding: '1.25rem', margin: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: '1.05rem' }}>Confirm Restore Chit</h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Restore chit <strong>{restoreTarget.loan_code}</strong> for{' '}
              <strong>{restoreTarget.customer_name}</strong>?
              <br />
              It will be restored with its original status:{' '}
              <strong>{restoreTarget.original_status === 'completed' ? 'Completed' : 'Running'}</strong>.
              All payment and installment history will be preserved without duplication.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRestoreTarget(null)}
                disabled={restoring}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleConfirmRestore}
                disabled={restoring}
              >
                <RotateCcw size={14} /> {restoring ? 'Restoring...' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
