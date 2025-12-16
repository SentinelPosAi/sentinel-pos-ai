const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async getByTenantId(tenantId) {
    return clone((db.notificationPreferences || []).find((p) => p.tenantId === tenantId) || null);
  },
  async upsert(tenantId, data) {
    db.notificationPreferences = db.notificationPreferences || [];
    let pref = db.notificationPreferences.find((p) => p.tenantId === tenantId);
    if (!pref) {
      pref = { id: ensureId(data), tenantId, createdAt: data.createdAt || new Date().toISOString() };
      db.notificationPreferences.push(pref);
    }
    Object.assign(pref, data);
    save();
    return clone(pref);
  },
};
