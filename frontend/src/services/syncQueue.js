import { initOfflineDb, STORES, getActiveUserId } from './offlineDb.js';
import { getNetworkStatusSnapshot, markNetworkOffline, refreshOfflineMeta } from './networkStatus.js';
import { provisionalReceiptNumberFor } from './offlineCache.js';

export const TX_STATUS = {
  PERSISTED: 'persisted',
  SENDING: 'sending',
  SYNCED: 'synced',
  PENDING: 'pending',
  PAUSED: 'paused',
  FAILED: 'failed',
  CONFLICT: 'conflict',
};

export function generateClientTxId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function clonePayload(payload) {
  return JSON.parse(JSON.stringify(payload ?? {}));
}

/**
 * Persists a financial mutation in the user-scoped IndexedDB `sync_queue`
 * and awaits transaction completion BEFORE any network request is sent.
 */
export async function persistTransaction({ entityType, method, endpoint, payload }) {
  const userId = getActiveUserId();
  if (!userId) {
    throw new Error('Authentication required before persisting financial transaction.');
  }

  const db = await initOfflineDb(userId);
  if (!db) {
    throw new Error('Offline transaction storage is unavailable; request aborted to prevent unrecorded payment.');
  }

  const record = {
    client_tx_id: generateClientTxId(),
    user_id: Number(userId),
    entity_type: entityType,
    method: String(method || 'POST').toUpperCase(),
    endpoint,
    payload: clonePayload(payload),
    status: TX_STATUS.PERSISTED,
    retry_count: 0,
    created_at: new Date().toISOString(),
    last_error: null,
    http_status: null,
    server_response: null,
    synced_at: null,
  };

  const tx = db.transaction(STORES.SYNC_QUEUE, 'readwrite');
  await tx.objectStore(STORES.SYNC_QUEUE).put(record);
  await tx.done;

  return record;
}

export async function updateTransactionState(clientTxId, patch, userId = getActiveUserId()) {
  if (!userId || !clientTxId) return null;
  const db = await initOfflineDb(userId);
  if (!db) return null;

  const tx = db.transaction(STORES.SYNC_QUEUE, 'readwrite');
  const store = tx.objectStore(STORES.SYNC_QUEUE);
  const existing = await store.get(clientTxId);
  if (!existing) {
    await tx.done;
    return null;
  }

  const updated = {
    ...existing,
    ...patch,
    // Never allow retries/updates to mutate client_tx_id, user_id, or original payload
    client_tx_id: existing.client_tx_id,
    user_id: existing.user_id,
    payload: existing.payload,
  };
  await store.put(updated);
  await tx.done;
  return updated;
}

export async function getTransactionRecord(clientTxId, userId = getActiveUserId()) {
  if (!userId || !clientTxId) return null;
  const db = await initOfflineDb(userId);
  if (!db) return null;
  const tx = db.transaction(STORES.SYNC_QUEUE, 'readonly');
  return tx.objectStore(STORES.SYNC_QUEUE).get(clientTxId);
}

function buildProvisionalMutationResponse(entityType, record, { reason = 'offline' } = {}) {
  const receiptNo = provisionalReceiptNumberFor(entityType, record.client_tx_id);
  const offlineNotice =
    reason === 'network_drop'
      ? 'Connection lost – saved offline (pending sync)'
      : null;

  if (entityType === 'customer') {
    return {
      message: offlineNotice || 'Customer saved offline – pending sync',
      offline: true,
      is_provisional: true,
      sync_status: TX_STATUS.PENDING,
      client_tx_id: record.client_tx_id,
      customer: {
        id: `provisional:${record.client_tx_id}`,
        customer_code: receiptNo,
        ...record.payload,
        created_at: record.created_at,
        is_provisional: true,
        sync_status: TX_STATUS.PENDING,
      },
    };
  }
  if (entityType === 'loan') {
    return {
      message: offlineNotice || 'Loan saved offline – pending sync',
      offline: true,
      is_provisional: true,
      sync_status: TX_STATUS.PENDING,
      client_tx_id: record.client_tx_id,
      loan_id: `provisional:${record.client_tx_id}`,
      loan_code: record.payload?.loan_code || receiptNo,
    };
  }
  if (
    entityType === 'update_customer' ||
    entityType === 'delete_customer' ||
    entityType === 'update_loan' ||
    entityType === 'delete_loan' ||
    entityType === 'disburse_loan' ||
    entityType === 'update_disbursement' ||
    entityType === 'delete_disbursement' ||
    entityType === 'update_collection' ||
    entityType === 'delete_collection' ||
    entityType === 'restore_collection' ||
    entityType === 'restore_bulk_collection' ||
    entityType === 'update_bulk_collection' ||
    entityType === 'delete_bulk_collection'
  ) {
    return {
      message: offlineNotice || 'Changes saved offline – pending sync',
      offline: true,
      is_provisional: true,
      sync_status: TX_STATUS.PENDING,
      client_tx_id: record.client_tx_id,
    };
  }
  return {
    message: offlineNotice || 'PROVISIONAL RECEIPT – PENDING SYNC',
    offline: true,
    is_provisional: true,
    sync_status: TX_STATUS.PENDING,
    client_tx_id: record.client_tx_id,
    receipt_no: receiptNo,
    ...(entityType === 'bulk_collection'
      ? { bulk_group: receiptNo }
      : { collection_id: `provisional:${record.client_tx_id}` }),
  };
}

