import {
  initOfflineDb,
  STORES,
  getActiveUserId,
  getOfflineDbName,
  getMeta,
  setMeta,
  getPendingSyncCount as getDbPendingSyncCount,
} from './offlineDb.js';
import { TX_STATUS, updateTransactionState } from './syncQueue.js';
import { getNetworkStatusSnapshot, refreshOfflineMeta } from './networkStatus.js';

export const RETRY_BACKOFF_MS = [5000, 15000, 45000, 120000]; // 5s, 15s, 45s, 2m

const SUPPORTED_ENDPOINTS = new Set(['/collections', '/collections/bulk']);

let syncingFlag = false;
let syncInFlightPromise = null;
let paused = false;
let retryTimerId = null;

export function isSyncing() {
  return syncingFlag;
}

export function isSyncPaused() {
  return paused;
}

export async function getPendingSyncCount() {
  return getDbPendingSyncCount();
}

export function pauseSyncQueue() {
  paused = true;
  if (retryTimerId !== null) {
    clearTimeout(retryTimerId);
    retryTimerId = null;
  }
}

export async function resumeSyncQueue(options = {}) {
  paused = false;
  const userId = getActiveUserId();
  if (userId) {
    const db = await initOfflineDb(userId);
    if (db) {
      const items = await getSyncQueueItems(userId);
      for (const item of items) {
        if (item.status === TX_STATUS.PAUSED) {
          await updateTransactionState(item.client_tx_id, { status: TX_STATUS.PENDING }, userId);
        }
      }
      await refreshOfflineMeta();
    }
  }

  const { isOnline } = getNetworkStatusSnapshot();
  if (isOnline && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    return processSyncQueue(options);
  }
  return { processed: 0, synced: 0, skipped: true, reason: 'offline' };
}

export async function getSyncQueueItems(userId = getActiveUserId()) {
  if (!userId) return [];
  const db = await initOfflineDb(userId);
  if (!db) return [];

  const tx = db.transaction(STORES.SYNC_QUEUE, 'readonly');
  const all = await tx.objectStore(STORES.SYNC_QUEUE).getAll();
  await tx.done;

  return all.sort((a, b) => {
    const tA = String(a.created_at || '');
    const tB = String(b.created_at || '');
    if (tA !== tB) return tA.localeCompare(tB);
    return String(a.client_tx_id || '').localeCompare(String(b.client_tx_id || ''));
  });
}

/**
 * Only explicitly confirmed permanent failures (FAILED) or conflicts (CONFLICT)
 * may be discarded by the user. Never discards PENDING, SENDING, PAUSED, or SYNCED.
 */
export async function discardQueueItem(clientTxId, { confirmed = false } = {}) {
  if (!confirmed) {
    throw new Error('Explicit confirmation is required to discard a failed or conflicted transaction.');
  }
  const userId = getActiveUserId();
  if (!userId || !clientTxId) return false;
  const db = await initOfflineDb(userId);
  if (!db) return false;

  const tx = db.transaction(STORES.SYNC_QUEUE, 'readwrite');
  const store = tx.objectStore(STORES.SYNC_QUEUE);
  const existing = await store.get(clientTxId);
  if (!existing) {
    await tx.done;
    return false;
  }
  if (existing.status !== TX_STATUS.FAILED && existing.status !== TX_STATUS.CONFLICT) {
    await tx.done;
    throw new Error(`Cannot discard transaction in status "${existing.status}". Only FAILED or CONFLICT records can be discarded.`);
  }
  await store.delete(clientTxId);
  await tx.done;
  await refreshOfflineMeta();
  return true;
}

function decodeJwtUserId(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json =
      typeof atob === 'function'
        ? atob(base64)
        : Buffer.from(base64, 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return payload && payload.userId != null ? String(payload.userId) : null;
  } catch {
    return null;
  }
}

function verifyUserAndToken(expectedUserId) {
  const activeUserId = getActiveUserId();
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('gokulam_token') : null;

  if (!activeUserId || !token) {
    return { valid: false, reason: 'unauthenticated' };
  }
  if (expectedUserId != null && String(activeUserId) !== String(expectedUserId)) {
    return { valid: false, reason: 'user_changed' };
  }
  const expectedDbName = `gokulam_offline_db_u_${activeUserId}`;
  if (getOfflineDbName(activeUserId) !== expectedDbName) {
    return { valid: false, reason: 'db_mismatch' };
  }
  const tokenUserId = decodeJwtUserId(token);
  if (tokenUserId !== null && tokenUserId !== String(activeUserId)) {
    return { valid: false, reason: 'token_user_mismatch' };
  }
  return { valid: true, userId: activeUserId, token };
}

