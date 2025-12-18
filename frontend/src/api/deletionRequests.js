import { apiRequest, getErrorMessage } from '../api.js';

export async function listDeletionRequests({ status, token }) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest(`/api/tenant/deletion-requests${qs}`, { token });
}

export async function createDeletionRequest({ targetType, targetId, reason, token }) {
  try {
    return await apiRequest('/api/tenant/deletion-requests', {
      method: 'POST',
      token,
      body: { targetType, targetId, reason },
    });
  } catch (err) {
    throw err instanceof Error ? err : new Error(getErrorMessage(err, 'Failed to create deletion request'));
  }
}

export async function cancelDeletionRequest({ id, decisionNote, token }) {
  return apiRequest(`/api/tenant/deletion-requests/${id}/cancel`, {
    method: 'POST',
    token,
    body: decisionNote ? { decisionNote } : undefined,
  });
}

export async function approveDeletionRequest({ id, decisionNote, token }) {
  return apiRequest(`/api/tenant/deletion-requests/${id}/approve`, {
    method: 'POST',
    token,
    body: decisionNote ? { decisionNote } : undefined,
  });
}

export async function rejectDeletionRequest({ id, decisionNote, token }) {
  return apiRequest(`/api/tenant/deletion-requests/${id}/reject`, {
    method: 'POST',
    token,
    body: decisionNote ? { decisionNote } : undefined,
  });
}
