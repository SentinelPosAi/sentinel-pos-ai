const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId) {
    return clone((db.digestLogs || []).filter((d) => d.tenantId === tenantId));
  },
  async create(data) {
    const log = { ...data, id: ensureId(data), sentAt: data.sentAt || new Date().toISOString() };
    db.digestLogs = db.digestLogs || [];
    db.digestLogs.push(log);
    save();
    return clone(log);
  },
};
