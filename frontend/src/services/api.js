import { clearCachedDataOnLogout, getActiveUserId, initOfflineDb, resetOfflineDbConnection, setMeta } from './offlineDb.js';
import { getNetworkStatusSnapshot, refreshOfflineMeta } from './networkStatus.js';
import { executeCrashSafeMutation } from './syncQueue.js';
import {
  hydrateOfflineCache,
  cacheLoanDetail,
  cacheDashboardStats,
  getOfflineCustomers,
  getOfflineLoans,
  getOfflineLoanById,
  searchOfflineLoans,
  getOfflineLoansByNominee,
  getOfflineNominees,
  getOfflineNomineeCustomers,
  getOfflineBulkSummary,
  getOfflineReceipt,
  getOfflineSettings,
  getOfflineDisbursementRules,
  getOfflineDashboardStats,
} from './offlineCache.js';

const API_URL = import.meta.env?.VITE_API_URL || (import.meta.env?.PROD ? 'https://api.gokulfinance.qynova.in/api' : 'https://devapi.gokulfinance.qynova.in/api');

const getHeaders = () => {
  const token = localStorage.getItem('gokulam_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};

const handleResponse = async (response, { isLogin = false } = {}) => {
  if (response.status === 401 && !isLogin) {
    // Session is invalid (e.g. logged in on another device, logged out or expired).
    // Preserve IndexedDB and any pending sync_queue records; notify App to show login.
    const hadSession = !!localStorage.getItem('gokulam_token');
    localStorage.removeItem('gokulam_token');
    localStorage.removeItem('gokulam_user');
    await resetOfflineDbConnection();
    if (hadSession) {
      window.dispatchEvent(new CustomEvent('gokulam:auth-expired'));
    }
    const err = new Error('Session expired. Please sign in again.');
    err.status = 401;
    throw err;
  }
  if (!response.ok) {
    let errorMsg = 'Something went wrong';
    try {
      const data = await response.json();
      errorMsg = data.error || errorMsg;
    } catch (e) {
      // Ignore JSON parse error
    }
    const err = new Error(errorMsg);
    err.status = response.status;
    throw err;
  }
  return response.json();
};

// Builds a query string, skipping empty values
const toQuery = (filters = {}) => {
  const params = new URLSearchParams();
  Object.keys(filters).forEach(key => {
    if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
      params.append(key, filters[key]);
    }
  });
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

const request = async (path, { method = 'GET', body, signal, headers = {} } = {}) => {
  const options = { method, headers: { ...getHeaders(), ...headers } };
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  if (signal) {
    options.signal = signal;
  }
  const res = await fetch(`${API_URL}${path}`, options);
  return handleResponse(res);
};

const isNetworkFailure = (err) => {
  if (!err) return false;
  if (err.name === 'AbortError') return false;
  if (err.status !== undefined) return false; // Never fall back on HTTP 400/401/404/500 responses
  return err instanceof TypeError;
};

const readWithOfflineFallback = async (path, offlineFn, { signal, onOnlineSuccess } = {}) => {
  const { isOnline } = getNetworkStatusSnapshot();
  if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return offlineFn();
  }
  try {
    const data = await request(path, { method: 'GET', signal });
    if (onOnlineSuccess) {
      Promise.resolve(onOnlineSuccess(data)).catch(() => {});
    }
    return data;
  } catch (err) {
    if (isNetworkFailure(err)) {
      return offlineFn();
    }
    throw err;
  }
};

export const sendQueuedMutationRequest = ({ endpoint, method = 'POST', payload, clientTxId }) =>
  request(endpoint, {
    method,
    body: payload,
    headers: { 'X-Idempotency-Key': clientTxId },
  });

export const api = {
  // Authentication
  login: async (username, password) => {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    // A 401 here means wrong username/password: show the message instead of reloading the page
    const data = await handleResponse(res, { isLogin: true });
    if (data.token) {
      localStorage.setItem('gokulam_token', data.token);
      localStorage.setItem('gokulam_user', JSON.stringify(data.user));
      await initOfflineDb(data.user?.id);
      // Non-blocking bootstrap hydration of offline read cache
      void hydrateOfflineCache((path) => request(path), {
        onComplete: () => refreshOfflineMeta(),
      }).catch((err) => console.warn('Initial offline cache hydration failed:', err));
    }
    return data;
  },

  syncOfflineCache: () =>
    hydrateOfflineCache((path) => request(path), {
      onComplete: async () => {
        await setMeta('reconciliationPending', false);
        await refreshOfflineMeta();
      },
    }),

  logout: async () => {
    const userId = getActiveUserId();
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({})
      });
    } catch (e) {
      console.error('Logout request failed:', e);
    }
    await clearCachedDataOnLogout(userId);
    localStorage.removeItem('gokulam_token');
    localStorage.removeItem('gokulam_user');
  },

  getCurrentUser: () => {
    const userStr = localStorage.getItem('gokulam_user');
    return userStr ? JSON.parse(userStr) : null;
  },

  isAuthenticated: () => {
    return !!localStorage.getItem('gokulam_token');
  },

  getUsers: () => request('/auth/users'),

  changePassword: async (oldPassword, newPassword) => {
    const data = await request('/auth/change-password', { method: 'POST', body: { oldPassword, newPassword } });
    // The server issues a fresh session token after a password change (other devices are logged out)
    if (data && data.token) {
      localStorage.setItem('gokulam_token', data.token);
    }
    return data;
  },

  // Settings
  getSettings: () => readWithOfflineFallback('/app-settings', () => getOfflineSettings()),
  updateSettings: (settings) => request('/app-settings', { method: 'PUT', body: settings }),

  // Customers
  getCustomers: (filters = {}) =>
    readWithOfflineFallback(`/customers${toQuery(filters)}`, () => getOfflineCustomers(filters)),
  createCustomer: (customer) => request('/customers', { method: 'POST', body: customer }),
  updateCustomer: (id, customer) => request(`/customers/${id}`, { method: 'PUT', body: customer }),
  deleteCustomer: (id, cascade) => request(`/customers/${id}?cascade=${cascade}`, { method: 'DELETE' }),

  // Loans
  getLoans: (filters = {}) =>
    readWithOfflineFallback(`/loans${toQuery(filters)}`, () => getOfflineLoans(filters)),
  getLoanById: (id) =>
    readWithOfflineFallback(`/loans/${id}`, () => getOfflineLoanById(id), {
      onOnlineSuccess: (data) => cacheLoanDetail(data),
    }),
  createLoan: (loan) => request('/loans', { method: 'POST', body: loan }),
  updateLoan: (id, payload) => request(`/loans/${id}`, { method: 'PUT', body: payload }),
  deleteLoan: (id) => request(`/loans/${id}`, { method: 'DELETE' }),

  searchLoans: (query, customerType, { signal } = {}) => {
    const params = new URLSearchParams({ q: query });
    if (customerType) {
      params.append('customer_type', customerType);
    }
    return readWithOfflineFallback(
      `/loans/search?${params.toString()}`,
      () => searchOfflineLoans(query, customerType),
      { signal }
    );
  },

  getLoansByNominee: (nomineeId) =>
    readWithOfflineFallback(`/loans/by-nominee?nominee_id=${nomineeId}`, () =>
      getOfflineLoansByNominee(nomineeId)
    ),

  updateLoanExcessBalance: (loanId, payload) =>
    request(`/loans/${loanId}/excess-balance`, { method: 'PUT', body: payload }),

  // Loan disbursements
  disburseLoan: (loanId, payload) => request(`/loans/${loanId}/disburse`, { method: 'POST', body: payload }),
  getLoanDisbursements: (loanId) => request(`/loans/${loanId}/disbursements`),
  updateLoanDisbursement: (disbursementId, payload) =>
    request(`/loans/disbursements/${disbursementId}`, { method: 'PUT', body: payload }),
  deleteLoanDisbursement: (disbursementId) =>
    request(`/loans/disbursements/${disbursementId}`, { method: 'DELETE' }),

  // Collections
  collectPayment: (payment) =>
    executeCrashSafeMutation({
      entityType: 'collection',
      method: 'POST',
      endpoint: '/collections',
      payload: payment,
      sendRequest: ({ clientTxId, payload }) =>
        request('/collections', {
          method: 'POST',
          body: payload,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  collectBulkPayments: (payload) =>
    executeCrashSafeMutation({
      entityType: 'bulk_collection',
      method: 'POST',
      endpoint: '/collections/bulk',
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request('/collections/bulk', {
          method: 'POST',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  getBulkSummary: () => readWithOfflineFallback('/collections/bulk-summary', () => getOfflineBulkSummary()),
  updateCollection: (id, payload) => request(`/collections/${id}`, { method: 'PUT', body: payload }),
  updateBulkCollection: (groupCode, payload) =>
    request(`/collections/bulk/${groupCode}`, { method: 'PUT', body: payload }),

  // Cancel a payment (optional reason is stored and shown in Cancelled Entries)
  deleteCollection: (id, reason = '') =>
    request(`/collections/${id}`, { method: 'DELETE', body: { reason } }),
  deleteBulkCollection: (groupCode, reason = '') =>
    request(`/collections/bulk/${groupCode}`, { method: 'DELETE', body: { reason } }),

  // Cancelled entries & restore
  getCancelledCollections: (filters = {}) => request(`/collections/cancelled${toQuery(filters)}`),
  restoreCollection: (id) => request(`/collections/${id}/restore`, { method: 'POST', body: {} }),
  restoreBulkCollection: (groupCode) =>
    request(`/collections/bulk/${groupCode}/restore`, { method: 'POST', body: {} }),

  // Receipt data for a single payment (id) or a bulk entry (group)
  getReceipt: async ({ id, group } = {}) => {
    const isProvisionalRef =
      (typeof id === 'string' && id.startsWith('provisional:')) ||
      (typeof group === 'string' && group.startsWith('OFFLINE-'));
    if (isProvisionalRef) {
      return getOfflineReceipt({ id, group });
    }
    return readWithOfflineFallback(`/collections/receipt${toQuery({ id, group })}`, () =>
      getOfflineReceipt({ id, group })
    );
  },

  // Nominees Directory
  getNominees: (filters = {}) =>
    readWithOfflineFallback(`/nominees?${new URLSearchParams(filters).toString()}`, () =>
      getOfflineNominees(filters)
    ),
  getNomineeCustomers: (params = {}) =>
    readWithOfflineFallback(`/nominees/customers?${new URLSearchParams(params).toString()}`, () =>
      getOfflineNomineeCustomers(params)
    ),

  // Dashboard
  getDashboardStats: () =>
    readWithOfflineFallback(
      '/dashboard/stats',
      async () => {
        const cached = await getOfflineDashboardStats();
        if (cached && cached.stats) return cached.stats;
        throw new Error('Offline mode: dashboard statistics have not been synced yet.');
      },
      { onOnlineSuccess: (data) => cacheDashboardStats(data) }
    ),

  // Reports
  getCollectedReport: (filters) => request(`/reports/collected?${new URLSearchParams(filters).toString()}`),
  getCustomerCollectedReport: (filters = {}) =>
    request(`/reports/customer-collected?${new URLSearchParams(filters).toString()}`),
  getNomineeCollectedReport: (filters = {}) =>
    request(`/reports/nominee-collected?${new URLSearchParams(filters).toString()}`),
  getPendingReport: (filters) => request(`/reports/pending?${new URLSearchParams(filters).toString()}`),
  getPendingSummaryReport: (filters = {}) =>
    request(`/reports/pending-summary?${new URLSearchParams(filters).toString()}`),
  getAuditLogs: (filters = {}) => request(`/reports/audit-logs${toQuery(filters)}`),

  // Chit Disbursement Settings
  getDisbursementRules: () =>
    readWithOfflineFallback('/app-settings/disbursement', () => getOfflineDisbursementRules()),
  saveDisbursementRule: (rule) => request('/app-settings/disbursement', { method: 'POST', body: rule }),
  deleteDisbursementRule: (id) => request(`/app-settings/disbursement/${id}`, { method: 'DELETE' })
};
