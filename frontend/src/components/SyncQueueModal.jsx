import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Trash2, AlertTriangle, CheckCircle2, Clock, XCircle, WifiOff } from 'lucide-react';
import { getActiveUserId, initOfflineDb, STORES } from '../services/offlineDb.js';
import {
  getSyncQueueItems,
  processSyncQueue,
  discardQueueItem,
  retryQueueItem,
  isSyncing,
} from '../services/syncEngine.js';
import { provisionalReceiptNumberFor } from '../services/offlineCache.js';
import { checkBackendConnectivity, subscribeNetworkStatus } from '../services/networkStatus.js';

export function summarizeSyncQueueItem(item, { loanMap = new Map() } = {}) {
  const payload = item?.payload || {};
  const isBulk = item?.entity_type === 'bulk_collection';
  const isCustomer = item?.entity_type === 'customer';
  const typeLabels = {
    customer: 'New Customer',
    update_customer: 'Update Customer',
    delete_customer: 'Delete Customer',
    loan: 'New Loan',
    update_loan: 'Update Loan',
    delete_loan: 'Delete Loan',
    disburse_loan: 'Loan Disbursement',
    update_disbursement: 'Update Disbursement',
    delete_disbursement: 'Delete Disbursement',
    collection: 'Single Collection',
    bulk_collection: 'Bulk Collection',
    update_bulk_collection: 'Update Bulk Collection',
    delete_bulk_collection: 'Cancel Bulk Collection',
    restore_bulk_collection: 'Restore Bulk Collection',
    update_collection: 'Update Collection',
    delete_collection: 'Cancel Collection',
    restore_collection: 'Restore Collection',
  };

  let amount = 0;
  let loanLabel = '-';
  let customerLabel = '-';

  if (isCustomer || item?.entity_type === 'update_customer' || item?.entity_type === 'delete_customer') {
    customerLabel = payload.name || item?.endpoint || '-';
    loanLabel = payload.mobile || '-';
  } else if (
    item?.entity_type === 'loan' ||
    item?.entity_type === 'update_loan' ||
    item?.entity_type === 'delete_loan' ||
    item?.entity_type === 'disburse_loan' ||
    item?.entity_type === 'update_disbursement' ||
    item?.entity_type === 'delete_disbursement'
  ) {
    amount = Number(payload.disbursed_amount ?? payload.loan_amount ?? 0);
    loanLabel = payload.loan_code || item?.endpoint || '-';
    customerLabel = payload.customer_id ? `Customer #${payload.customer_id}` : '-';
  } else if (isBulk) {
    amount = Number(payload.total_amount_received || 0);
    const payments = Array.isArray(payload.payments) ? payload.payments : [];
    const loanIds = Array.from(new Set(payments.map((p) => Number(p.loan_id)).filter(Boolean)));
    const loanCodes = loanIds.map((lid) => loanMap.get(lid)?.loan_code || `Loan #${lid}`);
    loanLabel = loanCodes.length > 0 ? loanCodes.join(', ') : `${payments.length} loans`;
    const custNames = Array.from(
      new Set(loanIds.map((lid) => loanMap.get(lid)?.customer_name).filter(Boolean))
    );
    customerLabel =
      custNames.length > 0
        ? custNames.slice(0, 2).join(', ') + (custNames.length > 2 ? ` +${custNames.length - 2}` : '')
        : payload.nominee_name || '-';
  } else {
    amount = Number(payload.amount_received || 0);
    const lid = Number(payload.loan_id);
    const loan = loanMap.get(lid);
    loanLabel = loan?.loan_code || (lid ? `Loan #${lid}` : '-');
    customerLabel = loan?.customer_name || '-';
  }

  const officialReceipt =
    item?.server_response?.receipt_no ||
    item?.server_response?.bulk_group ||
    item?.server_response?.customer?.customer_code ||
    null;
  const receiptNo =
    officialReceipt || provisionalReceiptNumberFor(item?.entity_type, item?.client_tx_id);

  return {
    client_tx_id: item?.client_tx_id,
    typeLabel: typeLabels[item?.entity_type] || (isBulk ? 'Bulk Collection' : 'Single Collection'),
    customerName: customerLabel,
    loanCode: loanLabel,
    amount,
    created_at: item?.created_at,
    status: item?.status || 'pending',
    last_error: item?.last_error || null,
    http_status: item?.http_status || null,
    receiptNo,
  };
}

