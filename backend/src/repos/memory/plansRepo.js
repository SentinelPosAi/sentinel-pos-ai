const {
  db, clone, save, ensureId,
} = require('./base');

module.exports = {
  async list() {
    return clone(db.plans || []);
  },
  async listAll() {
    return this.list();
  },
  async getById(id) {
    return clone((db.plans || []).find((p) => p.id === id) || null);
  },
  async create(data) {
    const now = new Date().toISOString();
    const plan = {
      ...data,
      id: ensureId(data),
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
    };
    db.plans = db.plans || [];
    db.plans.push(plan);
    save();
    return clone(plan);
  },
  async update(id, updates) {
    const plan = (db.plans || []).find((p) => p.id === id);
    if (!plan) return null;
    Object.assign(plan, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(plan);
  },
  async delete(id) {
    const before = (db.plans || []).length;
    db.plans = (db.plans || []).filter((p) => p.id !== id);
    save();
    return before !== (db.plans || []).length;
  },
};
