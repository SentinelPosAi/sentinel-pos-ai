const { save, db } = require('../data/store');

const SAMPLE_LIMIT = 50;

function ensureMetrics() {
  db.metrics = db.metrics || { routes: {}, clipProcessing: [], api: {} };
  db.metrics.api = db.metrics.api || {};
}

function recordRouteMetric(path, method, durationMs, tenantId = null, role = null) {
  ensureMetrics();
  const rawPath = typeof path === 'string' ? path : String(path || '');
  const cleanPath = rawPath.replace(/[0-9a-fA-F-]{6,}/g, ':id'); // basic normalization
  const key = `${method.toUpperCase()} ${cleanPath}`;
  db.metrics.api[key] = db.metrics.api[key] || {
    count: 0,
    totalMs: 0,
    samples: [],
    lastRequestAt: null,
    tenants: {},
  };
  const entry = db.metrics.api[key];
  entry.count += 1;
  entry.totalMs += durationMs;
  entry.lastRequestAt = new Date().toISOString();
  entry.samples.push(durationMs);
  if (entry.samples.length > SAMPLE_LIMIT) {
    entry.samples = entry.samples.slice(entry.samples.length - SAMPLE_LIMIT);
  }
  if (tenantId) {
    entry.tenants[tenantId] = entry.tenants[tenantId] || { count: 0, totalMs: 0 };
    entry.tenants[tenantId].count += 1;
    entry.tenants[tenantId].totalMs += durationMs;
  }
  entry.role = role || entry.role || null;
}

function recordClipProcessing(tenantId, durationMs) {
  ensureMetrics();
  db.metrics.clipProcessing = db.metrics.clipProcessing || [];
  db.metrics.clipProcessing.push({
    tenantId,
    durationMs,
    timestamp: new Date().toISOString(),
  });
  if (db.metrics.clipProcessing.length > 500) {
    db.metrics.clipProcessing = db.metrics.clipProcessing.slice(-500);
  }
}

function metricsMiddleware(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const tenantId = req.user?.tenantId || null;
    const role = req.user?.role || null;
    const path = typeof req.route?.path === 'string' ? req.route.path : req.path || req.originalUrl || '';
    recordRouteMetric(path, req.method, duration, tenantId, role);
    if (Math.random() < 0.05) save();
  });
  next();
}

module.exports = {
  metricsMiddleware,
  recordClipProcessing,
};
