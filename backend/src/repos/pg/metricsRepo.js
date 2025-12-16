const { getPrisma } = require('./prisma');
const { db, save } = require('../../data/store');
const { logger } = require('../../utils/logger');

module.exports = {
  async getAll() {
    // Metrics not stored in Prisma yet; return in-memory fallback.
    let mode = 'memory';
    try {
      const prisma = getPrisma();
      if (prisma.metric) {
        const rows = await prisma.metric.findMany();
        mode = 'prisma';
        return { api: {}, clipProcessing: rows };
      }
    } catch (err) {
      logger.warn('[metricsRepo] Prisma unavailable, falling back to store', { error: err.message });
    }
    db.metrics = db.metrics || {};
    // ensure common buckets exist for admin dashboards
    db.metrics.api = db.metrics.api || {};
    db.metrics.clipProcessing = db.metrics.clipProcessing || [];
    // Persist the fallback buffer occasionally
    save();
    return { ...db.metrics, mode };
  },
  async recordClipProcessing(entry) {
    // Primary path: Prisma model not available; use persisted in-memory store.
    try {
      const prisma = getPrisma();
      if (prisma?.metric) {
        return prisma.metric.create({ data: entry });
      }
    } catch (err) {
      logger.warn('[metricsRepo] Prisma write failed, falling back to store', { error: err.message });
    }
    db.metrics = db.metrics || {};
    db.metrics.clipProcessing = db.metrics.clipProcessing || [];
    db.metrics.clipProcessing.push({ ...entry, id: entry.id || entry.suspiciousEventId || entry.analysisId || Date.now() });
    save();
    return entry;
  },
  getHealth() {
    try {
      const prisma = getPrisma();
      if (prisma?.metric) return { mode: 'prisma', lastError: null };
    } catch (err) {
      return { mode: 'store', lastError: err.message };
    }
    return { mode: db.metrics ? 'store' : 'memory', lastError: null };
  },
};
