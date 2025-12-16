const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listAll() {
    return clone(db.alertRules || []);
  },
  async listByTenantId(tenantId) {
    return clone((db.alertRules || []).filter((r) => r.tenantId === tenantId));
  },
  async create(tenantId, data) {
    const now = new Date().toISOString();
    const rule = { id: ensureId(data), tenantId, createdAt: data.createdAt || now, ...data };
    db.alertRules = db.alertRules || [];
    db.alertRules.push(rule);
    save();
    return clone(rule);
  },
  async update(id, updates) {
    const rule = (db.alertRules || []).find((r) => r.id === id);
    if (!rule) return null;
    Object.assign(rule, updates);
    save();
    return clone(rule);
  },
  async delete(id) {
    const before = (db.alertRules || []).length;
    db.alertRules = (db.alertRules || []).filter((r) => r.id !== id);
    save();
    return before !== db.alertRules.length;
  },
};
