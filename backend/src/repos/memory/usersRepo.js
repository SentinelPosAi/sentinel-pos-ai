const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async getByEmail(email) {
    return this.findByEmail(email);
  },
  async findByEmail(email) {
    return clone((db.users || []).find((u) => (u.email || '').toLowerCase() === String(email).toLowerCase()) || null);
  },
  async getById(id) {
    return clone((db.users || []).find((u) => u.id === id) || null);
  },
  async listByTenant(tenantId) {
    return clone((db.users || []).filter((u) => (u.tenantId || null) === tenantId));
  },
  async create(data) {
    const user = { ...data, id: ensureId(data), createdAt: data.createdAt || new Date().toISOString(), updatedAt: data.updatedAt || new Date().toISOString() };
    db.users = db.users || [];
    db.users.push(user);
    save();
    return clone(user);
  },
  async update(id, updates) {
    const user = (db.users || []).find((u) => u.id === id);
    if (!user) return null;
    Object.assign(user, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(user);
  },
};
