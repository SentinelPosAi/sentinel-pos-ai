require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const os = require('os');
const path = require('path');
const fs = require('fs');
const cookieParser = require('cookie-parser');
const { db, liveEmitter, save } = require('./data/store');
const authRoutes = require('./routes/auth');
const businessRoutes = require('./routes/business');
const adminRoutes = require('./routes/admin');
const whatsappRoutes = require('./routes/whatsapp');
const aiRoutes = require('./routes/ai');
const logRoutes = require('./routes/logs');
const storageRoutes = require('./routes/storage');
const healthRoutes = require('./routes/health');
const debugRoutes = require('./routes/debug');
const { errorHandler } = require('./middleware/errorHandler');
const { ok } = require('./utils/apiResponse');
const { requireAuth } = require('./middleware/auth');
const { metricsMiddleware } = require('./middleware/metrics');
const { rateLimit } = require('./middleware/rateLimit');
const { handleWebhookEvent } = require('./services/stripeService');
const { logAudit } = require('./utils/audit');
const { buildRepos } = require('./repos');
const config = require('./config');
const { logger } = require('./utils/logger');
const { normalizeDemoClips } = require('./utils/normalizeDemoClips');

const app = express();
const demoDir = path.join(__dirname, '..', 'storage', 'demo');

try {
  // Temporary diagnostics for demo storage path
  // eslint-disable-next-line no-console
  console.log('[demo-storage] cwd', process.cwd());
  // eslint-disable-next-line no-console
  console.log('[demo-storage] __dirname', __dirname);
  // eslint-disable-next-line no-console
  console.log('[demo-storage] demoDir', demoDir);
  // eslint-disable-next-line no-console
  console.log('[demo-storage] exists', fs.existsSync(demoDir));
  try {
    // eslint-disable-next-line no-console
    console.log('[demo-storage] files', fs.readdirSync(demoDir));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.log('[demo-storage] readdir error', err?.message);
  }
} catch (_err) {
  // ignore diagnostic errors
}

try {
  normalizeDemoClips();
} catch (err) {
  // eslint-disable-next-line no-console
  console.warn('[demo] normalize failed', err?.message || err);
}

const allowedOrigins = Array.isArray(config.corsOriginsList) && config.corsOriginsList.length
  ? config.corsOriginsList
  : (Array.isArray(config.corsOrigins) && config.corsOrigins.length ? config.corsOrigins : ['http://localhost:5173', 'http://localhost:3000']);

app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins === '*' || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use('/api/webhooks/stripe', express.raw({ type: '*/*' }), (req, _res, next) => {
  req.rawBody = req.body;
  next();
});
app.use('/api/billing/stripe/webhook', express.raw({ type: '*/*' }), (req, _res, next) => {
  req.rawBody = req.body;
  next();
});
app.use(cookieParser());
// Demo clip static serving (local MP4s)
app.use('/api/storage/demo', express.static(demoDir, {
  acceptRanges: true,
  etag: true,
  lastModified: true,
}));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(config.nodeEnv === 'production' ? 'combined' : 'dev'));
app.use(metricsMiddleware);
app.use((req, _res, next) => {
  req.repos = buildRepos();
  next();
});

app.get('/', (req, res) => {
  res.json({
    name: 'Sentinel POS AI API',
    status: 'ok',
    endpoints: ['/api/auth/login', '/api/auth/register', '/api/events', '/api/admin/*'],
  });
});

app.get('/api/status', (req, res) => {
  const uptimeSeconds = process.uptime();
  return ok(res, {
    status: 'ok',
    uptimeSeconds,
    node: process.version,
    platform: os.platform(),
    memory: process.memoryUsage().rss,
    env: process.env.NODE_ENV || 'development',
  });
});

app.use('/api/auth', rateLimit({ windowMs: 60_000, max: 40 }), authRoutes);
app.use('/api/billing', rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
app.use('/api', businessRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/debug', debugRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/storage', storageRoutes);
app.use('/api', healthRoutes);

if (process.env.NODE_ENV !== 'production') {
  const devRoutes = require('./routes/dev');
  app.use('/api/dev', devRoutes);
  app.get('/api/debug/demo-files', (req, res) => {
    let files = [];
    let exists = false;
    let errMsg = null;
    try {
      exists = fs.existsSync(demoDir);
      files = exists ? fs.readdirSync(demoDir) : [];
    } catch (err) {
      errMsg = err?.message || String(err);
    }
    res.json({
      cwd: process.cwd(),
      dirname: __dirname,
      demoDir,
      exists,
      files,
      error: errMsg,
    });
  });
}

app.use(errorHandler);

app.get('/api/live', requireAuth, (req, res) => {
  const tenantId = req.user.tenantId;
  if (!tenantId) return res.status(400).json({ message: 'Only tenant users can subscribe' });
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: 'welcome', message: 'Live feed connected' })}\n\n`);

  const sendPos = (event) => res.write(`data: ${JSON.stringify({ type: 'pos', event })}\n\n`);
  const sendSuspicious = (event) => res.write(`data: ${JSON.stringify({ type: 'suspicious', event })}\n\n`);
  liveEmitter.on(`pos:${tenantId}`, sendPos);
  liveEmitter.on(`suspicious:${tenantId}`, sendSuspicious);

  req.on('close', () => {
    liveEmitter.removeListener(`pos:${tenantId}`, sendPos);
    liveEmitter.removeListener(`suspicious:${tenantId}`, sendSuspicious);
  });
});

app.post('/api/webhooks/stripe', async (req, res) => {
  const result = await handleWebhookEvent(req, { repos: req.repos });
  if (result?.error === 'INVALID_SIGNATURE') {
    return res.status(400).json({ received: false, error: 'invalid signature' });
  }
  return res.status(200).json({ received: true, ...result });
});

app.post('/api/billing/stripe/webhook', async (req, res) => {
  const result = await handleWebhookEvent(req, { repos: req.repos });
  if (result?.error === 'INVALID_SIGNATURE') {
    return res.status(400).json({ received: false, error: 'invalid signature' });
  }
  return res.status(200).json({ received: true, ...result });
});

module.exports = { app };
