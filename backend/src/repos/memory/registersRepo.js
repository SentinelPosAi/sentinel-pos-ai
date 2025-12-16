const { db, save, ensureId, clone } = require('./base');
const { v4: uuid } = require('uuid');

module.exports = {
  async listAll() {
    return clone(db.registers || []);
  },
  async listByTenantId(tenantId) {
    return clone((db.registers || []).filter((r) => (r.tenantId || null) === tenantId || db.locations.find((l) => l.id === r.locationId)?.tenantId === tenantId));
  },
  async listByLocationId(locationId) {
    return clone((db.registers || []).filter((r) => r.locationId === locationId));
  },
  async getById(id) {
    return clone((db.registers || []).find((r) => r.id === id) || null);
  },
  async getByApiKey(apiKey) {
    return clone((db.registers || []).find((r) => r.apiKey === apiKey) || null);
  },
  async create(tenantId, locationId, data) {
    const now = new Date().toISOString();
    const register = {
      id: ensureId(data),
      locationId,
      tenantId: tenantId || data.tenantId || null,
      apiKey: data.apiKey || uuid(),
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      ...data,
    };
    db.registers = db.registers || [];
    db.registers.push(register);
    save();
    return clone(register);
  },
  async update(id, updates) {
    const register = (db.registers || []).find((r) => r.id === id);
    if (!register) return null;
    Object.assign(register, updates, { updatedAt: new Date().toISOString() });
    save();
    return clone(register);
  },
  async delete(id) {
    const before = (db.registers || []).length;
    db.registers = (db.registers || []).filter((r) => r.id !== id);
    save();
    return before !== db.registers.length;
  },
  async deleteByLocationId(locationId) {
    const before = (db.registers || []).length;
    db.registers = (db.registers || []).filter((r) => r.locationId !== locationId);
    save();
    return before - (db.registers || []).length;
  },
  async resetApiKey(id) {
    const register = (db.registers || []).find((r) => r.id === id);
    if (!register) return null;
    register.apiKey = uuid();
    register.updatedAt = new Date().toISOString();
    save();
    return clone(register);
  },
};
