require('dotenv').config();

const nodeEnv = process.env.NODE_ENV || 'development';

function getEnv(name, { required = false, defaultValue = undefined } = {}) {
  const value = process.env[name];
  if (value === undefined || value === null || value === '') {
    if (required && nodeEnv !== 'test') {
      throw new Error(`Missing required environment variable: ${name}`);
    }
    return defaultValue;
  }
  return value;
}

function parseOrigins(raw) {
  if (!raw) return [];
  const parts = String(raw)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return [];
  if (parts.includes('*')) return '*';
  return parts;
}

function getPersistenceDriver() {
  const explicit = (process.env.PERSISTENCE_DRIVER || '').trim();
  if (explicit) return explicit;
  if (nodeEnv === 'test') return 'memory';
  return 'pg';
}

const persistenceDriver = getPersistenceDriver();
const corsOriginRaw = getEnv('CORS_ORIGIN', { defaultValue: 'http://localhost:5173,http://localhost:3000' });

const config = {
  nodeEnv,
  port: parseInt(process.env.PORT || '4000', 10),
  dbDriver: process.env.DB_DRIVER || 'json',
  persistenceDriver,
  databaseUrl: getEnv('DATABASE_URL', { required: persistenceDriver === 'pg' && nodeEnv !== 'test', defaultValue: '' }),
  dualWrite: process.env.DUAL_WRITE === 'true',
  jwtSecret: getEnv('JWT_SECRET', { required: nodeEnv !== 'test', defaultValue: 'sentinel_secret' }),
  corsOrigin: corsOriginRaw,
  corsOrigins: parseOrigins(corsOriginRaw),
  corsOriginsList: parseOrigins(process.env.CORS_ORIGINS || corsOriginRaw || 'http://localhost:5173,http://localhost:3000'),
  logLevel: process.env.LOG_LEVEL || (nodeEnv === 'production' ? 'info' : 'debug'),
  twelveLabs: {
    apiKey: getEnv('TWELVELABS_API_KEY', { required: false }),
    apiBase: getEnv('TWELVELABS_API_BASE', { defaultValue: 'https://api.12labs.com' }),
    model: getEnv('TWELVELABS_MODEL', { defaultValue: 'pegasus-1.1' }),
    analyzeEnabled: getEnv('TWELVELABS_ANALYZE_ENABLED', { defaultValue: 'false' }) === 'true',
  },
  featureFlags: {
    enableLiveSse: getEnv('ENABLE_LIVE_SSE', { defaultValue: 'true' }) === 'true',
    enableDemoConnector: getEnv('ENABLE_DEMO_CONNECTOR', { defaultValue: 'true' }) === 'true',
  },
};

module.exports = {
  ...config,
  getEnv,
  parseOrigins,
  getPersistenceDriver,
};
