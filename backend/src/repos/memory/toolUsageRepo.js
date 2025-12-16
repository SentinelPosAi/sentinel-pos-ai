const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.toolUsage || []).filter((t) => t.tenantId === tenantId));
  },
  async listAll() {
    return clone(db.toolUsage || []);
  },
  async getByTenantAndTool(tenantId, toolKey) {
    return clone((db.toolUsage || []).find((t) => t.tenantId === tenantId && t.toolKey === toolKey) || null);
  },
  async increment(tenantId, toolKey, incrementBy = 1) {
    db.toolUsage = db.toolUsage || [];
    let record = db.toolUsage.find((t) => t.tenantId === tenantId && t.toolKey === toolKey);
    const now = new Date().toISOString();
    if (!record) {
      record = { id: ensureId({}), tenantId, toolKey, count: 0, lastUsedAt: now };
      db.toolUsage.push(record);
    }
    const inc = Number.isNaN(Number(incrementBy)) ? 1 : Number(incrementBy);
    record.count = (record.count || 0) + (inc || 1);
    record.lastUsedAt = now;
    save();
    return clone(record);
  },
};
