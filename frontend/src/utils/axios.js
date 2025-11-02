import axios from 'axios';

const axiosInstance = axios.create({
  baseURL: process.env.NODE_ENV === 'production' 
    ? 'https://api.venues.nextremedy.net' 
    : 'http://localhost:5000',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor
axiosInstance.interceptors.request.use(
  (config) => {
    // Get the token from localStorage
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // ✅ Enhanced network error handling
    if (!error.response) {
      console.error('❌ Network Error Details:', {
        message: error.message,
        code: error.code,
        url: error.config?.url,
        method: error.config?.method,
        possibleCauses: [
          '1. CORS misconfiguration - backend not allowing frontend origin',
          '2. Backend server offline or not reachable',
          '3. DNS resolution failure',
          '4. Request timeout',
          '5. Browser blocking request (HTTPS mixed content)'
        ]
      });
      
      // Provide more specific error message
      const errorMsg = error.code === 'ECONNABORTED' 
        ? 'Request timeout - server took too long to respond'
        : error.code === 'ERR_NETWORK'
        ? 'Network error - check CORS configuration or server status'
        : 'Network Error: Unable to connect to server';
        
      throw new Error(errorMsg);
    }

    // Handle 401 Unauthorized error
    if (error.response.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      // Clear token and redirect to login if unauthorized
      localStorage.removeItem('token');
      window.location.href = '/login';
      return Promise.reject(error);
    }

    // Handle other errors
    return Promise.reject(error);
  }
);

export default axiosInstance;