function extractLoanIds(item) {
  const ids = new Set();
  if (item?.entity_type === 'collection' && item?.payload?.loan_id != null) {
    ids.add(Number(item.payload.loan_id));
  } else if (item?.entity_type === 'bulk_collection' && Array.isArray(item?.payload?.payments)) {
    for (const p of item.payload.payments) {
      if (p?.loan_id != null) ids.add(Number(p.loan_id));
    }
  }
  return Array.from(ids);
}

function isTransientError(err) {
  if (!err) return true;
  if (err.name === 'AbortError' || err instanceof TypeError) return true;
  const status = err.status;
  if (status === undefined || status === null) return true;
  return status >= 500;
}

function scheduleRetry(delayMs, options) {
  if (paused || retryTimerId !== null) return;
  retryTimerId = setTimeout(() => {
    retryTimerId = null;
    if (!paused) {
      void processSyncQueue(options).catch(() => {});
    }
  }, delayMs);
}

async function withSyncLock(fn) {
  if (syncInFlightPromise) {
    return syncInFlightPromise;
  }

  const run = async () => {
    if (
      typeof navigator !== 'undefined' &&
      navigator.locks &&
      typeof navigator.locks.request === 'function'
    ) {
      return navigator.locks.request(
        'gokulam_sync_queue_lock',
        { ifAvailable: true },
        async (lock) => {
          if (!lock) {
            return { processed: 0, synced: 0, skipped: true, reason: 'lock_busy' };
          }
          return fn();
        }
      );
    }
    return fn();
  };

  syncInFlightPromise = run().finally(() => {
    syncInFlightPromise = null;
  });
  return syncInFlightPromise;
}

async function defaultSendRequest({ endpoint, method, payload, clientTxId }) {
  const { sendQueuedMutationRequest } = await import('./api.js');
  return sendQueuedMutationRequest({ endpoint, method, payload, clientTxId });
}

/**
 * Processes eligible sync_queue transactions sequentially in FIFO (created_at ASC) order.
 * Preserves per-loan ordering and original client_tx_id/X-Idempotency-Key across retries.
 */
