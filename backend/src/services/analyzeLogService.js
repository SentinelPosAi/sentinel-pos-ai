const { db, save } = require('../data/store');
const { getPrisma } = require('../repos/pg/prisma');
const { logger } = require('../utils/logger');

let lastAnalyzeLogError = null;
let lastUsageLogError = null;
let lastAnalyzeMode = null;
let lastUsageMode = null;

function getPrismaClient() {
  try {
    const prisma = getPrisma();
    return prisma;
  } catch (err) {
    lastAnalyzeLogError = err.message;
    lastUsageLogError = err.message;
    logger.warn('[analyzeLogService] Prisma unavailable, using fallback store', { error: err.message });
    return null;
  }
}

async function startAnalyzeRunLog(data) {
  const prisma = getPrismaClient();
  if (!prisma) {
    db.analyzeRuns = db.analyzeRuns || [];
    const record = { id: data.id || `mem-run-${Date.now()}`, status: 'PENDING', createdAt: new Date(), ...data };
    db.analyzeRuns.push(record);
    save();
    lastAnalyzeMode = 'store';
    return record;
  }
  try {
    const rec = await prisma.analyzeRunLog.create({ data: { status: 'PENDING', createdAt: new Date(), ...data } });
    lastAnalyzeMode = 'prisma';
    lastAnalyzeLogError = null;
    return rec;
  } catch (err) {
    lastAnalyzeLogError = err.message;
    logger.warn('[analyzeLogService] Prisma write failed, falling back to store', { error: err.message });
    db.analyzeRuns = db.analyzeRuns || [];
    const record = { id: data.id || `mem-run-${Date.now()}`, status: 'PENDING', createdAt: new Date(), ...data };
    db.analyzeRuns.push(record);
    save();
    lastAnalyzeMode = 'store';
    return record;
  }
}

async function updateAnalyzeRunLog(id, data) {
  const prisma = getPrismaClient();
  if (!id) return null;
  if (!prisma) {
    db.analyzeRuns = db.analyzeRuns || [];
    const run = db.analyzeRuns.find((r) => r.id === id);
    if (run) Object.assign(run, data);
    save();
    lastAnalyzeMode = 'store';
    return run || null;
  }
  try {
    const rec = await prisma.analyzeRunLog.update({ where: { id }, data });
    lastAnalyzeMode = 'prisma';
    lastAnalyzeLogError = null;
    return rec;
  } catch (err) {
    lastAnalyzeLogError = err.message;
    logger.warn('[analyzeLogService] Prisma update failed, falling back to store', { error: err.message });
    const run = (db.analyzeRuns || []).find((r) => r.id === id);
    if (run) Object.assign(run, data);
    save();
    lastAnalyzeMode = 'store';
    return run || null;
  }
}

async function countDailyTwelveLabsAnalyzeRuns(tenantId, day = new Date()) {
  const prisma = getPrismaClient();
  if (!prisma || !tenantId) return 0;
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(day);
  end.setHours(23, 59, 59, 999);
  try {
    return prisma.analyzeRunLog.count({
      where: {
        tenantId,
        usedTwelveLabs: true,
        startedAt: { gte: start, lte: end },
      },
    });
  } catch (_err) {
    return 0;
  }
}

async function countMonthlyAnalyzeRuns(tenantId, referenceDate = new Date()) {
  const prisma = getPrismaClient();
  if (!prisma || !tenantId) return 0;
  const start = new Date(referenceDate);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  end.setMilliseconds(end.getMilliseconds() - 1);
  try {
    return prisma.analyzeRunLog.count({
      where: {
        tenantId,
        startedAt: { gte: start, lte: end },
      },
    });
  } catch (_err) {
    return 0;
  }
}

