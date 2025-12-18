const { db, save, ensureId, clone } = require('./base');

function ensureDefaults(request = {}) {
  const now = new Date().toISOString();
  return {
    id: ensureId(request),
    tenantId: request.tenantId,
    requesterUserId: request.requesterUserId,
    targetType: request.targetType,
    targetId: request.targetId,
    reason: request.reason || null,
    status: request.status || 'PENDING',
    requestedAt: request.requestedAt || now,
    decidedByUserId: request.decidedByUserId || null,
    decidedAt: request.decidedAt || null,
    decisionNote: request.decisionNote || null,
  };
}

module.exports = {
  async create(data) {
    const record = ensureDefaults(data);
    db.deletionRequests = db.deletionRequests || [];
    db.deletionRequests.push(record);
    save();
    return clone(record);
  },

  async listForTenant(tenantId, { status } = {}) {
    db.deletionRequests = db.deletionRequests || [];
    const items = db.deletionRequests.filter((r) => r.tenantId === tenantId && (!status || r.status === status));
    return clone(items.sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)));
  },

  async getByIdForTenant(id, tenantId) {
    db.deletionRequests = db.deletionRequests || [];
    const match = db.deletionRequests.find((r) => r.id === id && r.tenantId === tenantId);
    return clone(match);
  },

  async update(id, updates = {}) {
    db.deletionRequests = db.deletionRequests || [];
    const idx = db.deletionRequests.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    db.deletionRequests[idx] = { ...db.deletionRequests[idx], ...updates };
    save();
    return clone(db.deletionRequests[idx]);
  },
};
