const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByTenantId(tenantId, { limit = 50, offset = 0 } = {}) {
    const items = (db.securityNotifications || [])
      .filter((n) => n.tenantId === tenantId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const slice = items.slice(offset, offset + limit);
    return clone({ items: slice, total: items.length, hasMore: offset + slice.length < items.length });
  },

  async create(data) {
    const now = new Date().toISOString();
    const record = {
      id: ensureId(data),
      createdAt: data.createdAt || now,
      readAt: data.readAt || null,
      ...data,
    };
    db.securityNotifications = db.securityNotifications || [];
    db.securityNotifications.push(record);
    save();
    return clone(record);
  },

  async markRead(id, tenantId) {
    const match = (db.securityNotifications || []).find((n) => n.id === id && n.tenantId === tenantId);
    if (!match) return null;
    match.readAt = new Date().toISOString();
    save();
    return clone(match);
  },
};