function getStatusBadgeInfo(status) {
  switch (status) {
    case 'synced':
      return { label: 'Synced', className: 'badge-success' };
    case 'sending':
    case 'syncing':
      return { label: 'Syncing', className: 'badge-info' };
    case 'conflict':
      return { label: 'Conflict', className: 'badge-danger' };
    case 'failed':
      return { label: 'Failed', className: 'badge-danger' };
    case 'paused':
      return { label: 'Paused (Auth)', className: 'badge-warning' };
    default:
      return { label: 'Pending', className: 'badge-warning' };
  }
}

export default function SyncQueueModal({ isOpen, onClose, onQueueChanged }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncRunning, setSyncRunning] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [confirmDiscardId, setConfirmDiscardId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  useEffect(() => {
    return subscribeNetworkStatus((s) => setIsOnline(s.isOnline));
  }, []);

  const loadQueue = useCallback(async () => {
    const userId = getActiveUserId();
    if (!userId) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const [queueItems, db] = await Promise.all([
        getSyncQueueItems(userId),
        initOfflineDb(userId),
      ]);
      const loanMap = new Map();
      if (db) {
        const tx = db.transaction(STORES.LOANS, 'readonly');
        const loans = await tx.objectStore(STORES.LOANS).getAll();
        await tx.done;
        for (const l of loans) {
          loanMap.set(Number(l.id), l);
        }
      }
      setItems(queueItems.map((it) => summarizeSyncQueueItem(it, { loanMap })));
    } catch (err) {
      setActionError(err.message || 'Unable to load offline sync queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActionError('');
      setActionMessage('');
      setConfirmDiscardId(null);
      loadQueue();
    }
  }, [isOpen, loadQueue]);

  if (!isOpen) return null;

  const handleSyncNow = async () => {
    if (syncRunning || isSyncing()) return;
    setActionError('');
    setActionMessage('');
    setSyncRunning(true);
    try {
      const online = await checkBackendConnectivity();
      if (!online) {
        setActionError('Backend is unreachable. Please connect to the internet to synchronize.');
        return;
      }
      const res = await processSyncQueue({
        force: true,
        onComplete: onQueueChanged ? () => onQueueChanged() : undefined,
      });
      await loadQueue();
      if (onQueueChanged) await onQueueChanged();
      if (res?.stoppedReason === 'auth_expired') {
        setActionError('Session expired. Please sign in again to resume synchronization.');
      } else if (res?.synced > 0) {
        setActionMessage(`Synchronized ${res.synced} transaction(s) successfully.`);
      } else if (res?.conflicted > 0 || res?.failed > 0) {
        setActionError('Some transactions encountered validation errors or conflicts. Review below.');
      } else {
        setActionMessage('Queue check complete.');
      }
    } catch (err) {
      setActionError(err.message || 'Synchronization failed.');
    } finally {
      setSyncRunning(false);
    }
  };

  const handleRetryItem = async (clientTxId) => {
    setActionError('');
    setActionMessage('');
    try {
      await retryQueueItem(clientTxId, {
        onComplete: onQueueChanged ? () => onQueueChanged() : undefined,
      });
      await loadQueue();
      if (onQueueChanged) await onQueueChanged();
      setActionMessage('Transaction re-queued for synchronization.');
    } catch (err) {
      setActionError(err.message || 'Unable to retry transaction.');
    }
  };

  const handleConfirmDiscard = async (clientTxId) => {
    setActionError('');
    setActionMessage('');
    try {
      await discardQueueItem(clientTxId, { confirmed: true });
      setConfirmDiscardId(null);
      await loadQueue();
      if (onQueueChanged) await onQueueChanged();
      setActionMessage('Conflicted/failed transaction discarded. Local projections rebuilt.');
    } catch (err) {
      setActionError(err.message || 'Unable to discard transaction.');
    }
  };

  const counts = items.reduce(
    (acc, it) => {
      if (it.status === 'synced') acc.synced += 1;
      else if (it.status === 'conflict') acc.conflict += 1;
      else if (it.status === 'failed') acc.failed += 1;
      else if (it.status === 'sending' || it.status === 'syncing') acc.syncing += 1;
      else acc.pending += 1;
      return acc;
    },
    { pending: 0, syncing: 0, synced: 0, failed: 0, conflict: 0 }
  );

  return (
    <div
      className="modal-overlay no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-content" style={{ maxWidth: '780px', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header" style={{ marginBottom: '0.75rem' }}>
          <h3 className="modal-title">Offline Sync Queue</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', fontSize: '0.78rem' }}>
            <span className="badge badge-warning">Pending: {counts.pending}</span>
            <span className="badge badge-info">Syncing: {counts.syncing}</span>
            <span className="badge badge-success">Synced: {counts.synced}</span>
            <span className="badge badge-danger">Failed: {counts.failed}</span>
            <span className="badge badge-danger">Conflicts: {counts.conflict}</span>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSyncNow}
            disabled={syncRunning || (typeof navigator !== 'undefined' && navigator.onLine === false)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            {syncRunning ? <RefreshCw size={14} className="spin-icon" /> : <RefreshCw size={14} />}
            {syncRunning ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>

        {!isOnline && (
          <div className="alert alert-warning" style={{ marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <WifiOff size={16} /> Offline — queued transactions will sync automatically when connectivity returns.
          </div>
        )}
        {actionError && (
          <div className="alert alert-danger" style={{ marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <AlertTriangle size={16} /> {actionError}
          </div>
        )}
        {actionMessage && (
          <div className="alert alert-success" style={{ marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <CheckCircle2 size={16} /> {actionMessage}
          </div>
        )}

        <div style={{ overflowY: 'auto', flex: 1, minHeight: '140px' }}>
          {loading ? (
            <div className="empty-state" style={{ padding: '2rem' }}>
              <Clock size={24} />
              <p>Loading sync queue...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state" style={{ padding: '2rem' }}>
              <CheckCircle2 size={28} />
              <p>No offline transactions in queue.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {items.map((item) => {
                const badge = getStatusBadgeInfo(item.status);
                const canDiscard = item.status === 'failed' || item.status === 'conflict';
                return (
                  <div
                    key={item.client_tx_id}
                    style={{
                      border: '1px solid var(--border-color, #cbd5e1)',
                      borderRadius: '8px',
                      padding: '0.65rem 0.85rem',
                      background: 'var(--bg-secondary, #f8fafc)',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <div>
                        <strong>{item.typeLabel}</strong> · <span>{item.customerName}</span> · <code>{item.loanCode}</code>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <strong>₹{item.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                        <span className={`badge ${badge.className}`}>{badge.label}</span>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.3rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <span>TX: <code>{item.client_tx_id}</code></span>
                      <span>Receipt: <code>{item.receiptNo}</code></span>
                      <span>Created: {item.created_at ? new Date(item.created_at).toLocaleString() : '-'}</span>
                    </div>

                    {item.last_error && (
                      <div style={{ fontSize: '0.78rem', color: item.status === 'failed' || item.status === 'conflict' ? '#b91c1c' : '#92400e', marginTop: '0.3rem' }}>
                        {item.http_status ? `[HTTP ${item.http_status}] ` : ''}
                        {item.last_error}
                      </div>
                    )}

                    {canDiscard && (
                      <div style={{ marginTop: '0.45rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                        {confirmDiscardId === item.client_tx_id ? (
                          <>
                            <span style={{ fontSize: '0.78rem', color: '#b91c1c', fontWeight: 600 }}>
                              Confirm permanent discard? (Any collected cash will NOT be synced to server!)
                            </span>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleConfirmDiscard(item.client_tx_id)}
                            >
                              Confirm Discard
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setConfirmDiscardId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleRetryItem(item.client_tx_id)}
                              disabled={syncRunning}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                            >
                              <RefreshCw size={13} /> Retry
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setConfirmDiscardId(item.client_tx_id)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: '#b91c1c' }}
                            >
                              <Trash2 size={13} /> Discard
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
