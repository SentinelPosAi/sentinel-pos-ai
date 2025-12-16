const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

const fallback = [];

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

const ensureModel = () => {
  try {
    const prisma = getPrisma();
    return prisma.auditLog || null;
  } catch (err) {
    return null;
  }
};

module.exports = {
  async listByTenantId(tenantId, { limit = 100, offset = 0, action, since, until } = {}) {
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tenantId,
          action: action || undefined,
          createdAt: {
            gte: since ? new Date(since) : undefined,
            lte: until ? new Date(until) : undefined,
          },
        },
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
      });
    }
    return filterByDate(
      fallback.filter((l) => l.tenantId === tenantId && (!action || l.action === action)),
      { since, until },
    ).slice(offset, offset + limit);
  },
  async listAll({
    limit = 200, offset = 0, action, tenantId, since, until,
  } = {}) {
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tenantId: tenantId || undefined,
          action: action || undefined,
          createdAt: {
            gte: since ? new Date(since) : undefined,
            lte: until ? new Date(until) : undefined,
          },
        },
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
      });
    }
    return filterByDate(
      fallback.filter((l) => (!tenantId || l.tenantId === tenantId) && (!action || l.action === action)),
      { since, until },
    ).slice(offset, offset + limit);
  },
  async getById(id) {
    const model = ensureModel();
    if (model) {
      return model.findUnique({ where: { id } });
    }
    return fallback.find((l) => l.id === id) || null;
  },
  async create(dataOrTenant, maybeData) {
    const payload = maybeData ? { ...maybeData, tenantId: dataOrTenant } : dataOrTenant;
    const model = ensureModel();
    if (model) {
      return model.create({ data: payload });
    }
    const log = {
      id: uuid(),
      action: payload.action,
      tenantId: payload.tenantId || null,
      userId: payload.userId || null,
      meta: payload.meta || {},
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    fallback.push(log);
    if (fallback.length > 5000) {
      fallback.splice(0, fallback.length - 5000);
    }
    return log;
  },
};