async function sumMonthlyTwelveLabsDurationMs(tenantId, referenceDate = new Date()) {
  const prisma = getPrismaClient();
  if (!prisma || !tenantId) return 0;
  const start = new Date(referenceDate);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  end.setMilliseconds(end.getMilliseconds() - 1);
  try {
    const result = await prisma.twelveLabsUsageLog.aggregate({
      where: {
        tenantId,
        startedAt: { gte: start, lte: end },
      },
      _sum: { durationMs: true },
    });
    return result._sum?.durationMs || 0;
  } catch (_err) {
    return 0;
  }
}

async function createUsageLog(data) {
  const prisma = getPrismaClient();
  if (!prisma) {
    db.twelveLabsUsageLogs = db.twelveLabsUsageLogs || [];
    const record = { id: data.id || `mem-usage-${Date.now()}`, status: data.status || 'PENDING', createdAt: new Date(), ...data };
    db.twelveLabsUsageLogs.push(record);
    save();
    lastUsageMode = 'store';
    return record;
  }
  try {
    const rec = await prisma.twelveLabsUsageLog.create({ data: { status: data.status || 'PENDING', createdAt: new Date(), ...data } });
    lastUsageMode = 'prisma';
    lastUsageLogError = null;
    return rec;
  } catch (err) {
    lastUsageLogError = err.message;
    logger.warn('[analyzeLogService] Prisma TwelveLabs usage write failed, falling back to store', { error: err.message });
    db.twelveLabsUsageLogs = db.twelveLabsUsageLogs || [];
    const record = { id: data.id || `mem-usage-${Date.now()}`, status: data.status || 'PENDING', createdAt: new Date(), ...data };
    db.twelveLabsUsageLogs.push(record);
    save();
    lastUsageMode = 'store';
    return record;
  }
}

async function completeUsageLog(id, data) {
  const prisma = getPrismaClient();
  if (!id) return null;
  if (!prisma) {
    db.twelveLabsUsageLogs = db.twelveLabsUsageLogs || [];
    const entry = db.twelveLabsUsageLogs.find((l) => l.id === id);
    if (entry) Object.assign(entry, data);
    save();
    lastUsageMode = 'store';
    return entry || null;
  }
  try {
    const rec = await prisma.twelveLabsUsageLog.update({ where: { id }, data });
    lastUsageMode = 'prisma';
    lastUsageLogError = null;
    return rec;
  } catch (err) {
    lastUsageLogError = err.message;
    logger.warn('[analyzeLogService] Prisma TwelveLabs usage update failed, falling back to store', { error: err.message });
    const entry = (db.twelveLabsUsageLogs || []).find((l) => l.id === id);
    if (entry) Object.assign(entry, data);
    save();
    lastUsageMode = 'store';
    return entry || null;
  }
}

