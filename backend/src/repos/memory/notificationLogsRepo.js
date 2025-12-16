const {
  db, clone, ensureId, save,
} = require('./base');

function filterByDate(items, { since, until } = {}) {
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
  async listByTenantId(tenantId, {
    channel, result, limit = 200, offset = 0, since, until,
  } = {}) {
    let items = (db.notificationLogs || []).filter((log) => log.tenantId === tenantId);
    if (channel) items = items.filter((log) => log.channel === channel);
    if (result) items = items.filter((log) => log.result === result);
    items = filterByDate(items, { since, until });
    return clone(items.slice(offset, offset + limit));
  },
  async listAll({
    channel, result, tenantId, limit = 500, offset = 0, since, until,
  } = {}) {
    let items = db.notificationLogs || [];
    if (tenantId) items = items.filter((log) => log.tenantId === tenantId);
    if (channel) items = items.filter((log) => log.channel === channel);
    if (result) items = items.filter((log) => log.result === result);
    items = filterByDate(items, { since, until });
    return clone(items.slice(offset, offset + limit));
  },
  async getById(id) {
    const item = (db.notificationLogs || []).find((log) => log.id === id);
    return clone(item || null);
  },
  async create(tenantIdOrPayload, data) {
    const payload = data ? { ...data, tenantId: tenantIdOrPayload } : tenantIdOrPayload;
    const entry = { ...payload, id: ensureId(payload), createdAt: payload.createdAt || new Date().toISOString() };
    db.notificationLogs = db.notificationLogs || [];
    db.notificationLogs.push(entry);
    save();
    return clone(entry);
  },
};
