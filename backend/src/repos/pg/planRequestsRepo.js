// Fallback implementation stored in JSON store until Prisma model exists
const { db, save } = require('../../data/store');
const { v4: uuid } = require('uuid');

function ensureStore() {
  if (!db.planRequests) db.planRequests = [];
}

module.exports = {
  async listAll({ status } = {}) {
    ensureStore();
    return (db.planRequests || []).filter((r) => (!status || r.status === status));
  },
  async listByTenantId(tenantId) {
    ensureStore();
    return (db.planRequests || []).filter((r) => r.tenantId === tenantId);
  },
  async create(data) {
    ensureStore();
    const record = {
      id: data.id || uuid(),
      status: data.status || 'PENDING',
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString(),
      ...data,
    };
    db.planRequests.push(record);
    save();
    return record;
  },
  async updateStatus(id, status, updates = {}) {
    ensureStore();
    const req = (db.planRequests || []).find((r) => r.id === id);
    if (!req) return null;
    req.status = status;
    Object.assign(req, updates);
    req.updatedAt = new Date().toISOString();
    save();
    return req;
  },
  async getById(id) {
    ensureStore();
    return (db.planRequests || []).find((r) => r.id === id) || null;
  },
};
