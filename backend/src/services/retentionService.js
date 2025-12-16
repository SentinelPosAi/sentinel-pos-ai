const config = require('../config');
const { buildRepos } = require('../repos');
const { logger } = require('../utils/logger');
const { logAuditEvent } = require('./auditService');
const auditActions = require('./auditActions');

const DAY_MS = 24 * 60 * 60 * 1000;
let lastCleanup = null;

function cutoff(days) {
  return new Date(Date.now() - days * DAY_MS);
}

async function cleanupAuditLogs({ repos = null } = {}) {
  const retentionDays = Number.isFinite(config.auditLogRetentionDays)
    ? config.auditLogRetentionDays
    : 365;
  if (!retentionDays || retentionDays <= 0) return { deleted: 0, skipped: true };
  const store = repos || buildRepos();
  const cutoffDate = cutoff(retentionDays);
  try {
    if (store?.auditLogs?.deleteOlderThan) {
      const deleted = await store.auditLogs.deleteOlderThan(cutoffDate);
      return { deleted };
    }
  } catch (err) {
    logger.warn('audit log cleanup failed', { error: err?.message });
  }
  return { deleted: 0 };
}

async function cleanupSecurityNotifications({ repos = null } = {}) {
  const retentionDays = Number.isFinite(config.securityNotificationRetentionDays)
    ? config.securityNotificationRetentionDays
    : 90;
  if (!retentionDays || retentionDays <= 0) return { deleted: 0, skipped: true };
  const store = repos || buildRepos();
  const cutoffDate = cutoff(retentionDays);
  try {
    if (store?.securityNotifications?.deleteOlderThan) {
      const deleted = await store.securityNotifications.deleteOlderThan(cutoffDate);
      return { deleted };
    }
  } catch (err) {
    logger.warn('security notification cleanup failed', { error: err?.message });
  }
  return { deleted: 0 };
}

async function runCleanup({ repos = null, initiatedBy = null } = {}) {
  const startedAt = new Date().toISOString();
  const summary = {};
  let status = 'success';
  try {
    const [audit, notifications] = await Promise.all([
      cleanupAuditLogs({ repos }),
      cleanupSecurityNotifications({ repos }),
    ]);
    summary.auditLogs = audit.deleted || 0;
    summary.securityNotifications = notifications.deleted || 0;
  } catch (err) {
    status = 'failed';
    summary.error = err?.message || 'cleanup failed';
    logger.warn('retention cleanup failed', { error: err?.message });
  }
  lastCleanup = {
    startedAt,
    completedAt: new Date().toISOString(),
    status,
    summary,
  };
  try {
    await logAuditEvent({
      action: auditActions.MAINTENANCE_CLEANUP_RUN,
      userId: initiatedBy || null,
      metadata: { status, summary },
      entityType: 'maintenance',
    });
  } catch (_err) {
    // ignore audit errors
  }
  return lastCleanup;
}

function getCleanupStatus() {
  return lastCleanup || null;
}

module.exports = {
  cleanupAuditLogs,
  cleanupSecurityNotifications,
  runCleanup,
  getCleanupStatus,
};
