const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async getById(id) {
    return clone((db.posEvents || []).find((e) => e.id === id) || null);
  },
  async listByTenantId(tenantId, { type, locationId, registerId, from, to } = {}) {
    return clone((db.posEvents || []).filter((e) => {
      if (e.tenantId !== tenantId) return false;
      if (type && e.eventType !== type) return false;
      if (locationId && e.locationId !== locationId) return false;
      if (registerId && e.registerId !== registerId) return false;
      if (from && new Date(e.timestamp) < new Date(from)) return false;
      if (to && new Date(e.timestamp) > new Date(to)) return false;
      return true;
    }));
  },
  async create(tenantId, data) {
    const event = {
      id: ensureId(data),
      tenantId,
      timestamp: data.timestamp || new Date().toISOString(),
      ...data,
    };
    db.posEvents = db.posEvents || [];
    db.posEvents.push(event);
    save();
    return clone(event);
  },
  async listAll() {
    return clone(db.posEvents || []);
  },
  async countAll() {
    return (db.posEvents || []).length;
  },
  async deleteByLocationId(locationId) {
    const before = (db.posEvents || []).length;
    db.posEvents = (db.posEvents || []).filter((e) => e.locationId !== locationId);
    save();
    return before - (db.posEvents || []).length;
  },
  async deleteByRegisterIds(registerIds = []) {
    if (!registerIds?.length) return 0;
    const idSet = new Set(registerIds);
    const before = (db.posEvents || []).length;
    db.posEvents = (db.posEvents || []).filter((e) => !idSet.has(e.registerId));
    save();
    return before - (db.posEvents || []).length;
  },
  async deleteByRegisterId(registerId) {
    return this.deleteByRegisterIds([registerId]);
  },
};
