const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');
const { db, save } = require('../../data/store');
const { logger } = require('../../utils/logger');

const fallback = []; // legacy fallback; prefer persisted db.toolUsage when Prisma is missing
let lastError = null;
let lastMode = null;
const getModel = () => {
  try {
    const prisma = getPrisma();
    const model = prisma.toolUsage || null;
    if (model) {
      lastMode = 'prisma';
      lastError = null;
    }
    return model;
  } catch (err) {
    lastError = err.message;
    logger.warn('[toolUsageRepo] Prisma unavailable, falling back to store', { error: err.message });
    return null;
  }
};

module.exports = {
  async listByTenantId(tenantId) {
    const model = getModel();
    if (model) {
      return model.findMany({ where: { tenantId } });
    }
    db.toolUsage = db.toolUsage || [];
    lastMode = 'store';
    return db.toolUsage.filter((t) => t.tenantId === tenantId);
  },
  async listAll() {
    const model = getModel();
    if (model) {
      return model.findMany();
    }
    db.toolUsage = db.toolUsage || [];
    lastMode = 'store';
    return db.toolUsage.slice();
  },
  async getByTenantAndTool(tenantId, toolKey) {
    const model = getModel();
    if (model) {
      return model.findFirst({ where: { tenantId, toolKey } });
    }
    db.toolUsage = db.toolUsage || [];
    lastMode = 'store';
    return db.toolUsage.find((t) => t.tenantId === tenantId && t.toolKey === toolKey) || null;
  },
  async increment(tenantId, toolKey, incrementBy = 1) {
    const model = getModel();
    const now = new Date().toISOString();
    const inc = Number.isNaN(Number(incrementBy)) ? 1 : Number(incrementBy) || 1;
    if (model) {
      const existing = await model.findFirst({ where: { tenantId, toolKey } });
      if (existing) {
        return model.update({
          where: { id: existing.id },
          data: { count: (existing.count || 0) + inc, lastUsedAt: now },
        });
      }
      return model.create({ data: { id: uuid(), tenantId, toolKey, count: inc || 1, lastUsedAt: now } });
    }
    db.toolUsage = db.toolUsage || [];
    lastMode = 'store';
    let record = db.toolUsage.find((t) => t.tenantId === tenantId && t.toolKey === toolKey);
    if (!record) {
      record = { id: uuid(), tenantId, toolKey, count: 0, lastUsedAt: now };
      db.toolUsage.push(record);
    }
    record.count = (record.count || 0) + inc;
    record.lastUsedAt = now;
    save();
    return record;
  },
  getHealth() {
    const mode = lastMode || (getModel() ? 'prisma' : (db.toolUsage ? 'store' : 'memory'));
    return { mode, lastError };
  },
};
