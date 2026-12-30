import axios from 'axios';
import API_BASE from '../config/api';

const TOKEN_KEY = 'token';
const CSRF_KEY = 'csrfToken';
const EXPIRY_KEY = 'tokenExpiry';
const USER_KEY = 'user';

export function sanitizeClientUser(user) {
  if (!user || typeof user !== 'object') return null;
  const { password, password_hash, current_password, ...safe } = user;
  void password;
  void password_hash;
  void current_password;
  return safe;
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CSRF_KEY);
    localStorage.removeItem(EXPIRY_KEY);
    localStorage.removeItem(USER_KEY);
    // Remove legacy insecure remembered password storage if present
    localStorage.removeItem('rememberedPassword');
  } catch {
    // Ignore storage errors
  }
}

export function getCurrentUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    clearAuthSession();
    return null;
  }
}

export function setCurrentUser(user) {
  const safe = sanitizeClientUser(user);
  if (!safe) return;
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage errors
  }
}

export function setAuthSession({ token, csrfToken, expiresIn, user }) {
  const ttlMs = (Number(expiresIn) > 0 ? Number(expiresIn) : 28800) * 1000;
  const expiryTime = Date.now() + ttlMs;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (csrfToken) localStorage.setItem(CSRF_KEY, csrfToken);
    localStorage.setItem(EXPIRY_KEY, String(expiryTime));
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(sanitizeClientUser(user)));
    }
    localStorage.removeItem('rememberedPassword');
  } catch {
    // Ignore storage errors
  }
}

export function isSessionValid() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const expiry = Number(localStorage.getItem(EXPIRY_KEY));
    const user = getCurrentUser();
    if (!token || !expiry || !user || Date.now() >= expiry) {
      if (token || expiry || user) {
        clearAuthSession();
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function logoutFromServer() {
  try {
    await axios.post(`${API_BASE}/auth.php?action=logout`, { action: 'logout' });
  } catch {
    // Clear local session regardless of network outcome
  } finally {
    clearAuthSession();
  }
}

let interceptorsConfigured = false;

export function configureAxiosAuth() {
  if (interceptorsConfigured) return;
  interceptorsConfigured = true;

  axios.defaults.withCredentials = true;

  axios.interceptors.request.use((config) => {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const csrf = localStorage.getItem(CSRF_KEY);
      config.headers = config.headers || {};
      if (token && !config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      const method = (config.method || 'get').toUpperCase();
      if (csrf && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        config.headers['X-CSRF-Token'] = csrf;
      }
    } catch {
      // Ignore header setup errors
    }
    return config;
  });

  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error?.response?.status;
      const reqUrl = String(error?.config?.url || '');
      const isAuthEndpoint = reqUrl.includes('auth.php');
      if (status === 401 && !isAuthEndpoint) {
        clearAuthSession();
        if (window.location.pathname !== '/login') {
          window.location.replace('/login');
        }
      }
      return Promise.reject(error);
    }
  );
}
