const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async getUsage(tenantId, date) {
    return clone((db.notificationUsage || []).find((u) => u.tenantId === tenantId && u.date === date) || null);
  },
  async incrementUsage(tenantId, date, { instant = 0, digest = 0 } = {}) {
    db.notificationUsage = db.notificationUsage || [];
    let usage = db.notificationUsage.find((u) => u.tenantId === tenantId && u.date === date);
    if (!usage) {
      usage = { id: ensureId({}), tenantId, date, instantCount: 0, digestCount: 0, updatedAt: new Date().toISOString() };
      db.notificationUsage.push(usage);
    }
    usage.instantCount = (usage.instantCount || 0) + instant;
    usage.digestCount = (usage.digestCount || 0) + digest;
    usage.updatedAt = new Date().toISOString();
    save();
    return clone(usage);
  },
};
