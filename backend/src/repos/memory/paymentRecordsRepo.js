const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.paymentRecords || []).filter((p) => p.tenantId === tenantId));
  },
  async listAll() {
    return clone(db.paymentRecords || []);
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const record = { ...payload, id: ensureId(payload), createdAt: payload.createdAt || new Date().toISOString() };
    db.paymentRecords = db.paymentRecords || [];
    db.paymentRecords.push(record);
    save();
    return clone(record);
  },
};
