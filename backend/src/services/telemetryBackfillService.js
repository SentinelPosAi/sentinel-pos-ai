// Telemetry backfill helper: Prisma-first with data/store fallback. Safe to run multiple times.
const { v4: uuid } = require('uuid');
const { db, save } = require('../data/store');
const { getPrisma } = require('../repos/pg/prisma');
const { logger } = require('../utils/logger');

function isPrismaAvailable(model) {
  try {
    const prisma = getPrisma();
    return prisma && prisma[model];
  } catch (_err) {
    return false;
  }
}

async function loadAnalyses() {
  try {
    const prisma = getPrisma();
    if (prisma?.aiAnalysis) return prisma.aiAnalysis.findMany();
  } catch (_err) {
    /* fall back */
  }
  return db.aiAnalyses || [];
}

async function loadAnalysisItems(analysisIds = []) {
  try {
    const prisma = getPrisma();
    if (prisma?.aiAnalysisItem && analysisIds.length) {
      return prisma.aiAnalysisItem.findMany({ where: { aiAnalysisId: { in: analysisIds } } });
    }
  } catch (_err) {
    /* fall back */
  }
  return (db.aiAnalysisItems || []).filter((i) => !analysisIds.length || analysisIds.includes(i.aiAnalysisId));
}

async function loadRunLogs(existingIds = []) {
  try {
    const prisma = getPrisma();
    if (prisma?.analyzeRunLog) {
      return prisma.analyzeRunLog.findMany(existingIds.length ? { where: { suspiciousEventId: { in: existingIds } } } : {});
    }
  } catch (_err) {
    /* fall back */
  }
  return db.analyzeRuns || [];
}

async function loadNotificationLogs() {
  try {
    const prisma = getPrisma();
    if (prisma?.notificationLog) return prisma.notificationLog.findMany();
  } catch (_err) {
    /* fall back */
  }
  return db.notificationLogs || [];
}

async function loadTwelveLabsUsage(existingIds = []) {
  try {
    const prisma = getPrisma();
    if (prisma?.twelveLabsUsageLog) {
      return prisma.twelveLabsUsageLog.findMany(existingIds.length ? { where: { suspiciousEventId: { in: existingIds } } } : {});
    }
  } catch (_err) {
    /* fall back */
  }
  return db.twelveLabsUsageLogs || [];
}

async function backfillAnalyzeRunLogs({ dryRun = false } = {}) {
  const analyses = await loadAnalyses();
  const analysisIds = analyses.map((a) => a.id);
  const items = await loadAnalysisItems(analysisIds);
  const existing = await loadRunLogs(analyses.map((a) => a.suspiciousEventId));
  const existingKey = new Set(existing.map((r) => `${r.tenantId || ''}::${r.suspiciousEventId || ''}`));

  const summary = { created: 0, skippedExisting: 0, skippedOrphans: 0, errors: 0 };
  const prismaAvailable = isPrismaAvailable('analyzeRunLog');
  for (const analysis of analyses) {
    if (!analysis?.tenantId || !analysis?.suspiciousEventId) {
      summary.skippedOrphans += 1;
      continue;
    }
    const key = `${analysis.tenantId}::${analysis.suspiciousEventId}`;
    if (existingKey.has(key)) {
      summary.skippedExisting += 1;
      continue;
    }
    const relatedItems = items.filter((i) => i.aiAnalysisId === analysis.id);
    const totalIncidentCount = relatedItems.length;
    const record = {
      id: uuid(),
      tenantId: analysis.tenantId,
      suspiciousEventId: analysis.suspiciousEventId,
      clipUrl: analysis.sourceId || null,
      status: analysis.status || 'SUCCESS',
      mode: analysis.mode || 'FULL',
      usedPos: true,
      usedVision: false,
      usedTwelveLabs: false,
      posIncidentCount: totalIncidentCount,
      visionIncidentCount: 0,
      twelveLabsIncidentCount: 0,
      totalIncidentCount,
      startedAt: analysis.startedAt || analysis.createdAt || new Date(),
      completedAt: analysis.completedAt || analysis.createdAt || new Date(),
      createdAt: new Date(),
    };
    if (dryRun) {
      summary.created += 1;
      continue;
    }
    try {
      if (prismaAvailable) {
        const prisma = getPrisma();
        await prisma.analyzeRunLog.create({ data: record });
      } else {
        db.analyzeRuns = db.analyzeRuns || [];
        db.analyzeRuns.push(record);
        save();
      }
      summary.created += 1;
    } catch (err) {
      summary.errors += 1;
      logger.warn('[telemetryBackfill] failed to backfill analyze run log', { error: err.message, analysisId: analysis.id });
    }
  }
  return summary;
}

