require('dotenv').config();
const { logEnvPresence } = require('./utils/envCheck');
logEnvPresence();
const { app } = require('./app');
const { processNotificationJobs } = require('./notifications/worker');
const { startDigestScheduler } = require('./schedulers/digests');
const { startCameraHealthMonitor } = require('./schedulers/cameraHealth');
const { startCameraIngest } = require('./services/cameraIngest');
const config = require('./config');
const { logger } = require('./utils/logger');
const { checkFfmpegAvailable } = require('./utils/ffmpegResolver');

const PORT = config.port || process.env.PORT || 4000;

app.listen(PORT, () => {
  logger.info('Sentinel POS AI API running', {
    port: PORT,
    env: config.nodeEnv,
    persistenceDriver: config.persistenceDriver,
  });
  if (config.persistenceDriver !== 'pg' && config.nodeEnv !== 'test') {
    logger.warn('Non-pg persistence driver in use. Postgres is recommended for dev/prod.', {
      driver: config.persistenceDriver,
    });
  }
});

checkFfmpegAvailable().catch((err) => {
  logger.warn('FFMPEG_BOOT_CHECK_FAILED', { error: err?.message || err });
});

if (process.env.NOTIFICATION_WORKER_ENABLED === 'true') {
  setInterval(() => {
    processNotificationJobs().catch((err) => logger.error('[notifications] worker error', { error: err?.message || err }));
  }, 10_000);
}

startDigestScheduler();
startCameraIngest();
startCameraHealthMonitor();
