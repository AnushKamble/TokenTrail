const rawApiBase = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3001/v1').replace(/\/+$/, '');
export const API_BASE = rawApiBase.endsWith('/v1') ? rawApiBase : `${rawApiBase}/v1`;

const TOKEN_STORAGE_KEY = 'tokentrail_operator_token';

export function getOperatorToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setOperatorToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest(path, options = {}) {
  const token = getOperatorToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out after 15s (API or database may be waking up).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errObj = data?.error || {};
    const err = new Error(errObj.message || `HTTP ${res.status}`);
    err.code = errObj.code || 'HTTP_ERROR';
    err.status = res.status;
    err.requestId = errObj.requestId;
    throw err;
  }
  return data;
}

export function formatMinorUnits(amountMinor, currency) {
  const value = (Number(amountMinor) / 100).toFixed(2);
  return `${currency} ${value} (${amountMinor} minor)`;
}
