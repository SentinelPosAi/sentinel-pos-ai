const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async list() {
    return clone(db.tenants || []);
  },
  async getById(id) {
    return clone((db.tenants || []).find((t) => t.id === id) || null);
  },
  async create(data) {
    const tenant = { ...data, id: ensureId(data), createdAt: data.createdAt || new Date().toISOString(), updatedAt: data.updatedAt || new Date().toISOString() };
    db.tenants = db.tenants || [];
    db.tenants.push(tenant);
    save();
    return clone(tenant);
  },
  async update(id, updates) {
    const tenant = (db.tenants || []).find((t) => t.id === id);
    if (!tenant) return null;
    Object.assign(tenant, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(tenant);
  },
};
