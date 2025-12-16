const REQUIRED_VARS = ['DATABASE_URL', 'OPENAI_API_KEY', 'TWELVELABS_API_KEY', 'NODE_ENV'];

function buildLogger() {
  try {
    // Lazy-load to avoid throwing if logger/config fails during boot
    // eslint-disable-next-line global-require
    const { logger } = require('./logger');
    if (logger?.warn) {
      return (message, meta) => logger.warn(message, meta);
    }
  } catch (_err) {
    // fall back to console
  }
  return (message, meta) => {
    try {
      // eslint-disable-next-line no-console
      console.warn(`[${message}]`, meta);
    } catch (_err) {
      // ignore console errors
    }
  };
}

const logWarn = buildLogger();

function logEnvPresence() {
  try {
    const presence = REQUIRED_VARS.reduce((acc, key) => {
      acc[key] = Boolean(process.env[key]);
      return acc;
    }, {});
    const missing = Object.entries(presence)
      .filter(([, ok]) => !ok)
      .map(([key]) => key);
    logWarn('ENV_VARS_PRESENCE', {
      required: presence,
      missing: missing.length ? missing : undefined,
    });
  } catch (_err) {
    logWarn('ENV_VARS_PRESENCE_ERROR', { error: _err?.message || String(_err) });
  }
}

module.exports = {
  logEnvPresence,
};
