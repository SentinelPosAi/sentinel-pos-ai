const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listAll() {
    return clone(db.suspiciousEvents || []);
  },
  async listByTenantId(tenantId, {
    status, type, registerId, cameraId, from, to,
  } = {}) {
    return clone((db.suspiciousEvents || []).filter((e) => {
      if (e.tenantId !== tenantId) return false;
      if (status && e.status !== status) return false;
      if (type && e.type !== type) return false;
      if (registerId && e.registerId !== registerId) return false;
      if (cameraId && e.cameraId !== cameraId) return false;
      if (from && new Date(e.timestamp) < new Date(from)) return false;
      if (to && new Date(e.timestamp) > new Date(to)) return false;
      return true;
    }));
  },
  async getById(id) {
    return clone((db.suspiciousEvents || []).find((e) => e.id === id) || null);
  },
  async getByIdForTenant(id, tenantId) {
    const event = (db.suspiciousEvents || []).find((e) => e.id === id && (!tenantId || e.tenantId === tenantId));
    return clone(event || null);
  },
  async create(tenantId, data) {
    const event = {
      id: ensureId(data),
      tenantId,
      timestamp: data.timestamp || new Date().toISOString(),
      status: data.status || 'new',
      ...data,
    };
    db.suspiciousEvents = db.suspiciousEvents || [];
    db.suspiciousEvents.push(event);
    save();
    return clone(event);
  },
  async update(id, updates) {
    const event = (db.suspiciousEvents || []).find((e) => e.id === id);
    if (!event) return null;
    Object.assign(event, updates);
    save();
    return clone(event);
  },
  async deleteByLocationId(locationId) {
    const before = (db.suspiciousEvents || []).length;
    db.suspiciousEvents = (db.suspiciousEvents || []).filter((e) => e.locationId !== locationId);
    save();
    return before - (db.suspiciousEvents || []).length;
  },
  async deleteByRegisterIds(registerIds = []) {
    if (!registerIds?.length) return 0;
    const idSet = new Set(registerIds);
    const before = (db.suspiciousEvents || []).length;
    db.suspiciousEvents = (db.suspiciousEvents || []).filter((e) => !idSet.has(e.registerId));
    save();
    return before - (db.suspiciousEvents || []).length;
  },
  async deleteByRegisterId(registerId) {
    return this.deleteByRegisterIds([registerId]);
  },
};
