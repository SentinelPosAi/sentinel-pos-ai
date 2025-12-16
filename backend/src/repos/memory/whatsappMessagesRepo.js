const { db, save, ensureId, clone } = require('./base');

function ensureArray() {
  db.whatsappMessages = db.whatsappMessages || [];
}

function filterByDateRange(items, { since, until } = {}) {
  const sinceTs = since ? new Date(since).getTime() : null;
  const untilTs = until ? new Date(until).getTime() : null;
  return items.filter((m) => {
    const ts = new Date(m.createdAt || m.timestamp || Date.now()).getTime();
    if (sinceTs && ts < sinceTs) return false;
    if (untilTs && ts > untilTs) return false;
    return true;
  });
}

module.exports = {
  async create(tenantId, data = {}) {
    ensureArray();
    const now = new Date().toISOString();
    const message = {
      id: ensureId(data),
      tenantId: data.tenantId || tenantId || null,
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      ...data,
    };
    db.whatsappMessages.push(message);
    save();
    return clone(message);
  },
  async listByTenantId(tenantId, { direction, since, until } = {}) {
    ensureArray();
    let items = (db.whatsappMessages || []).filter((m) => {
      if (tenantId && m.tenantId !== tenantId) return false;
      if (direction && m.direction !== direction) return false;
      return true;
    });
    items = filterByDateRange(items, { since, until });
    return clone(items);
  },
  async updateStatusByWhatsappId(whatsappMessageId, status) {
    ensureArray();
    const existing = (db.whatsappMessages || []).find((m) => m.whatsappMessageId === whatsappMessageId);
    if (!existing) return null;
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
    save();
    return clone(existing);
  },
};
