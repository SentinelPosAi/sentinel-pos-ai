const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listAll() {
    return clone(db.locations || []);
  },
  async listByTenantId(tenantId) {
    return clone((db.locations || []).filter((l) => l.tenantId === tenantId));
  },
  async getById(id) {
    return clone((db.locations || []).find((l) => l.id === id) || null);
  },
  async create(tenantId, data) {
    const now = new Date().toISOString();
    const location = {
      id: ensureId(data),
      tenantId,
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      ...data,
    };
    db.locations = db.locations || [];
    db.locations.push(location);
    save();
    return clone(location);
  },
  async update(id, updates) {
    const location = (db.locations || []).find((l) => l.id === id);
    if (!location) return null;
    Object.assign(location, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(location);
  },
  async delete(id) {
    const before = (db.locations || []).length;
    db.locations = (db.locations || []).filter((l) => l.id !== id);
    save();
    return before !== db.locations.length;
  },
};
