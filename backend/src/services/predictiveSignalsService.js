// Predictive signals service: lightweight, rule-based signals (no ML). Prisma-first via repos/helpers.
const { listAnalyzeRunLogs, listTwelveLabsUsageLogs } = require('./analyzeLogService');

function countInRange(arr, key, from, to) {
  return arr.filter((x) => {
    const ts = new Date(x[key] || x.createdAt || x.timestamp);
    return ts >= from && ts < to;
  }).length;
}

async function computePredictiveSignals({ repos, tenantId = null } = {}) {
  const now = Date.now();
  const range24 = new Date(now - 24 * 60 * 60 * 1000);
  const prev24 = new Date(now - 48 * 60 * 60 * 1000);

  const alerts = repos?.notificationLogs?.listAll
    ? await repos.notificationLogs.listAll({
      tenantId: tenantId || undefined,
      since: prev24.toISOString(),
      limit: 10000,
    })
    : [];
  const usageLogs = (await listTwelveLabsUsageLogs({ tenantId: tenantId || undefined }, { page: 1, limit: 1000 })).items || [];
  const runLogs = (await listAnalyzeRunLogs({ tenantId: tenantId || undefined }, { page: 1, limit: 1000 })).items || [];
  const incidents = tenantId && repos?.aiAnalysisItems?.listByTenantId
    ? await repos.aiAnalysisItems.listByTenantId(tenantId)
    : [];

  const alertsNow = countInRange(alerts, 'createdAt', range24, new Date());
  const alertsPrev = countInRange(alerts, 'createdAt', prev24, range24);
  const spikes = [];
  if (alertsPrev > 0 && alertsNow >= alertsPrev * 2) {
    spikes.push({
      type: 'ALERT_SPIKE',
      current: alertsNow,
      previous: alertsPrev,
      message: 'Alerts doubled vs prior 24h.',
      tenantId: tenantId || null,
    });
  }

  const droughts = [];
  if (alertsNow === 0) {
    droughts.push({
      type: 'ALERT_DROUGHT',
      message: 'No alerts in the last 24h.',
      tenantId: tenantId || null,
    });
  }

  const tlFailNow = usageLogs.filter((u) => new Date(u.startedAt || u.createdAt) >= range24 && String(u.status || '').toUpperCase() === 'FAILED').length;
  const tlFailPrev = usageLogs.filter((u) => {
    const ts = new Date(u.startedAt || u.createdAt);
    return ts >= prev24 && ts < range24 && String(u.status || '').toUpperCase() === 'FAILED';
  }).length;
  const degradation = [];
  if (tlFailPrev > 0 && tlFailNow > tlFailPrev) {
    degradation.push({
      type: 'TWELVE_LABS_FAILURE_UPTICK',
      current: tlFailNow,
      previous: tlFailPrev,
      message: '12Labs failures increased in the last 24h.',
      tenantId: tenantId || null,
    });
  }

  const analyzeFailNow = runLogs.filter((r) => new Date(r.startedAt || r.createdAt) >= range24 && String(r.status || '').toUpperCase() === 'FAILED').length;
  const analyzeFailPrev = runLogs.filter((r) => {
    const ts = new Date(r.startedAt || r.createdAt);
    return ts >= prev24 && ts < range24 && String(r.status || '').toUpperCase() === 'FAILED';
  }).length;
  if (analyzeFailPrev > 0 && analyzeFailNow > analyzeFailPrev) {
    degradation.push({
      type: 'ANALYZE_FAILURE_UPTICK',
      current: analyzeFailNow,
      previous: analyzeFailPrev,
      message: 'Analyze failure rate increased in the last 24h.',
      tenantId: tenantId || null,
    });
  }

  const abnormalPatterns = [];
  if (incidents?.length) {
    const camerasNow = {};
    const camerasPrev = {};
    incidents.forEach((i) => {
      if (!i.cameraId) return;
      const ts = new Date(i.eventTimestamp || i.createdAt || i.timestamp);
      if (ts >= range24) camerasNow[i.cameraId] = (camerasNow[i.cameraId] || 0) + 1;
      else if (ts >= prev24 && ts < range24) camerasPrev[i.cameraId] = (camerasPrev[i.cameraId] || 0) + 1;
    });
    Object.entries(camerasNow).forEach(([cameraId, count]) => {
      const prev = camerasPrev[cameraId] || 0;
      if (prev > 0 && count >= prev * 2) {
        abnormalPatterns.push({
          type: 'CAMERA_ACTIVITY_SHIFT',
          cameraId,
          current: count,
          previous: prev,
          message: `Camera ${cameraId} activity spiked.`,
          tenantId,
        });
      }
    });
  }

  return {
    spikes,
    droughts,
    degradation,
    abnormalPatterns,
  };
}

module.exports = {
  computePredictiveSignals,
};
