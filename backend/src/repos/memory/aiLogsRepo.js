const {
  db, save, ensureId, clone,
} = require('./base');

function filterByDateRange(items, { since, until } = {}) {
  const sinceTs = since ? new Date(since).getTime() : null;
  const untilTs = until ? new Date(until).getTime() : null;
  return items.filter((log) => {
    const ts = new Date(log.createdAt || log.timestamp || Date.now()).getTime();
    if (sinceTs && ts < sinceTs) return false;
    if (untilTs && ts > untilTs) return false;
    return true;
  });
}

module.exports = {
  async listByTenantId(tenantId, { tool, since, until } = {}) {
    let items = (db.aiLogs || []).filter((log) => {
      if (tenantId && log.tenantId !== tenantId) return false;
      if (tool && log.tool !== tool) return false;
      return true;
    });
    items = filterByDateRange(items, { since, until });
    return clone(items);
  },
  async listAll({ tool, since, until } = {}) {
    let items = (db.aiLogs || []).filter((log) => {
      if (tool && log.tool !== tool) return false;
      return true;
    });
    items = filterByDateRange(items, { since, until });
    return clone(items);
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const log = {
      id: ensureId(payload),
      tenantId: payload.tenantId || null,
      tool: payload.tool || null,
      success: payload.success !== undefined ? payload.success : true,
      errorCode: payload.errorCode || null,
      latencyMs: payload.latencyMs || null,
      meta: payload.meta || {},
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    db.aiLogs = db.aiLogs || [];
    db.aiLogs.push(log);
    if (db.aiLogs.length > 2000) {
      db.aiLogs = db.aiLogs.slice(-2000);
    }
    save();
    return clone(log);
  },
};