async function listAnalyzeRunLogs(filters = {}, pagination = {}) {
  const prisma = getPrismaClient();
  const fallbackList = () => {
    const { tenantId, mode, dateFrom, dateTo } = filters;
    const page = parseInt(pagination.page || '1', 10);
    const limit = Math.min(parseInt(pagination.limit || '50', 10), 200);
    const filtered = (db.analyzeRuns || [])
      .filter((r) => {
        if (tenantId && r.tenantId !== tenantId) return false;
        if (mode && r.mode !== mode) return false;
        const ts = new Date(r.startedAt || r.createdAt || 0);
        if (dateFrom && ts < new Date(dateFrom)) return false;
        if (dateTo && ts > new Date(dateTo)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.startedAt || b.createdAt || 0) - new Date(a.startedAt || a.createdAt || 0));
    const items = filtered.slice(0, limit);
    return {
      items,
      hasMore: filtered.length > items.length,
      page,
      limit,
      nextPage: filtered.length > items.length ? page + 1 : null,
    };
  };
  if (!prisma) {
    lastAnalyzeMode = 'store';
    return fallbackList();
  }
  const { tenantId, mode, dateFrom, dateTo } = filters;
  const page = parseInt(pagination.page || '1', 10);
  const limit = Math.min(parseInt(pagination.limit || '50', 10), 200);
  const where = {};
  if (tenantId) where.tenantId = tenantId;
  if (mode) where.mode = mode;
  if (dateFrom || dateTo) {
    where.startedAt = {};
    if (dateFrom) where.startedAt.gte = new Date(dateFrom);
    if (dateTo) where.startedAt.lte = new Date(dateTo);
  }
  const skip = (page - 1) * limit;
  const take = limit + 1;
  try {
    const rows = await prisma.analyzeRunLog.findMany({
      where,
      orderBy: { startedAt: 'desc' },
      skip,
      take,
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    lastAnalyzeMode = 'prisma';
    lastAnalyzeLogError = null;
    return { items, hasMore, nextPage: hasMore ? page + 1 : null, page, limit };
  } catch (err) {
    lastAnalyzeLogError = err.message;
    logger.warn('[analyzeLogService] Prisma list run logs failed, falling back to store', { error: err.message });
    lastAnalyzeMode = 'store';
    return fallbackList();
  }
}

async function listTwelveLabsUsageLogs(filters = {}, pagination = {}) {
  const prisma = getPrismaClient();
  const fallbackList = () => {
    const { tenantId, mode, dateFrom, dateTo } = filters;
    const page = parseInt(pagination.page || '1', 10);
    const limit = Math.min(parseInt(pagination.limit || '50', 10), 200);
    const filtered = (db.twelveLabsUsageLogs || [])
      .filter((r) => {
        if (tenantId && r.tenantId !== tenantId) return false;
        if (mode && r.mode !== mode) return false;
        const ts = new Date(r.startedAt || r.createdAt || 0);
        if (dateFrom && ts < new Date(dateFrom)) return false;
        if (dateTo && ts > new Date(dateTo)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.startedAt || b.createdAt || 0) - new Date(a.startedAt || a.createdAt || 0));
    const items = filtered.slice(0, limit);
    return {
      items,
      hasMore: filtered.length > items.length,
      page,
      limit,
      nextPage: filtered.length > items.length ? page + 1 : null,
    };
  };
  if (!prisma) {
    lastUsageMode = 'store';
    return fallbackList();
  }
  const { tenantId, mode, dateFrom, dateTo } = filters;
  const page = parseInt(pagination.page || '1', 10);
  const limit = Math.min(parseInt(pagination.limit || '50', 10), 200);
  const where = {};
  if (tenantId) where.tenantId = tenantId;
  if (mode) where.mode = mode;
  if (dateFrom || dateTo) {
    where.startedAt = {};
    if (dateFrom) where.startedAt.gte = new Date(dateFrom);
    if (dateTo) where.startedAt.lte = new Date(dateTo);
  }
  const skip = (page - 1) * limit;
  const take = limit + 1;
  try {
    const rows = await prisma.twelveLabsUsageLog.findMany({
      where,
      orderBy: { startedAt: 'desc' },
      skip,
      take,
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    lastUsageMode = 'prisma';
    lastUsageLogError = null;
    return { items, hasMore, nextPage: hasMore ? page + 1 : null, page, limit };
  } catch (err) {
    lastUsageLogError = err.message;
    logger.warn('[analyzeLogService] Prisma list TL usage failed, falling back to store', { error: err.message });
    lastUsageMode = 'store';
    return fallbackList();
  }
}

module.exports = {
  getPrismaClient,
  startAnalyzeRunLog,
  updateAnalyzeRunLog,
  countDailyTwelveLabsAnalyzeRuns,
  createUsageLog,
  completeUsageLog,
  countMonthlyAnalyzeRuns,
  sumMonthlyTwelveLabsDurationMs,
  listAnalyzeRunLogs,
  listTwelveLabsUsageLogs,
  getAnalyzeRunLogHealth: () => ({ mode: lastAnalyzeMode || 'store', lastError: lastAnalyzeLogError }),
  getTwelveLabsUsageHealth: () => ({ mode: lastUsageMode || 'store', lastError: lastUsageLogError }),
};
