const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listAll() {
    return clone(db.posIntegrations || []);
  },
  async getByTenantId(tenantId) {
    return clone((db.posIntegrations || []).find((p) => p.tenantId === tenantId) || null);
  },
  async upsert(tenantId, data) {
    db.posIntegrations = db.posIntegrations || [];
    let integ = db.posIntegrations.find((p) => p.tenantId === tenantId);
    const now = new Date().toISOString();
    if (!integ) {
      integ = { id: ensureId(data), tenantId, createdAt: data.createdAt || now, updatedAt: data.updatedAt || now };
      db.posIntegrations.push(integ);
    }
    Object.assign(integ, data, { tenantId, updatedAt: now });
    save();
    return clone(integ);
  },
  async update(id, updates) {
    const integ = (db.posIntegrations || []).find((p) => p.id === id);
    if (!integ) return null;
    Object.assign(integ, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(integ);
  },
};
