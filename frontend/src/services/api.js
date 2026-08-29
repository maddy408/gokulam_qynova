const API_URL = import.meta.env.VITE_API_URL || 'https://devapi.gokulfinance.qynova.in/api';

const getHeaders = () => {
  const token = localStorage.getItem('gokulam_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};

const handleResponse = async (response) => {
  if (response.status === 401) {
    // Session is invalid (e.g. logged in on another device or expired)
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

export const api = {
  // Authentication
  login: async (username, password) => {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await handleResponse(res);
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

  getUsers: async () => {
    const res = await fetch(`${API_URL}/auth/users`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  changePassword: async (oldPassword, newPassword) => {
    const res = await fetch(`${API_URL}/auth/change-password`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ oldPassword, newPassword })
    });
    return handleResponse(res);
  },

  // Settings
  getSettings: async () => {
    const res = await fetch(`${API_URL}/app-settings`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  updateSettings: async (settings) => {
    const res = await fetch(`${API_URL}/app-settings`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(settings)
    });
    return handleResponse(res);
  },

  // Customers
  getCustomers: async (filters = {}) => {
    const params = new URLSearchParams();
    Object.keys(filters).forEach(key => {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        params.append(key, filters[key]);
      }
    });
    const queryString = params.toString();
    const url = queryString ? `${API_URL}/customers?${queryString}` : `${API_URL}/customers`;
    const res = await fetch(url, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  createCustomer: async (customer) => {
    const res = await fetch(`${API_URL}/customers`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(customer)
    });
    return handleResponse(res);
  },

  updateCustomer: async (id, customer) => {
    const res = await fetch(`${API_URL}/customers/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(customer)
    });
    return handleResponse(res);
  },

  deleteCustomer: async (id, cascade) => {
    const res = await fetch(`${API_URL}/customers/${id}?cascade=${cascade}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Loans
  getLoans: async (filters = {}) => {
    const params = new URLSearchParams();
    Object.keys(filters).forEach(key => {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        params.append(key, filters[key]);
      }
    });
    const queryString = params.toString();
    const url = queryString ? `${API_URL}/loans?${queryString}` : `${API_URL}/loans`;
    const res = await fetch(url, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getLoanById: async (id) => {
    const res = await fetch(`${API_URL}/loans/${id}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  createLoan: async (loan) => {
    const res = await fetch(`${API_URL}/loans`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(loan)
    });
    return handleResponse(res);
  },

  updateLoan: async (id, payload) => {
    const res = await fetch(`${API_URL}/loans/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  deleteLoan: async (id) => {
    const res = await fetch(`${API_URL}/loans/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  searchLoans: async (query, customerType) => {
    const params = new URLSearchParams({ q: query });
    if (customerType) {
      params.append('customer_type', customerType);
    }
    const res = await fetch(`${API_URL}/loans/search?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getLoansByNominee: async (nomineeId) => {
    const res = await fetch(`${API_URL}/loans/by-nominee?nominee_id=${nomineeId}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  disburseLoan: async (loanId, payload) => {
    const res = await fetch(`${API_URL}/loans/${loanId}/disburse`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  getLoanDisbursements: async (loanId) => {
    const res = await fetch(`${API_URL}/loans/${loanId}/disbursements`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  updateLoanDisbursement: async (disbursementId, payload) => {
    const res = await fetch(`${API_URL}/loans/disbursements/${disbursementId}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  deleteLoanDisbursement: async (disbursementId) => {
    const res = await fetch(`${API_URL}/loans/disbursements/${disbursementId}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Collections
  collectPayment: async (payment) => {
    const res = await fetch(`${API_URL}/collections`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payment)
    });
    return handleResponse(res);
  },

  collectBulkPayments: async (payload) => {
    const res = await fetch(`${API_URL}/collections/bulk`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  getBulkSummary: async () => {
    const res = await fetch(`${API_URL}/collections/bulk-summary`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Nominees Directory
  getNominees: async (filters = {}) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/nominees?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getNomineeCustomers: async (params = {}) => {
    const query = new URLSearchParams(params);
    const res = await fetch(`${API_URL}/nominees/customers?${query.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Dashboard
  getDashboardStats: async () => {
    const res = await fetch(`${API_URL}/dashboard/stats`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Reports
  getCollectedReport: async (filters) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/collected?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getCustomerCollectedReport: async (filters = {}) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/customer-collected?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getNomineeCollectedReport: async (filters = {}) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/nominee-collected?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getPendingReport: async (filters) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/pending?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getPendingSummaryReport: async (filters = {}) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/pending-summary?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getAuditLogs: async (filters = {}) => {
    const params = new URLSearchParams();
    Object.keys(filters).forEach(key => {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        params.append(key, filters[key]);
      }
    });
    const queryString = params.toString();
    const url = queryString ? `${API_URL}/reports/audit-logs?${queryString}` : `${API_URL}/reports/audit-logs`;
    const res = await fetch(url, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Chit Disbursement Settings & Execution
  getDisbursementRules: async () => {
    const res = await fetch(`${API_URL}/app-settings/disbursement`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  saveDisbursementRule: async (rule) => {
    const res = await fetch(`${API_URL}/app-settings/disbursement`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(rule)
    });
    return handleResponse(res);
  },

  deleteDisbursementRule: async (id) => {
    const res = await fetch(`${API_URL}/app-settings/disbursement/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  disburseLoan: async (loanId, payload) => {
    const res = await fetch(`${API_URL}/loans/${loanId}/disburse`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  getLoanDisbursements: async (loanId) => {
    const res = await fetch(`${API_URL}/loans/${loanId}/disbursements`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  updateLoanDisbursement: async (disbursementId, payload) => {
    const res = await fetch(`${API_URL}/loans/disbursements/${disbursementId}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  deleteLoanDisbursement: async (disbursementId) => {
    const res = await fetch(`${API_URL}/loans/disbursements/${disbursementId}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  updateCollection: async (id, payload) => {
    const res = await fetch(`${API_URL}/collections/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  updateBulkCollection: async (groupCode, payload) => {
    const res = await fetch(`${API_URL}/collections/bulk/${groupCode}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  deleteCollection: async (id) => {
    const res = await fetch(`${API_URL}/collections/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  deleteBulkCollection: async (groupCode) => {
    const res = await fetch(`${API_URL}/collections/bulk/${groupCode}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  }
};
