import { openDB } from 'idb';

export const OFFLINE_DB_PREFIX = 'gokulam_offline_db';
export const OFFLINE_DB_VERSION = 1;

export const STORES = {
  META: 'meta',
  CUSTOMERS: 'customers',
  LOANS: 'loans',
  EMI_SCHEDULES: 'emi_schedules',
  COLLECTIONS_CACHE: 'collections_cache',
  SYNC_QUEUE: 'sync_queue',
};

const READ_CACHE_STORES = [
  STORES.META,
  STORES.CUSTOMERS,
  STORES.LOANS,
  STORES.EMI_SCHEDULES,
  STORES.COLLECTIONS_CACHE,
];

let dbPromise = null;
let activeDbName = null;

export function getActiveUserId() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem('gokulam_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id != null ? String(parsed.id) : null;
  } catch {
    return null;
  }
}

export function getOfflineDbName(userId = getActiveUserId()) {
  if (!userId) return null;
  return `${OFFLINE_DB_PREFIX}_u_${userId}`;
}

function ensureStore(db, tx, name, options, indexes = []) {
  const store = db.objectStoreNames.contains(name)
    ? tx.objectStore(name)
    : db.createObjectStore(name, options);

  for (const { name: idxName, keyPath, options: idxOptions } of indexes) {
    if (!store.indexNames.contains(idxName)) {
      store.createIndex(idxName, keyPath, idxOptions);
    }
  }
}

export async function resetOfflineDbConnection() {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db?.close();
    } catch {
      // Ignore close errors
    }
    dbPromise = null;
    activeDbName = null;
  }
}

/**
 * Safely initializes or upgrades the user-scoped IndexedDB database without
 * deleting existing stores or pending sync_queue records.
 * Returns null if no authenticated user is present.
 */
export function initOfflineDb(userId = getActiveUserId()) {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  const dbName = getOfflineDbName(userId);
  if (!dbName) {
    return Promise.resolve(null);
  }

  if (dbPromise && activeDbName === dbName) {
    return dbPromise;
  }

  const openTargetDb = async () => {
    if (dbPromise && activeDbName !== dbName) {
      await resetOfflineDbConnection();
    }

    activeDbName = dbName;
    return openDB(dbName, OFFLINE_DB_VERSION, {
      upgrade(db, _oldVersion, _newVersion, tx) {
        ensureStore(db, tx, STORES.META, { keyPath: 'key' });

        ensureStore(db, tx, STORES.CUSTOMERS, { keyPath: 'id' }, [
          { name: 'customer_code', keyPath: 'customer_code', options: { unique: false } },
          { name: 'name', keyPath: 'name', options: { unique: false } },
          { name: 'mobile', keyPath: 'mobile', options: { unique: false } },
          { name: 'customer_type', keyPath: 'customer_type', options: { unique: false } },
          { name: 'nominee_id', keyPath: 'nominee_id', options: { unique: false } },
        ]);

        ensureStore(db, tx, STORES.LOANS, { keyPath: 'id' }, [
          { name: 'loan_code', keyPath: 'loan_code', options: { unique: false } },
          { name: 'customer_id', keyPath: 'customer_id', options: { unique: false } },
          { name: 'status', keyPath: 'status', options: { unique: false } },
          { name: 'loan_type', keyPath: 'loan_type', options: { unique: false } },
          { name: 'disbursement_status', keyPath: 'disbursement_status', options: { unique: false } },
        ]);

        ensureStore(db, tx, STORES.EMI_SCHEDULES, { keyPath: 'id' }, [
          { name: 'loan_id', keyPath: 'loan_id', options: { unique: false } },
          { name: 'status', keyPath: 'status', options: { unique: false } },
          { name: 'due_date', keyPath: 'due_date', options: { unique: false } },
        ]);

        ensureStore(db, tx, STORES.COLLECTIONS_CACHE, { keyPath: 'id' }, [
          { name: 'loan_id', keyPath: 'loan_id', options: { unique: false } },
          { name: 'collection_group', keyPath: 'collection_group', options: { unique: false } },
          { name: 'payment_date', keyPath: 'payment_date', options: { unique: false } },
        ]);

        ensureStore(db, tx, STORES.SYNC_QUEUE, { keyPath: 'client_tx_id' }, [
          { name: 'status', keyPath: 'status', options: { unique: false } },
          { name: 'created_at', keyPath: 'created_at', options: { unique: false } },
          { name: 'entity_type', keyPath: 'entity_type', options: { unique: false } },
        ]);
      },
      blocking() {
        resetOfflineDbConnection();
      },
      terminated() {
        dbPromise = null;
        activeDbName = null;
      },
    }).catch((err) => {
      console.error('Failed to initialize IndexedDB:', err);
      dbPromise = null;
      activeDbName = null;
      return null;
    });
  };

  dbPromise = openTargetDb();
  return dbPromise;
}

/**
 * Clears read-only cached financial stores on explicit logout while
 * preserving sync_queue so unsynced transactions are never silently discarded.
 */
export async function clearCachedDataOnLogout(userId = getActiveUserId()) {
  if (!userId) {
    await resetOfflineDbConnection();
    return;
  }
  const db = await initOfflineDb(userId);
  if (db) {
    const tx = db.transaction(READ_CACHE_STORES, 'readwrite');
    await Promise.all(READ_CACHE_STORES.map((storeName) => tx.objectStore(storeName).clear()));
    await tx.done;
  }
  await resetOfflineDbConnection();
}

export async function getMeta(key) {
  const db = await initOfflineDb();
  if (!db) return null;
  const tx = db.transaction(STORES.META, 'readonly');
  const record = await tx.objectStore(STORES.META).get(key);
  await tx.done;
  return record ? record.value : null;
}

export async function setMeta(key, value) {
  const db = await initOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORES.META, 'readwrite');
  await tx.objectStore(STORES.META).put({
    key,
    value,
    updatedAt: new Date().toISOString(),
  });
  await tx.done;
}

export async function getLastSyncTime() {
  return getMeta('lastSyncAt');
}

export async function setLastSyncTime(isoString = new Date().toISOString()) {
  return setMeta('lastSyncAt', isoString);
}

export async function getSyncQueueCounts() {
  const db = await initOfflineDb();
  if (!db) return { pendingCount: 0, conflictCount: 0, failedCount: 0 };
  try {
    const tx = db.transaction(STORES.SYNC_QUEUE, 'readonly');
    const store = tx.objectStore(STORES.SYNC_QUEUE);
    const all = await store.getAll();
    await tx.done;
    let pendingCount = 0;
    let conflictCount = 0;
    let failedCount = 0;
    for (const item of all) {
      if (
        item.status === 'persisted' ||
        item.status === 'pending' ||
        item.status === 'paused' ||
        item.status === 'syncing' ||
        item.status === 'sending'
      ) {
        pendingCount += 1;
      } else if (item.status === 'conflict') {
        conflictCount += 1;
      } else if (item.status === 'failed') {
        failedCount += 1;
      }
    }
    return { pendingCount, conflictCount, failedCount };
  } catch {
    return { pendingCount: 0, conflictCount: 0, failedCount: 0 };
  }
}

export async function getPendingSyncCount() {
  const { pendingCount, conflictCount } = await getSyncQueueCounts();
  return pendingCount + conflictCount;
}
