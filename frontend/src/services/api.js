const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://api.gokulfinance.qynova.in/api' : 'https://devapi.gokulfinance.qynova.in/api');

const getHeaders = () => {
  const token = localStorage.getItem('gokulam_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};

const handleResponse = async (response, { isLogin = false } = {}) => {
  if (response.status === 401 && !isLogin) {
    // Session is invalid (e.g. logged in on another device, logged out or expired)
    localStorage.removeItem('gokulam_token');
    localStorage.removeItem('gokulam_user');
    window.location.reload();
  }
  if (!response.ok) {
    let errorMsg = 'Something went wrong';
    try {
      const data = await response.json();
      errorMsg = data.error || errorMsg;
    } catch (e) {
      // Ignore JSON parse error
    }
    throw new Error(errorMsg);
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

const request = async (path, { method = 'GET', body, signal } = {}) => {
  const options = { method, headers: getHeaders() };
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  if (signal) {
    options.signal = signal;
  }
  const res = await fetch(`${API_URL}${path}`, options);
  return handleResponse(res);
};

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
    }
    return data;
  },

  logout: async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({})
      });
    } catch (e) {
      console.error('Logout request failed:', e);
    }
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
  getSettings: () => request('/app-settings'),
  updateSettings: (settings) => request('/app-settings', { method: 'PUT', body: settings }),

  // Customers
  getCustomers: (filters = {}) => request(`/customers${toQuery(filters)}`),
  createCustomer: (customer) => request('/customers', { method: 'POST', body: customer }),
  updateCustomer: (id, customer) => request(`/customers/${id}`, { method: 'PUT', body: customer }),
  deleteCustomer: (id, cascade) => request(`/customers/${id}?cascade=${cascade}`, { method: 'DELETE' }),

  // Loans
  getLoans: (filters = {}) => request(`/loans${toQuery(filters)}`),
  getLoanById: (id) => request(`/loans/${id}`),
  createLoan: (loan) => request('/loans', { method: 'POST', body: loan }),
  updateLoan: (id, payload) => request(`/loans/${id}`, { method: 'PUT', body: payload }),
  deleteLoan: (id) => request(`/loans/${id}`, { method: 'DELETE' }),

  searchLoans: (query, customerType, { signal } = {}) => {
    const params = new URLSearchParams({ q: query });
    if (customerType) {
      params.append('customer_type', customerType);
    }
    return request(`/loans/search?${params.toString()}`, { signal });
  },

  getLoansByNominee: (nomineeId) => request(`/loans/by-nominee?nominee_id=${nomineeId}`),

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
  collectPayment: (payment) => request('/collections', { method: 'POST', body: payment }),
  collectBulkPayments: (payload) => request('/collections/bulk', { method: 'POST', body: payload }),
  getBulkSummary: () => request('/collections/bulk-summary'),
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
  getReceipt: ({ id, group } = {}) => request(`/collections/receipt${toQuery({ id, group })}`),

  // Nominees Directory
  getNominees: (filters = {}) => request(`/nominees?${new URLSearchParams(filters).toString()}`),
  getNomineeCustomers: (params = {}) => request(`/nominees/customers?${new URLSearchParams(params).toString()}`),

  // Dashboard
  getDashboardStats: () => request('/dashboard/stats'),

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
  getDisbursementRules: () => request('/app-settings/disbursement'),
  saveDisbursementRule: (rule) => request('/app-settings/disbursement', { method: 'POST', body: rule }),
  deleteDisbursementRule: (id) => request(`/app-settings/disbursement/${id}`, { method: 'DELETE' })
};
