export const API_URL = import.meta.env.VITE_API_URL || '';

const FRIENDLY_ERRORS = {
  AUTH_TOKEN_EXPIRED: 'Session expired. Please log in again.',
  AUTH_TOKEN_INVALID: 'Your session is invalid. Please log in again.',
  AUTH_TOKEN_MISSING: 'Please log in to continue.',
  AUTH_FORBIDDEN: 'You are not allowed to perform this action.',
  RATE_LIMIT_EXCEEDED: 'Too many attempts. Try again in a moment.',
  PLAN_INACTIVE: 'Your subscription is not active. Update billing to continue.',
  PASSWORD_RESET_INVALID: 'This reset link is invalid. Please request a new one.',
  PASSWORD_RESET_EXPIRED: 'This reset link has expired. Please request a new one.',
  PASSWORD_RESET_USED: 'This reset link has already been used.',
  WHATSAPP_NOT_CONFIGURED: 'WhatsApp is not yet configured. Please contact support.',
  WHATSAPP_SEND_FAILED: 'Could not send WhatsApp message.',
  WHATSAPP_NOT_ALLOWED: 'WhatsApp alerts are only available on Ultra Pro, Vision, and Pro Vision plans.',
  WHATSAPP_ALERTS_ONLY: 'WhatsApp is restricted to alert-only mode.',
  WHATSAPP_RECIPIENT_REQUIRED: 'Please add an internal WhatsApp alert number first.',
  TRIAL_PLAN_CAMERA_DISABLED: 'Camera linking is disabled on the trial plan. Upgrade to connect cameras.',
  TRIAL_PLAN_POS_DISABLED: 'POS integration is disabled on the trial plan. Upgrade to connect your POS.',
};

export class ApiError extends Error {
  constructor(message, { code, status, payload } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code || null;
    this.status = status;
    this.payload = payload;
  }
}

let authAccess = { getAuth: null, setAuth: null };

export function registerAuthAccess({ getAuth, setAuth }) {
  authAccess = { getAuth, setAuth };
}

export function getErrorMessage(err, fallback = 'Something went wrong') {
  if (err?.code && FRIENDLY_ERRORS[err.code]) return FRIENDLY_ERRORS[err.code];
  if (err?.payload?.error?.message) return err.payload.error.message;
  if (err?.message) return err.message;
  return fallback;
}

async function refreshTokens() {
  if (!authAccess.getAuth || !authAccess.setAuth) return null;
  const auth = authAccess.getAuth?.();
  if (!auth) return null;
  try {
    const res = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ refreshToken: auth.refreshToken }),
    });
    if (!res.ok) {
      authAccess.setAuth?.(null);
      return null;
    }
    const data = await res.json();
    const updated = { ...(auth || {}), ...data };
    authAccess.setAuth?.(updated);
    return updated;
  } catch (err) {
    authAccess.setAuth?.(null);
    throw err;
  }
}

export async function apiRequest(path, { method = 'GET', token, body, headers = {} } = {}) {
  const attempt = async (tokenOverride) => {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let payload = null;
      try {
        payload = await res.json();
      } catch (err) {
        /* ignore */
      }
      const code = payload?.error?.code || payload?.code || null;
      const message = payload?.error?.message || payload?.message || res.statusText;
      throw new ApiError(message || 'Request failed', { code, status: res.status, payload });
    }
    try {
      return await res.json();
    } catch (err) {
      return null;
    }
  };

  try {
    return await attempt();
  } catch (err) {
    if (err instanceof ApiError && err.code === 'AUTH_TOKEN_EXPIRED') {
      const refreshed = await refreshTokens();
      if (refreshed?.token) {
        return attempt(refreshed.token);
      }
    }
    throw err;
  }
}

export function formatCurrency(value = 0) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}
