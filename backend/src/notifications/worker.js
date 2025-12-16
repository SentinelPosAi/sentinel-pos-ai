const { repos } = require('../repos');
const { dispatchNotification, getPrefsForTenant } = require('./dispatcher');
const { db } = require('../data/store');

function getPlanLimits(tenantId) {
  const subscription = (db.subscriptions || []).find((s) => s.tenantId === tenantId);
  const plan = subscription ? (db.plans || []).find((p) => p.id === subscription.planId) : null;
  const limits = plan?.limits || {};
  return {
    instant: limits.notificationLimitPerDay || limits.maxInstantNotificationsPerDay || 50,
    digest: limits.maxDigestEmailsPerDay || 1,
  };
}

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function buildAlertContent(job) {
  if (job.type === 'digest') {
    return {
      subject: 'Daily/Weekly digest',
      body: `Digest summary: ${job.meta || ''}`,
    };
  }
  const event = job.eventId ? db.suspiciousEvents.find((e) => e.id === job.eventId) : null;
  if (!event) {
    return {
      subject: 'High severity alert',
      body: `A high severity alert was triggered. Event: ${job.eventId || ''}`,
    };
  }
  const register = db.registers.find((r) => r.id === event.registerId);
  const location = register ? db.locations.find((l) => l.id === register.locationId) : null;
  const lines = [
    `Type: ${event.type}`,
    `Time: ${event.timestamp}`,
    location ? `Location: ${location.name}` : null,
    register ? `Register: ${register.name}` : null,
    event.confidenceScore !== undefined ? `Confidence: ${Math.round((event.confidenceScore || 0) * 100)}%` : null,
    job.meta ? `Details: ${job.meta}` : null,
  ].filter(Boolean);
  return {
    subject: `High severity alert: ${event.type}`,
    body: lines.join('\n'),
  };
}

async function processNotificationJobs(limit = 20) {
  const jobs = await repos.notifications.getPendingNotificationJobs(limit);
  for (const job of jobs) {
    try {
      const channels = Array.isArray(job.channels) ? job.channels : JSON.parse(job.channels || '[]');
      const prefs = getPrefsForTenant(job.tenantId);
      const activeChannels = channels.filter((ch) => prefs.channels?.[ch]);

      // throttling
      const date = todayString();
      const usage = await repos.notifications.getUsage(job.tenantId, date);
      const limits = getPlanLimits(job.tenantId);
      const isDigest = job.type === 'digest';
      const used = usage ? (isDigest ? usage.digestCount : usage.instantCount) : 0;
      const maxAllowed = isDigest ? limits.digest : limits.instant;
      if (used + 1 > maxAllowed) {
        await repos.notifications.updateNotificationJobStatus(job.id, 'suppressed', 'over limit');
        continue;
      }

      const { subject, body } = buildAlertContent(job);
      let delivered = 0;
      for (const ch of activeChannels) {
        const result = await dispatchNotification({
          tenantId: job.tenantId,
          severity: job.type === 'digest' ? 'info' : 'high',
          channel: ch,
          subject,
          body,
        });
        if (!result?.skipped) {
          delivered += 1;
        }
      }
      if (delivered > 0) {
        await repos.notifications.incrementUsage(job.tenantId, date, { instant: isDigest ? 0 : 1, digest: isDigest ? 1 : 0 });
        await repos.notifications.updateNotificationJobStatus(job.id, 'sent');
      } else {
        await repos.notifications.updateNotificationJobStatus(job.id, 'suppressed', 'no-active-channels');
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[notifications] job failed', job.id, err);
      await repos.notifications.updateNotificationJobStatus(job.id, 'failed', err.message);
    }
  }
}

module.exports = { processNotificationJobs };
