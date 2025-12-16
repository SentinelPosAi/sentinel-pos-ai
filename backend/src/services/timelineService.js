// Timeline service: normalizes alerts/incidents/analyze runs/notifications into a unified feed.
const { listAnalyzeRunLogs } = require('./analyzeLogService');
const { logger } = require('../utils/logger');

const TYPE_ALERT = 'alert';
const TYPE_INCIDENT = 'incident';
const TYPE_ANALYZE = 'analyze_run';
const TYPE_NOTIFICATION = 'notification';

function normalizeRisk(value) {
  if (!value) return null;
  const v = String(value).toUpperCase();
  if (['HIGH', 'CRITICAL'].includes(v)) return 'high';
  if (['MEDIUM', 'MED'].includes(v)) return 'medium';
  if (['LOW'].includes(v)) return 'low';
  return v.toLowerCase();
}

function normalizeSeverityFromScore(score) {
  if (!Number.isFinite(Number(score))) return null;
  const s = Number(score);
  if (s >= 90) return 'critical';
  if (s >= 70) return 'high';
  if (s >= 40) return 'medium';
  return 'low';
}

function mapIncident(item) {
  const severity = normalizeRisk(item.riskCategory || item.riskLevel) || normalizeSeverityFromScore(item.riskScore);
  return {
    id: `incident-${item.id}`,
    tenantId: item.tenantId,
    type: TYPE_INCIDENT,
    timestamp: item.eventTimestamp || item.createdAt,
    cameraId: item.cameraId || null,
    cameraName: item.cameraName || null,
    severity,
    source: item.source || 'system',
    title: item.label || item.behaviorLabel || 'Incident',
    summary: item.description || item.notes || 'AI-detected incident',
    relatedIds: {
      incidentId: item.id,
      analysisId: item.aiAnalysisId || null,
      clipId: item.suspiciousEventId || item.clipId || null,
    },
  };
}

function mapAlert(item) {
  const severity = normalizeRisk(item.severity || item.riskLevel || item.risk) || 'medium';
  return {
    id: `alert-${item.id}`,
    tenantId: item.tenantId,
    type: TYPE_ALERT,
    timestamp: item.createdAt || item.timestamp,
    cameraId: item.cameraId || null,
    cameraName: item.cameraName || null,
    severity,
    source: 'pos',
    title: item.subject || 'Alert',
    summary: item.body || item.message || item.notes || '',
    relatedIds: {
      alertId: item.id,
      incidentId: item.incidentId || null,
    },
  };
}

function mapNotification(item) {
  const severity = normalizeSeverityFromScore(item.riskScore) || normalizeRisk(item.level) || 'info';
  return {
    id: `notification-${item.id}`,
    tenantId: item.tenantId,
    type: TYPE_NOTIFICATION,
    timestamp: item.createdAt,
    cameraId: item.cameraId || null,
    cameraName: item.cameraName || null,
    severity,
    source: 'system',
    title: item.title || 'Security notification',
    summary: item.message || '',
    relatedIds: {
      notificationId: item.id,
      incidentId: item.incidentId || null,
    },
  };
}

function mapAnalyzeRun(item) {
  return {
    id: `analyze-${item.id}`,
    tenantId: item.tenantId,
    type: TYPE_ANALYZE,
    timestamp: item.startedAt || item.createdAt,
    cameraId: item.cameraId || null,
    cameraName: item.cameraName || null,
    severity: item.status === 'FAILED' ? 'high' : 'low',
    source: item.mode || 'system',
    title: `Analyze run (${item.status || 'UNKNOWN'})`,
    summary: item.errorMessage || item.status || 'Analyze run',
    relatedIds: {
      analysisId: item.suspiciousEventId || null,
    },
  };
}

function applyFilters(items, { from, to, cameraId, severity, types } = {}) {
  const fromTs = from ? new Date(from).getTime() : null;
  const toTs = to ? new Date(to).getTime() : null;
  const severitySet = severity ? new Set(String(severity).split(',').map((s) => s.toLowerCase())) : null;
  const typeSet = types ? new Set(String(types).split(',').map((t) => t.trim())) : null;
  return items.filter((i) => {
    const ts = new Date(i.timestamp || Date.now()).getTime();
    if (fromTs && ts < fromTs) return false;
    if (toTs && ts > toTs) return false;
    if (cameraId && i.cameraId && i.cameraId !== cameraId) return false;
    if (severitySet && i.severity && !severitySet.has(String(i.severity).toLowerCase())) return false;
    if (typeSet && i.type && !typeSet.has(i.type)) return false;
    return true;
  });
}

async function buildTimeline({ tenantId, filters = {}, limit = 50, offset = 0, repos }) {
  try {
    const [incidents, alerts, notifications, analyzeRuns] = await Promise.all([
      repos.aiAnalysisItems?.listByTenantId
        ? repos.aiAnalysisItems.listByTenantId(tenantId, {
          from: filters.from,
          to: filters.to,
          cameraId: filters.cameraId,
          riskCategory: filters.severity,
          limit: 500,
        })
        : [],
      repos.notificationLogs?.listByTenantId
        ? repos.notificationLogs.listByTenantId(tenantId, {
          limit: 500,
          since: filters.from,
          until: filters.to,
        })
        : [],
      repos.securityNotifications?.listByTenantId
        ? (await repos.securityNotifications.listByTenantId(tenantId, { limit: 500, offset: 0 })).items || []
        : [],
      listAnalyzeRunLogs({ tenantId, dateFrom: filters.from, dateTo: filters.to }, { page: 1, limit: 500 }).then((r) => r.items || []),
    ]);

    const cameraMap = {};
    if (repos.cameras?.listByTenantId) {
      const cams = await repos.cameras.listByTenantId(tenantId);
      cams.forEach((c) => { cameraMap[c.id] = c.name; });
    }

    const mapped = [
      ...incidents.map((i) => mapIncident({ ...i, cameraName: i.cameraName || cameraMap[i.cameraId] })),
      ...alerts.map((a) => mapAlert({ ...a, cameraName: a.cameraName || cameraMap[a.cameraId] })),
      ...notifications.map((n) => mapNotification(n)),
      ...analyzeRuns.map((r) => mapAnalyzeRun(r)),
    ];

    const filtered = applyFilters(mapped, {
      from: filters.from,
      to: filters.to,
      cameraId: filters.cameraId,
      severity: filters.severity,
      types: filters.type,
    });

    const sorted = filtered.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    const paged = sorted.slice(offset, offset + limit);
    return {
      items: paged,
      total: sorted.length,
      hasMore: offset + paged.length < sorted.length,
      nextCursor: offset + paged.length < sorted.length ? String(offset + paged.length) : null,
    };
  } catch (err) {
    logger.warn('timeline build failed', { error: err?.message });
    return { items: [], total: 0, hasMore: false, nextCursor: null };
  }
}

module.exports = {
  buildTimeline,
};