async function backfillNotificationLogs({ dryRun = false } = {}) {
  const sourceLogs = db.notificationLogs || [];
  const prismaAvailable = isPrismaAvailable('notificationLog');
  if (!prismaAvailable) {
    // Nothing to backfill if Prisma is unavailable; data already lives in store
    return { created: 0, skippedExisting: sourceLogs.length, errors: 0 };
  }
  const prisma = getPrisma();
  const existing = await prisma.notificationLog.findMany({ select: { id: true } });
  const existingIds = new Set(existing.map((l) => l.id));
  const summary = { created: 0, skippedExisting: 0, errors: 0 };
  for (const log of sourceLogs) {
    if (existingIds.has(log.id)) {
      summary.skippedExisting += 1;
      continue;
    }
    if (dryRun) {
      summary.created += 1;
      continue;
    }
    try {
      await prisma.notificationLog.create({ data: { ...log, createdAt: log.createdAt ? new Date(log.createdAt) : new Date() } });
      summary.created += 1;
    } catch (err) {
      summary.errors += 1;
      logger.warn('[telemetryBackfill] failed to backfill notification log', { error: err.message, id: log.id });
    }
  }
  return summary;
}

async function backfillTwelveLabsUsage({ dryRun = false } = {}) {
  const source = db.twelveLabsUsageLogs || [];
  const prismaAvailable = isPrismaAvailable('twelveLabsUsageLog');
  if (!source.length) {
    return { created: 0, skippedExisting: 0, errors: 0 };
  }
  if (!prismaAvailable) {
    // Already in store; nothing to migrate without Prisma
    return { created: 0, skippedExisting: source.length, errors: 0 };
  }
  const prisma = getPrisma();
  const existing = await prisma.twelveLabsUsageLog.findMany({ select: { id: true } });
  const existingIds = new Set(existing.map((r) => r.id));
  const summary = { created: 0, skippedExisting: 0, errors: 0 };
  for (const row of source) {
    if (existingIds.has(row.id)) {
      summary.skippedExisting += 1;
      continue;
    }
    if (dryRun) {
      summary.created += 1;
      continue;
    }
    try {
      await prisma.twelveLabsUsageLog.create({ data: { ...row, createdAt: row.createdAt ? new Date(row.createdAt) : new Date() } });
      summary.created += 1;
    } catch (err) {
      summary.errors += 1;
      logger.warn('[telemetryBackfill] failed to backfill TwelveLabs usage', { error: err.message, id: row.id });
    }
  }
  return summary;
}

async function backfillTelemetry({ scope = ['analyzeRunLogs', 'alerts', 'twelveLabsUsage'], dryRun = false } = {}) {
  const tasks = {};
  if (scope.includes('analyzeRunLogs')) {
    tasks.analyzeRunLogs = await backfillAnalyzeRunLogs({ dryRun });
  }
  if (scope.includes('alerts')) {
    tasks.alerts = await backfillNotificationLogs({ dryRun });
  }
  if (scope.includes('twelveLabsUsage')) {
    tasks.twelveLabsUsage = await backfillTwelveLabsUsage({ dryRun });
  }
  return {
    dryRun: Boolean(dryRun),
    scope,
    results: tasks,
  };
}

module.exports = {
  backfillTelemetry,
};
