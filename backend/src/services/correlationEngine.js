// Correlation engine: rule-based/statistical correlations across telemetry (no ML).
// Returns objects: { type, score, entities, timeframe, explanation }
function dedupe(arr) {
  return Array.from(new Set(arr.filter(Boolean)));
}

function computeCorrelations({
  alerts = [],
  usageLogs = [],
  runLogs = [],
  metrics = [],
  incidents = [],
  lookbackDays = 7,
} = {}) {
  const correlations = [];
  const now = Date.now();
  const windowStart = now - lookbackDays * 24 * 60 * 60 * 1000;
  const inWindow = (ts) => new Date(ts || now).getTime() >= windowStart;

  // Repeated alert types over multiple days
  const alertByTypeDay = {};
  alerts.forEach((a) => {
    if (!inWindow(a.createdAt || a.timestamp)) return;
    const day = new Date(a.createdAt || a.timestamp || now).toISOString().slice(0, 10);
    const key = `${a.severity || 'unknown'}:${day}`;
    alertByTypeDay[key] = alertByTypeDay[key] || { severity: a.severity || 'unknown', days: new Set() };
    alertByTypeDay[key].days.add(day);
  });
  const repeatedSev = Object.values(alertByTypeDay).filter((e) => e.days.size >= 2);
  repeatedSev.forEach((entry) => {
    correlations.push({
      type: 'REPEATED_ALERT_SEVERITY',
      score: Math.min(1, entry.days.size / lookbackDays),
      entities: { severity: entry.severity },
      timeframe: { days: Array.from(entry.days) },
      explanation: `Alert severity "${entry.severity}" triggered on ${entry.days.size} days in the last ${lookbackDays} days.`,
    });
  });

  // Cameras triggering multiple incidents
  const camCounts = incidents.reduce((acc, i) => {
    if (!i.cameraId || !inWindow(i.eventTimestamp || i.createdAt)) return acc;
    acc[i.cameraId] = (acc[i.cameraId] || 0) + 1;
    return acc;
  }, {});
  Object.entries(camCounts)
    .filter(([, count]) => count >= 3)
    .forEach(([cameraId, count]) => {
      correlations.push({
        type: 'NOISY_CAMERA',
        score: Math.min(1, count / 10),
        entities: { cameraId },
        timeframe: { days: lookbackDays },
        explanation: `Camera ${cameraId} triggered ${count} incidents in the last ${lookbackDays} days.`,
      });
    });

  // Same behavior query key across multiple clips
  const behaviorByClip = {};
  usageLogs.forEach((u) => {
    if (!inWindow(u.startedAt || u.createdAt)) return;
    const key = u.behaviorKey || 'unknown';
    const clip = u.clipUrl || u.suspiciousEventId || 'unknown';
    behaviorByClip[key] = behaviorByClip[key] || new Set();
    behaviorByClip[key].add(clip);
  });
  Object.entries(behaviorByClip)
    .filter(([, clips]) => clips.size >= 2)
    .forEach(([behaviorKey, clips]) => {
      correlations.push({
        type: 'RECURRING_BEHAVIOR_QUERY',
        score: Math.min(1, clips.size / 5),
        entities: { behaviorKey, clips: Array.from(clips) },
        timeframe: { days: lookbackDays },
        explanation: `Behavior query ${behaviorKey} triggered across ${clips.size} clips in the last ${lookbackDays} days.`,
      });
    });

  // POS vs vision anomalies relation using run logs and usage logs
  const totalRuns = runLogs.filter((r) => inWindow(r.startedAt || r.createdAt)).length;
  const tlRuns = runLogs.filter((r) => inWindow(r.startedAt || r.createdAt) && r.usedTwelveLabs).length;
  if (totalRuns > 0 && tlRuns / totalRuns < 0.2) {
    correlations.push({
      type: 'VISION_GAP',
      score: 0.5,
      entities: { totalRuns, tlRuns },
      timeframe: { days: lookbackDays },
      explanation: 'Vision/12Labs was used in fewer than 20% of analyzes in the last period.',
    });
  }

  // Spike correlation: alerts rising with TwelveLabs failures
  const recentAlerts = alerts.filter((a) => inWindow(a.createdAt || a.timestamp));
  const tlFailures = usageLogs.filter(
    (u) => inWindow(u.startedAt || u.createdAt) && String(u.status || '').toUpperCase() === 'FAILED',
  ).length;
  if (recentAlerts.length >= 5 && tlFailures >= 2) {
    correlations.push({
      type: 'ALERTS_WITH_VISION_FAILURES',
      score: Math.min(1, tlFailures / 5),
      entities: { alerts: recentAlerts.length, tlFailures },
      timeframe: { days: lookbackDays },
      explanation: 'Alerts increased alongside multiple TwelveLabs failures in the recent window.',
    });
  }

  // Metric correlation placeholder (e.g., long processing times)
  const slowMetrics = (metrics.clipProcessing || []).filter((m) => inWindow(m.timestamp) && m.durationMs >= 8000);
  if (slowMetrics.length >= 3) {
    correlations.push({
      type: 'SLOW_ANALYZE_PROCESSING',
      score: Math.min(1, slowMetrics.length / 10),
      entities: { samples: slowMetrics.length },
      timeframe: { days: lookbackDays },
      explanation: 'Multiple analyze runs exceeded 8s processing time in the recent window.',
    });
  }

  return correlations.slice(0, 50);
}

module.exports = {
  computeCorrelations,
};
