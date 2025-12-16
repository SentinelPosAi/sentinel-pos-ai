// Predictive notification service: formats predictive signals into notification logs.
const { v4: uuid } = require('uuid');
const { logger } = require('../utils/logger');

async function sendPredictiveNotifications(signals = {}, { repos, notifier } = {}) {
  const { spikes = [], degradation = [], droughts = [], abnormalPatterns = [] } = signals;
  const combined = [...spikes, ...degradation, ...droughts, ...abnormalPatterns];
  if (!combined.length) return { totalNotificationsCreated: 0, messages: [] };

  const messages = [];
  for (const sig of combined) {
    const tenantId = sig.tenantId || null;
    const msg = sig.message || sig.explanation || `Predictive signal: ${sig.type}`;
    messages.push({ tenantId, message: msg });
    // Write to notification logs if available
    try {
      if (repos?.notificationLogs?.create && tenantId) {
        await repos.notificationLogs.create({
          id: uuid(),
          tenantId,
          channel: 'web',
          severity: 'MEDIUM',
          subject: sig.type || 'Predictive signal',
          body: msg,
          providerReady: true,
          result: 'queued',
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      logger.warn('[PREDICTIVE_NOTIFICATION_WRITE_FAILED]', { error: err.message, tenantId });
    }
    // Optional notifier hook
    if (notifier && typeof notifier.send === 'function') {
      try {
        await notifier.send(msg);
      } catch (err) {
        logger.warn('[PREDICTIVE_NOTIFICATION_SEND_FAILED]', { error: err.message });
      }
    }
  }

  messages.forEach((m) => logger.info('[PREDICTIVE_NOTIFICATION]', { message: m.message, tenantId: m.tenantId }));
  return { totalNotificationsCreated: messages.length, messages };
}

module.exports = {
  sendPredictiveNotifications,
};
