const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

const fallback = [];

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

const ensureModel = () => {
  const prisma = getPrisma();
  return prisma.aiLog || null;
};

module.exports = {
  async listByTenantId(tenantId, { tool, since, until } = {}) {
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tenantId,
          tool: tool || undefined,
          createdAt: {
            gte: since ? new Date(since) : undefined,
            lte: until ? new Date(until) : undefined,
          },
        },
      });
    }
    return filterByDateRange(
      fallback.filter((l) => l.tenantId === tenantId && (!tool || l.tool === tool)),
      { since, until },
    );
  },
  async listAll({ tool, since, until } = {}) {
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tool: tool || undefined,
          createdAt: {
            gte: since ? new Date(since) : undefined,
            lte: until ? new Date(until) : undefined,
          },
        },
      });
    }
    return filterByDateRange(
      fallback.filter((l) => (!tool || l.tool === tool)),
      { since, until },
    );
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const model = ensureModel();
    if (model) {
      return model.create({ data: payload });
    }
    const log = {
      id: uuid(),
      tenantId: payload.tenantId || null,
      tool: payload.tool || null,
      success: payload.success !== undefined ? payload.success : true,
      errorCode: payload.errorCode || null,
      latencyMs: payload.latencyMs || null,
      meta: payload.meta || {},
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    fallback.push(log);
    if (fallback.length > 2000) {
      fallback.splice(0, fallback.length - 2000);
    }
    return log;
  },
};
