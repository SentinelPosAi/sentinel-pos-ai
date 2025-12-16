const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');
const { logger } = require('../../utils/logger');

const fallback = [];
let lastError = null;
let lastMode = null;

const ensureModel = () => {
  try {
    const prisma = getPrisma();
    if (!prisma.notificationLog) return null;
    lastMode = 'prisma';
    lastError = null;
    return prisma.notificationLog;
  } catch (err) {
    lastMode = 'store';
    lastError = err.message;
    logger.warn('[notificationLogsRepo] Prisma unavailable, using fallback store', { error: err.message });
    return null;
  }
};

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
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tenantId,
          channel: channel || undefined,
          result: result || undefined,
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
      fallback.filter((log) => log.tenantId === tenantId)
        .filter((log) => (!channel || log.channel === channel))
        .filter((log) => (!result || log.result === result)),
      { since, until },
    ).slice(offset, offset + limit);
  },
  async listAll({
    channel, result, tenantId, limit = 500, offset = 0, since, until,
  } = {}) {
    const model = ensureModel();
    if (model) {
      return model.findMany({
        where: {
          tenantId: tenantId || undefined,
          channel: channel || undefined,
          result: result || undefined,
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
      fallback
        .filter((log) => (!tenantId || log.tenantId === tenantId))
        .filter((log) => (!channel || log.channel === channel))
        .filter((log) => (!result || log.result === result)),
      { since, until },
    ).slice(offset, offset + limit);
  },
  async getById(id) {
    const model = ensureModel();
    if (model) {
      return model.findUnique({ where: { id } });
    }
    return fallback.find((log) => log.id === id) || null;
  },
  async create(tenantIdOrPayload, data) {
    const payload = data ? { ...data, tenantId: tenantIdOrPayload } : tenantIdOrPayload;
    const model = ensureModel();
    if (model) {
      return model.create({ data: payload });
    }
    const entry = {
      ...payload,
      id: payload.id || uuid(),
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    fallback.push(entry);
    return entry;
  },
  getHealth() {
    return { mode: lastMode || (fallback.length ? 'store' : 'memory'), lastError };
  },
};
