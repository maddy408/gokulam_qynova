import { clearCachedDataOnLogout, getActiveUserId, initOfflineDb, resetOfflineDbConnection, setMeta } from './offlineDb.js';
import { getNetworkStatusSnapshot, refreshOfflineMeta } from './networkStatus.js';
import { executeCrashSafeMutation } from './syncQueue.js';
import {
  hydrateOfflineCache,
  cacheCustomersList,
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
  getOfflineUsers,
  getOfflineCancelledCollections,
  getOfflineCollectedReport,
  getOfflineCustomerCollectedReport,
  getOfflineNomineeCollectedReport,
  getOfflinePendingReport,
  getOfflinePendingSummaryReport,
} from './offlineCache.js';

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

const request = async (path, { method = 'GET', body, signal, headers = {}, timeoutMs = 12000 } = {}) => {
  const options = { method, headers: { ...getHeaders(), ...headers } };
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  let controller = null;
  let timeoutId = null;
  if (signal) {
    options.signal = signal;
  } else if (typeof AbortController !== 'undefined' && timeoutMs > 0) {
    controller = new AbortController();
    options.signal = controller.signal;
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }
  try {
    const res = await fetch(`${API_URL}${path}`, options);
    return handleResponse(res);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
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

  getUsers: () => readWithOfflineFallback('/auth/users', () => getOfflineUsers()),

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
    readWithOfflineFallback(`/customers${toQuery(filters)}`, () => getOfflineCustomers(filters), {
      onOnlineSuccess: (data) => {
        if (filters.compact || filters.search || (filters.nomineeFilter && filters.nomineeFilter !== 'all')) return;
        if (Array.isArray(data)) {
          return cacheCustomersList(data);
        }
        const rows = Array.isArray(data?.data) ? data.data : [];
        if (Number(filters.page || 1) === 1 && rows.length >= Number(data?.total || 0)) {
          return cacheCustomersList(rows);
        }
      },
    }),
  searchCustomers: (q, { customerType, limit = 20, signal } = {}) =>
    request(`/customers/search${toQuery({ q, customer_type: customerType, limit })}`, { signal }),
  getCustomerChitHistory: (customerId) =>
    request(`/customers/${customerId}/chit-history`),

  // Recycle Bin (Admin-only)
  getRecycleBin: (filters = {}) =>
    request(`/recycle-bin${toQuery(filters)}`),
  getRecycleBinItem: (id) =>
    request(`/recycle-bin/${id}`),
  moveLoanToRecycleBin: (id) =>
    request(`/recycle-bin/loans/${id}`, { method: 'POST' }),
  restoreFromRecycleBin: (id) =>
    request(`/recycle-bin/${id}/restore`, { method: 'POST' }),
  createCustomer: async (customer) => {
    const res = await executeCrashSafeMutation({
      entityType: 'customer',
      method: 'POST',
      endpoint: '/customers',
      payload: customer,
      sendRequest: ({ clientTxId, payload }) =>
        request('/customers', {
          method: 'POST',
          body: payload,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    });
    if (!res?.is_provisional) {
      void api.syncOfflineCache().catch(() => {});
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },
  updateCustomer: async (id, customer) => {
    const res = await executeCrashSafeMutation({
      entityType: 'update_customer',
      method: 'PUT',
      endpoint: `/customers/${id}`,
      payload: customer,
      sendRequest: ({ clientTxId, payload }) =>
        request(`/customers/${id}`, {
          method: 'PUT',
          body: payload,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    });
    if (!res?.is_provisional) {
      void api.syncOfflineCache().catch(() => {});
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },
  deleteCustomer: async (id, cascade) => {
    const res = await executeCrashSafeMutation({
      entityType: 'delete_customer',
      method: 'DELETE',
      endpoint: `/customers/${id}?cascade=${cascade}`,
      payload: { id, cascade },
      sendRequest: ({ clientTxId }) =>
        request(`/customers/${id}?cascade=${cascade}`, {
          method: 'DELETE',
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    });
    if (!res?.is_provisional) {
      void api.syncOfflineCache().catch(() => {});
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },

  // Loans
  getLoans: (filters = {}) =>
    readWithOfflineFallback(`/loans${toQuery(filters)}`, () => getOfflineLoans(filters)),
  getLoanById: (id) =>
    readWithOfflineFallback(`/loans/${id}`, () => getOfflineLoanById(id), {
      onOnlineSuccess: (data) => cacheLoanDetail(data),
    }),
  createLoan: (loan) =>
    executeCrashSafeMutation({
      entityType: 'loan',
      method: 'POST',
      endpoint: '/loans',
      payload: loan,
      sendRequest: ({ clientTxId, payload }) =>
        request('/loans', {
          method: 'POST',
          body: payload,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  updateLoan: (id, payload) =>
    executeCrashSafeMutation({
      entityType: 'update_loan',
      method: 'PUT',
      endpoint: `/loans/${id}`,
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/loans/${id}`, {
          method: 'PUT',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  deleteLoan: (id) =>
    executeCrashSafeMutation({
      entityType: 'delete_loan',
      method: 'DELETE',
      endpoint: `/loans/${id}`,
      payload: { id },
      sendRequest: ({ clientTxId }) =>
        request(`/loans/${id}`, {
          method: 'DELETE',
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),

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
  disburseLoan: (loanId, payload) =>
    executeCrashSafeMutation({
      entityType: 'disburse_loan',
      method: 'POST',
      endpoint: `/loans/${loanId}/disburse`,
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/loans/${loanId}/disburse`, {
          method: 'POST',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  getLoanDisbursements: (loanId) =>
    readWithOfflineFallback(`/loans/${loanId}/disbursements`, async () => {
      const loan = await getOfflineLoanById(loanId);
      return loan?.disbursements || [];
    }),
  updateLoanDisbursement: (disbursementId, payload) =>
    executeCrashSafeMutation({
      entityType: 'update_disbursement',
      method: 'PUT',
      endpoint: `/loans/disbursements/${disbursementId}`,
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/loans/disbursements/${disbursementId}`, {
          method: 'PUT',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  deleteLoanDisbursement: (disbursementId) =>
    executeCrashSafeMutation({
      entityType: 'delete_disbursement',
      method: 'DELETE',
      endpoint: `/loans/disbursements/${disbursementId}`,
      payload: { id: disbursementId },
      sendRequest: ({ clientTxId }) =>
        request(`/loans/disbursements/${disbursementId}`, {
          method: 'DELETE',
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),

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
  updateCollection: (id, payload) =>
    executeCrashSafeMutation({
      entityType: 'update_collection',
      method: 'PUT',
      endpoint: `/collections/${id}`,
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/${id}`, {
          method: 'PUT',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  updateBulkCollection: (groupCode, payload) =>
    executeCrashSafeMutation({
      entityType: 'update_bulk_collection',
      method: 'PUT',
      endpoint: `/collections/bulk/${groupCode}`,
      payload,
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/bulk/${groupCode}`, {
          method: 'PUT',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),

  // Cancel a payment (optional reason is stored and shown in Cancelled Entries)
  deleteCollection: (id, reason = '') =>
    executeCrashSafeMutation({
      entityType: 'delete_collection',
      method: 'DELETE',
      endpoint: `/collections/${id}`,
      payload: { reason },
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/${id}`, {
          method: 'DELETE',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  deleteBulkCollection: (groupCode, reason = '') =>
    executeCrashSafeMutation({
      entityType: 'delete_bulk_collection',
      method: 'DELETE',
      endpoint: `/collections/bulk/${groupCode}`,
      payload: { reason },
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/bulk/${groupCode}`, {
          method: 'DELETE',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),

  // Cancelled entries & restore
  getCancelledCollections: (filters = {}) =>
    readWithOfflineFallback(`/collections/cancelled${toQuery(filters)}`, () =>
      getOfflineCancelledCollections(filters)
    ),
  restoreCollection: (id) =>
    executeCrashSafeMutation({
      entityType: 'restore_collection',
      method: 'POST',
      endpoint: `/collections/${id}/restore`,
      payload: {},
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/${id}/restore`, {
          method: 'POST',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),
  restoreBulkCollection: (groupCode) =>
    executeCrashSafeMutation({
      entityType: 'restore_bulk_collection',
      method: 'POST',
      endpoint: `/collections/bulk/${groupCode}/restore`,
      payload: {},
      sendRequest: ({ clientTxId, payload: body }) =>
        request(`/collections/bulk/${groupCode}/restore`, {
          method: 'POST',
          body,
          headers: { 'X-Idempotency-Key': clientTxId },
        }),
    }),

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
  createSpecialCustomerGroup: async (payload) => {
    const res = await request('/nominees/groups', { method: 'POST', body: payload });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },
  addGroupMembers: async (leaderId, payload) => {
    const res = await request(`/nominees/groups/${leaderId}/members`, { method: 'POST', body: payload });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },
  removeGroupMember: async (leaderId, memberId) => {
    const res = await request(`/nominees/groups/${leaderId}/members/${memberId}`, { method: 'DELETE' });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gokulam:customers-changed'));
    }
    return res;
  },
  getSpecialChitCards: (params = {}) =>
    request(`/nominees/chit-cards?${new URLSearchParams(params).toString()}`),
  updateLoanChitCardStatus: (loanId, brought) =>
    request(`/nominees/loans/${loanId}/chit-card`, {
      method: 'PUT',
      body: { brought: Boolean(brought) },
    }),
  bulkUpdateGroupChitCards: (leaderId, brought) =>
    request(`/nominees/groups/${leaderId}/chit-cards/bulk`, {
      method: 'PUT',
      body: { brought: Boolean(brought) },
    }),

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
  getCollectedReport: (filters) =>
    readWithOfflineFallback(`/reports/collected?${new URLSearchParams(filters).toString()}`, () =>
      getOfflineCollectedReport(filters)
    ),
  getCustomerCollectedReport: (filters = {}) =>
    readWithOfflineFallback(`/reports/customer-collected?${new URLSearchParams(filters).toString()}`, () =>
      getOfflineCustomerCollectedReport(filters)
    ),
  getNomineeCollectedReport: (filters = {}) =>
    readWithOfflineFallback(`/reports/nominee-collected?${new URLSearchParams(filters).toString()}`, () =>
      getOfflineNomineeCollectedReport(filters)
    ),
  getPendingReport: (filters) =>
    readWithOfflineFallback(`/reports/pending?${new URLSearchParams(filters).toString()}`, () =>
      getOfflinePendingReport(filters)
    ),
  getPendingSummaryReport: (filters = {}) =>
    readWithOfflineFallback(`/reports/pending-summary?${new URLSearchParams(filters).toString()}`, () =>
      getOfflinePendingSummaryReport(filters)
    ),
  getAuditLogs: (filters = {}) => request(`/reports/audit-logs${toQuery(filters)}`),

  // Chit Disbursement Settings
  getDisbursementRules: () =>
    readWithOfflineFallback('/app-settings/disbursement', () => getOfflineDisbursementRules()),
  saveDisbursementRule: (rule) => request('/app-settings/disbursement', { method: 'POST', body: rule }),
  deleteDisbursementRule: (id) => request(`/app-settings/disbursement/${id}`, { method: 'DELETE' })
};
