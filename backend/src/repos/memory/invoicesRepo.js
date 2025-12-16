const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.invoices || []).filter((i) => i.tenantId === tenantId));
  },
  async listAll() {
    return clone(db.invoices || []);
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const invoice = { ...payload, id: ensureId(payload), createdAt: payload.createdAt || new Date().toISOString() };
    db.invoices = db.invoices || [];
    db.invoices.push(invoice);
    save();
    return clone(invoice);
  },
};
