import axios, { AxiosInstance, AxiosResponse } from 'axios';

// Create axios instance with base configuration
const api: AxiosInstance = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:3001/api',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('waf_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle common errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Token expired or invalid
      localStorage.removeItem('waf_token');
      localStorage.removeItem('waf_user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Authentication API
export const authApi = {
  login: async (username: string, password: string) => {
    const response: AxiosResponse = await api.post('/auth/login', {
      username,
      password,
    });
    return response.data;
  },

  logout: async (token: string) => {
    const response: AxiosResponse = await api.post('/auth/logout', {}, {
      headers: { Authorization: `Bearer ${token}` }
    });
    return response.data;
  },

  me: async (token: string) => {
    const response: AxiosResponse = await api.get('/auth/me', {
      headers: { Authorization: `Bearer ${token}` }
    });
    return response.data;
  },

  changePassword: async (currentPassword: string, newPassword: string) => {
    const response: AxiosResponse = await api.post('/auth/change-password', {
      currentPassword,
      newPassword,
    });
    return response.data;
  },
};

// Rules API
export const rulesApi = {
  getRules: async (params?: any) => {
    const response: AxiosResponse = await api.get('/admin/rules', { params });
    return response.data;
  },

  getRule: async (id: number) => {
    const response: AxiosResponse = await api.get(`/admin/rules/${id}`);
    return response.data;
  },

  createRule: async (ruleData: any) => {
    const response: AxiosResponse = await api.post('/admin/rules', ruleData);
    return response.data;
  },

  updateRule: async (id: number, ruleData: any) => {
    const response: AxiosResponse = await api.put(`/admin/rules/${id}`, ruleData);
    return response.data;
  },

  deleteRule: async (id: number) => {
    const response: AxiosResponse = await api.delete(`/admin/rules/${id}`);
    return response.data;
  },
};

// IP Lists API
export const ipListsApi = {
  getIpLists: async (params?: any) => {
    const response: AxiosResponse = await api.get('/admin/ips', { params });
    return response.data;
  },

  addIp: async (ipData: any) => {
    const response: AxiosResponse = await api.post('/admin/ips', ipData);
    return response.data;
  },

  removeIp: async (id: number) => {
    const response: AxiosResponse = await api.delete(`/admin/ips/${id}`);
    return response.data;
  },
};

// Logs API
export const logsApi = {
  getLogs: async (params?: any) => {
    const response: AxiosResponse = await api.get('/admin/logs', { params });
    return response.data;
  },

  exportLogs: async (params?: any) => {
    const response: AxiosResponse = await api.get('/admin/logs/export', { 
      params,
      responseType: 'blob'
    });
    return response.data;
  },

  getStats: async (period?: string) => {
    const response: AxiosResponse = await api.get('/admin/stats', {
      params: { period }
    });
    return response.data;
  },
};

// System API
export const systemApi = {
  getStatus: async () => {
    const response: AxiosResponse = await api.get('/admin/system/status');
    return response.data;
  },

  clearRateLimit: async (ip: string) => {
    const response: AxiosResponse = await api.post('/admin/system/clear-rate-limit', { ip });
    return response.data;
  },

  clearCache: async (cache: string) => {
    const response: AxiosResponse = await api.post('/admin/system/clear-cache', { cache });
    return response.data;
  },
};

// Test/Simulator API
export const testApi = {
  simulate: async (simulationData: any) => {
    const response: AxiosResponse = await api.post('/test/simulate', simulationData);
    return response.data;
  },

  testPayload: async (payloadData: any) => {
    const response: AxiosResponse = await api.post('/test/test-payload', payloadData);
    return response.data;
  },

  stressTest: async (stressData: any) => {
    const response: AxiosResponse = await api.post('/test/stress-test', stressData);
    return response.data;
  },

  getScenarios: async () => {
    const response: AxiosResponse = await api.get('/test/scenarios');
    return response.data;
  },
};

// Health check
export const healthApi = {
  check: async () => {
    const response: AxiosResponse = await api.get('/health');
    return response.data;
  },
};

export default api;