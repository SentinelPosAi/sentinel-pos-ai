const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.registerPosMappings || []).filter((m) => m.tenantId === tenantId));
  },
  async listByRegisterId(tenantId, registerId) {
    return clone((db.registerPosMappings || []).filter((m) => m.tenantId === tenantId && m.registerId === registerId));
  },
  async getById(id) {
    return clone((db.registerPosMappings || []).find((m) => m.id === id) || null);
  },
  async upsert(tenantId, data = {}) {
    db.registerPosMappings = db.registerPosMappings || [];
    const now = new Date().toISOString();
    let mapping = null;
    if (data.id) {
      mapping = db.registerPosMappings.find((m) => m.id === data.id);
    } else if (data.registerId) {
      mapping = db.registerPosMappings.find((m) => m.tenantId === tenantId && m.registerId === data.registerId && (!data.provider || m.provider === data.provider));
    }
    if (!mapping) {
      mapping = { id: ensureId(data), tenantId, createdAt: now, updatedAt: now, ...data };
      db.registerPosMappings.push(mapping);
    } else {
      Object.assign(mapping, data, { tenantId, updatedAt: now });
    }
    save();
    return clone(mapping);
  },
  async deleteById(id) {
    const before = (db.registerPosMappings || []).length;
    db.registerPosMappings = (db.registerPosMappings || []).filter((m) => m.id !== id);
    if ((db.registerPosMappings || []).length !== before) save();
  },
};
