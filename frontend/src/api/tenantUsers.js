import { apiRequest } from '../api.js';

export async function listTenantUsers(token) {
  return apiRequest('/api/tenant/users', { token });
}

export async function createTenantUser({ name, email, role, tempPassword, token }) {
  return apiRequest('/api/tenant/users', {
    method: 'POST',
    token,
    body: { name, email, role, tempPassword },
  });
}

export async function disableTenantUser({ userId, token }) {
  return apiRequest(`/api/tenant/users/${userId}/disable`, {
    method: 'POST',
    token,
  });
}

export async function resetTenantUserPassword({ userId, tempPassword, token }) {
  return apiRequest(`/api/tenant/users/${userId}/reset-password`, {
    method: 'POST',
    token,
    body: { tempPassword },
  });
}
