const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.cashiers || []).filter((c) => c.tenantId === tenantId));
  },
  async getById(id) {
    return clone((db.cashiers || []).find((c) => c.id === id) || null);
  },
  async create(tenantId, data) {
    const now = new Date().toISOString();
    const cashier = { id: ensureId(data), tenantId, createdAt: data.createdAt || now, ...data };
    db.cashiers = db.cashiers || [];
    db.cashiers.push(cashier);
    save();
    return clone(cashier);
  },
  async update(id, updates = {}) {
    const cashier = (db.cashiers || []).find((c) => c.id === id);
    if (!cashier) return null;
    Object.assign(cashier, updates);
    save();
    return clone(cashier);
  },
};
