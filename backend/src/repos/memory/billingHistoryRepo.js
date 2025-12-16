const {
  db, save, ensureId, clone,
} = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.billingHistory || []).filter((h) => h.tenantId === tenantId));
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const entry = { ...payload, id: ensureId(payload), createdAt: payload.createdAt || new Date().toISOString() };
    db.billingHistory = db.billingHistory || [];
    db.billingHistory.push(entry);
    save();
    return clone(entry);
  },
};
