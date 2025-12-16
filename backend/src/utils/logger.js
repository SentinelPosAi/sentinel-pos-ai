const { nodeEnv, logLevel } = require('../config');
const isProduction = nodeEnv === 'production';

function formatPayload(level, message, meta) {
  const base = {
    level,
    message,
    timestamp: new Date().toISOString(),
    env: nodeEnv,
  };
  if (meta && typeof meta === 'object') {
    return nodeEnv === 'development' ? { ...base, ...meta } : { ...base, meta };
  }
  return base;
}

function emit(level, message, meta) {
  const payload = formatPayload(level, message, meta);
  const line = nodeEnv === 'development'
    ? `[${payload.timestamp}] [${level}] ${message}${meta ? ` ${JSON.stringify(meta)}` : ''}`
    : JSON.stringify(payload);

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

const logger = {
  debug(message, meta) {
    if (isProduction || (logLevel && !['debug'].includes(logLevel))) return;
    emit('debug', message, meta);
  },
  info(message, meta) {
    if (logLevel === 'error') return;
    emit('info', message, meta);
  },
  warn(message, meta) {
    if (logLevel === 'error') return;
    emit('warn', message, meta);
  },
  error(message, meta) {
    emit('error', message, meta);
  },
  child(contextMeta = {}) {
    return {
      debug(msg, meta) {
        logger.debug(msg, { ...contextMeta, ...meta });
      },
      info(msg, meta) {
        logger.info(msg, { ...contextMeta, ...meta });
      },
      warn(msg, meta) {
        logger.warn(msg, { ...contextMeta, ...meta });
      },
      error(msg, meta) {
        logger.error(msg, { ...contextMeta, ...meta });
      },
    };
  },
};

function logInfo(message, meta) {
  logger.info(message, meta);
}

function logWarn(message, meta) {
  logger.warn(message, meta);
}

function logError(message, meta) {
  logger.error(message, meta);
}

module.exports = {
  logger,
  logInfo,
  logWarn,
  logError,
};
