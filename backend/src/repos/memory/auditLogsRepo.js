const {
  db, save, ensureId, clone,
} = require('./base');

function filterByDate(items, { since, until } = {}) {
  const sinceTs = since ? new Date(since).getTime() : null;
  const untilTs = until ? new Date(until).getTime() : null;
  return items.filter((l) => {
    const ts = new Date(l.createdAt || l.timestamp || Date.now()).getTime();
    if (sinceTs && ts < sinceTs) return false;
    if (untilTs && ts > untilTs) return false;
    return true;
  });
}

module.exports = {
  async listByTenantId(tenantId, { limit = 100, offset = 0, action, since, until } = {}) {
    let items = (db.auditLogs || []).filter((l) => l.tenantId === tenantId);
    if (action) items = items.filter((l) => l.action === action);
    items = filterByDate(items, { since, until });
    return clone(items.slice(offset, offset + limit));
  },
  async listAll({
    limit = 200, offset = 0, action, tenantId, since, until,
  } = {}) {
    let logs = db.auditLogs || [];
    if (tenantId) logs = logs.filter((l) => l.tenantId === tenantId);
    if (action) logs = logs.filter((l) => l.action === action);
    logs = filterByDate(logs, { since, until });
    return clone(logs.slice(offset, offset + limit));
  },
  async getById(id) {
    const log = (db.auditLogs || []).find((l) => l.id === id);
    return clone(log || null);
  },
  async create(dataOrTenant, maybeData) {
    const payload = maybeData ? { ...maybeData, tenantId: dataOrTenant } : dataOrTenant;
    const log = {
      id: ensureId(payload),
      action: payload.action,
      tenantId: payload.tenantId || null,
      userId: payload.userId || null,
      meta: payload.meta || {},
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    db.auditLogs = db.auditLogs || [];
    db.auditLogs.push(log);
    if (db.auditLogs.length > 5000) {
      db.auditLogs = db.auditLogs.slice(-5000);
    }
    save();
    return clone(log);
  },
};