export async function processSyncQueue(options = {}) {
  const { sendRequest = defaultSendRequest, onComplete } = options;

  if (paused) {
    return { processed: 0, synced: 0, paused: true };
  }

  const { isOnline } = getNetworkStatusSnapshot();
  if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return { processed: 0, synced: 0, skipped: true, reason: 'offline' };
  }

  const authCheck = verifyUserAndToken();
  if (!authCheck.valid) {
    return { processed: 0, synced: 0, skipped: true, reason: authCheck.reason };
  }
  const ownerUserId = authCheck.userId;

  return withSyncLock(async () => {
    if (paused) {
      return { processed: 0, synced: 0, paused: true };
    }

    syncingFlag = true;
    let processed = 0;
    let synced = 0;
    let failed = 0;
    let conflicted = 0;
    let stoppedReason = null;

    try {
      const items = await getSyncQueueItems(ownerUserId);
      const blockedLoanIds = new Set();

      // Any existing unresolved FAILED / CONFLICT / PAUSED item blocks later items for the same loan
      for (const item of items) {
        if (
          item.status === TX_STATUS.FAILED ||
          item.status === TX_STATUS.CONFLICT ||
          item.status === TX_STATUS.PAUSED
        ) {
          for (const lid of extractLoanIds(item)) {
            blockedLoanIds.add(lid);
          }
        }
      }

      const eligibleStatuses = new Set([
        TX_STATUS.PENDING,
        TX_STATUS.PERSISTED,
        TX_STATUS.SENDING, // Recover interrupted SENDING records using original idempotency key
      ]);

      for (const item of items) {
        if (paused) {
          stoppedReason = 'paused';
          break;
        }

        // Re-verify active user and token before EVERY transaction
        const perItemAuth = verifyUserAndToken(ownerUserId);
        if (!perItemAuth.valid || Number(item.user_id) !== Number(ownerUserId)) {
          stoppedReason = perItemAuth.reason || 'user_mismatch';
          break;
        }

        if (!eligibleStatuses.has(item.status)) {
          continue;
        }

        if (!SUPPORTED_ENDPOINTS.has(item.endpoint) || item.method !== 'POST') {
          continue;
        }

        const itemLoanIds = extractLoanIds(item);
        if (itemLoanIds.some((lid) => blockedLoanIds.has(lid))) {
          // Do not allow a later transaction for the same loan to bypass an earlier unresolved one
          continue;
        }

        if (item.next_retry_at && Date.now() < Date.parse(item.next_retry_at)) {
          for (const lid of itemLoanIds) blockedLoanIds.add(lid);
          continue;
        }

        // Atomically transition to SENDING before network dispatch
        let sendingUpdated;
        try {
          sendingUpdated = await updateTransactionState(
            item.client_tx_id,
            { status: TX_STATUS.SENDING },
            ownerUserId
          );
        } catch {
          stoppedReason = 'db_update_failed';
          break;
        }
        if (!sendingUpdated) {
          stoppedReason = 'db_update_failed';
          break;
        }

        processed += 1;

        try {
          const responseData = await sendRequest({
            endpoint: item.endpoint,
            method: item.method,
            payload: item.payload,
            clientTxId: item.client_tx_id,
          });

          try {
            const doneUpdated = await updateTransactionState(
              item.client_tx_id,
              {
                status: TX_STATUS.SYNCED,
                http_status: 200,
                server_response: responseData ?? null,
                synced_at: new Date().toISOString(),
                last_error: null,
                next_retry_at: null,
              },
              ownerUserId
            );
            if (!doneUpdated) {
              stoppedReason = 'db_update_failed';
              break;
            }
          } catch {
            stoppedReason = 'db_update_failed';
            break;
          }

          synced += 1;
          await refreshOfflineMeta();
        } catch (err) {
          const httpStatus = err?.status ?? null;

          if (httpStatus === 401) {
            try {
              await updateTransactionState(
                item.client_tx_id,
                {
                  status: TX_STATUS.PAUSED,
                  http_status: 401,
                  last_error: err?.message || 'Session expired during synchronization.',
                },
                ownerUserId
              );
            } catch {
              // Ignore secondary DB error while pausing
            }
            pauseSyncQueue();
            if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
              window.dispatchEvent(new CustomEvent('gokulam:auth-expired'));
            }
            await refreshOfflineMeta();
            stoppedReason = 'auth_expired';
            break;
          }

          if (httpStatus === 409) {
            try {
              await updateTransactionState(
                item.client_tx_id,
                {
                  status: TX_STATUS.CONFLICT,
                  http_status: 409,
                  last_error: err?.message || 'Transaction conflict.',
                },
                ownerUserId
              );
            } catch {
              stoppedReason = 'db_update_failed';
              break;
            }
            conflicted += 1;
            for (const lid of itemLoanIds) blockedLoanIds.add(lid);
            await refreshOfflineMeta();
            continue;
          }

          if (httpStatus === 400 || httpStatus === 404) {
            try {
              await updateTransactionState(
                item.client_tx_id,
                {
                  status: TX_STATUS.FAILED,
                  http_status: httpStatus,
                  last_error: err?.message || 'Validation failed.',
                },
                ownerUserId
              );
            } catch {
              stoppedReason = 'db_update_failed';
              break;
            }
            failed += 1;
            for (const lid of itemLoanIds) blockedLoanIds.add(lid);
            await refreshOfflineMeta();
            continue;
          }

          if (isTransientError(err)) {
            const nextRetryCount = (item.retry_count || 0) + 1;
            const delayMs =
              RETRY_BACKOFF_MS[Math.min(nextRetryCount - 1, RETRY_BACKOFF_MS.length - 1)];
            try {
              await updateTransactionState(
                item.client_tx_id,
                {
                  status: TX_STATUS.PENDING,
                  http_status: httpStatus,
                  retry_count: nextRetryCount,
                  last_error: err?.message || 'Transient failure; scheduled for retry.',
                  next_retry_at: new Date(Date.now() + delayMs).toISOString(),
                },
                ownerUserId
              );
            } catch {
              stoppedReason = 'db_update_failed';
              break;
            }
            await refreshOfflineMeta();
            scheduleRetry(delayMs, options);
            stoppedReason = 'transient_error';
            break;
          }
        }
      }

      const reconPending = await getMeta('reconciliationPending');
      if (synced > 0) {
        await setMeta('reconciliationPending', true);
      }

      if ((synced > 0 || reconPending) && onComplete) {
        try {
          await onComplete({ synced, processed });
          await setMeta('reconciliationPending', false);
        } catch {
          // Keep reconciliationPending = true so next online sync retries hydration
        }
      }

      return { processed, synced, failed, conflicted, stoppedReason };
    } finally {
      syncingFlag = false;
    }
  });
}
