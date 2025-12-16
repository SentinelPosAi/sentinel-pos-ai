const { db, save, ensureId, clone } = require('./base');

function ensureStore() {
  db.planRequests = db.planRequests || [];
}

module.exports = {
  async listAll({ status } = {}) {
    ensureStore();
    return clone(
      db.planRequests.filter((r) => (!status || r.status === status)),
    );
  },
  async listByTenantId(tenantId) {
    ensureStore();
    return clone(db.planRequests.filter((r) => r.tenantId === tenantId));
  },
  async create(data) {
    ensureStore();
    const record = {
      id: ensureId(data),
      status: data.status || 'PENDING',
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString(),
      ...data,
    };
    db.planRequests.push(record);
    save();
    return clone(record);
  },
  async updateStatus(id, status, updates = {}) {
    ensureStore();
    const req = db.planRequests.find((r) => r.id === id);
    if (!req) return null;
    req.status = status;
    Object.assign(req, updates);
    req.updatedAt = new Date().toISOString();
    save();
    return clone(req);
  },
  async getById(id) {
    ensureStore();
    return clone(db.planRequests.find((r) => r.id === id) || null);
  },
};
