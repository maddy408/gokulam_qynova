import { getLastSyncTime, getSyncQueueCounts } from './offlineDb.js';

const isLocalDevHost =
  import.meta.env?.DEV &&
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname);

const API_URL =
  import.meta.env?.VITE_API_URL ||
  (import.meta.env?.PROD
    ? 'https://api.gokulfinance.qynova.in/api'
    : isLocalDevHost
    ? 'http://127.0.0.1:5000/api'
    : 'https://devapi.gokulfinance.qynova.in/api');

const CHECK_INTERVAL_MS = 30000;
const PING_TIMEOUT_MS = 5000;

let state = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isChecking: false,
  lastSyncAt: null,
  pendingCount: 0,
  conflictCount: 0,
  failedCount: 0,
  lastCheckedAt: null,
};

const listeners = new Set();
let started = false;
let intervalId = null;

function notify() {
  const snapshot = { ...state };
  listeners.forEach((cb) => cb(snapshot));
}

export async function checkBackendConnectivity() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    state = {
      ...state,
      isOnline: false,
      isChecking: false,
      lastCheckedAt: new Date().toISOString(),
    };
    notify();
    return false;
  }

  state = { ...state, isChecking: true };
  notify();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);

  try {
    const token = localStorage.getItem('gokulam_token');
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const probeUrl = token
      ? `${API_URL}/auth/verify`
      : `${API_URL.replace(/\/api\/?$/, '')}/health`;
    const res = await fetch(probeUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });

    // Any response except 502-524 gateway/origin errors confirms the backend is reachable
    const reachable = res.status < 502 || res.status > 524;
    state = {
      ...state,
      isOnline: reachable,
      isChecking: false,
      lastCheckedAt: new Date().toISOString(),
    };
  } catch {
    state = {
      ...state,
      isOnline: false,
      isChecking: false,
      lastCheckedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeoutId);
  }

  await refreshOfflineMeta();
  notify();
  return state.isOnline;
}

export async function refreshOfflineMeta() {
  try {
    const [lastSyncAt, counts] = await Promise.all([
      getLastSyncTime(),
      getSyncQueueCounts(),
    ]);
    state = {
      ...state,
      lastSyncAt,
      pendingCount: counts.pendingCount,
      conflictCount: counts.conflictCount,
      failedCount: counts.failedCount,
    };
    notify();
  } catch {
    // Ignore IndexedDB read errors in restricted environments
  }
}

let handleOnlineRef = null;
let handleOfflineRef = null;
let handleVisibilityRef = null;

export function startNetworkMonitoring() {
  if (started || typeof window === 'undefined') return;
  started = true;

  handleOnlineRef = () => {
    checkBackendConnectivity();
  };

  handleOfflineRef = () => {
    state = {
      ...state,
      isOnline: false,
      isChecking: false,
      lastCheckedAt: new Date().toISOString(),
    };
    notify();
  };

  handleVisibilityRef = () => {
    if (document.visibilityState === 'visible') {
      checkBackendConnectivity();
    }
  };

  window.addEventListener('online', handleOnlineRef);
  window.addEventListener('offline', handleOfflineRef);
  document.addEventListener('visibilitychange', handleVisibilityRef);

  intervalId = setInterval(() => {
    checkBackendConnectivity();
  }, CHECK_INTERVAL_MS);

  refreshOfflineMeta().then(notify);
  checkBackendConnectivity();
}

export function stopNetworkMonitoring() {
  if (!started) return;
  started = false;
  if (typeof window !== 'undefined') {
    if (handleOnlineRef) window.removeEventListener('online', handleOnlineRef);
    if (handleOfflineRef) window.removeEventListener('offline', handleOfflineRef);
    if (handleVisibilityRef) document.removeEventListener('visibilitychange', handleVisibilityRef);
  }
  handleOnlineRef = null;
  handleOfflineRef = null;
  handleVisibilityRef = null;
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export function subscribeNetworkStatus(listener) {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

export function getNetworkStatusSnapshot() {
  return { ...state };
}

export function markNetworkOffline() {
  if (!state.isOnline && !state.isChecking) return;
  state = {
    ...state,
    isOnline: false,
    isChecking: false,
    lastCheckedAt: new Date().toISOString(),
  };
  notify();
}