/**
 * Executes a crash-safe mutation:
 * 1. Persists record to IndexedDB (PERSISTED) and confirms commit.
 * 2. If offline, transitions to PENDING and aborts fetch cleanly.
 * 3. If online, transitions to SENDING and executes fetch with X-Idempotency-Key.
 * 4. Transitions to SYNCED / PENDING / PAUSED / FAILED / CONFLICT based on outcome.
 *    On transient network/5xx failures, keeps the record PENDING and returns a provisional
 *    response so callers never prompt the user to double-submit.
 */
export async function executeCrashSafeMutation({ entityType, method = 'POST', endpoint, payload, sendRequest }) {
  const record = await persistTransaction({ entityType, method, endpoint, payload });
  const ownerUserId = record.user_id;

  const { isOnline } = getNetworkStatusSnapshot();
  if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    await updateTransactionState(
      record.client_tx_id,
      {
        status: TX_STATUS.PENDING,
        last_error: 'Offline: transaction saved in sync queue.',
      },
      ownerUserId
    );
    await refreshOfflineMeta();
    return buildProvisionalMutationResponse(entityType, record, { reason: 'offline' });
  }

  await updateTransactionState(record.client_tx_id, { status: TX_STATUS.SENDING }, ownerUserId);

  try {
    const responseData = await sendRequest({
      clientTxId: record.client_tx_id,
      payload: record.payload,
    });

    await updateTransactionState(
      record.client_tx_id,
      {
        status: TX_STATUS.SYNCED,
        http_status: 200,
        server_response: responseData ?? null,
        synced_at: new Date().toISOString(),
        last_error: null,
      },
      ownerUserId
    );
    await refreshOfflineMeta();
    return responseData;
  } catch (err) {
    const httpStatus = err?.status ?? null;

    if (httpStatus === 401) {
      await updateTransactionState(
        record.client_tx_id,
        {
          status: TX_STATUS.PAUSED,
          http_status: 401,
          last_error: err.message || 'Session expired during transaction.',
        },
        ownerUserId
      );
      await refreshOfflineMeta();
      throw err;
    }
    if (httpStatus === 409) {
      await updateTransactionState(
        record.client_tx_id,
        {
          status: TX_STATUS.CONFLICT,
          http_status: 409,
          last_error: err.message || 'Transaction conflict.',
        },
        ownerUserId
      );
      await refreshOfflineMeta();
      throw err;
    }
    if (httpStatus === 400 || httpStatus === 404) {
      await updateTransactionState(
        record.client_tx_id,
        {
          status: TX_STATUS.FAILED,
          http_status: httpStatus,
          last_error: err.message || 'Validation failed.',
        },
        ownerUserId
      );
      await refreshOfflineMeta();
      throw err;
    }

    // Network TypeError, AbortError/timeout, or 5xx: preserve exact key & payload for safe idempotent retry
    // and return provisional response so the UI never triggers a duplicate submission.
    await updateTransactionState(
      record.client_tx_id,
      {
        status: TX_STATUS.PENDING,
        http_status: httpStatus,
        retry_count: record.retry_count + 1,
        last_error: err?.message || 'Network or server error; preserved for idempotent retry.',
      },
      ownerUserId
    );
    markNetworkOffline();
    await refreshOfflineMeta();
    return buildProvisionalMutationResponse(entityType, record, { reason: 'network_drop' });
  }
}
