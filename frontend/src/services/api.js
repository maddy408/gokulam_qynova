const API_URL = window.location.hostname.includes('qynova.in') 
  ? 'https://qynova.in/api-gokulam-fincance/api' 
  : 'http://localhost:5000/api';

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

  // Settings
  getSettings: async () => {
    const res = await fetch(`${API_URL}/settings`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  updateSettings: async (settings) => {
    const res = await fetch(`${API_URL}/settings`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(settings)
    });
    return handleResponse(res);
  },

  // Customers
  getCustomers: async (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.page) params.append('page', filters.page);
    if (filters.limit) params.append('limit', filters.limit);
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

  // Loans
  createLoan: async (loan) => {
    const res = await fetch(`${API_URL}/loans`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(loan)
    });
    return handleResponse(res);
  },

  searchLoans: async (query) => {
    const res = await fetch(`${API_URL}/loans/search?q=${encodeURIComponent(query)}`, {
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

  getPendingReport: async (filters) => {
    const params = new URLSearchParams(filters);
    const res = await fetch(`${API_URL}/reports/pending?${params.toString()}`, {
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getAuditLogs: async (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.page) params.append('page', filters.page);
    if (filters.limit) params.append('limit', filters.limit);
    const queryString = params.toString();
    const url = queryString ? `${API_URL}/reports/audit-logs?${queryString}` : `${API_URL}/reports/audit-logs`;
    const res = await fetch(url, {
      headers: getHeaders()
    });
    return handleResponse(res);
  }
};
