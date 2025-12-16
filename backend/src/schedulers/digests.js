let cron;
try {
  // Optional dependency; scheduler disables itself if not installed.
  cron = require('node-cron');
} catch (err) {
  // eslint-disable-next-line no-console
  console.warn('[digests] node-cron not installed; digest scheduler disabled. Install node-cron to enable.');
}
const { repos } = require('../repos');
const { getPrefsForTenant } = require('../notifications/dispatcher');
const { db } = require('../data/store');

function buildDigestSummary(tenantId, days) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const events = (db.suspiciousEvents || []).filter((e) => e.tenantId === tenantId && new Date(e.timestamp) >= cutoff);
  const totalSuspicious = events.length;
  const byRegister = {};
  events.forEach((e) => {
    byRegister[e.registerId] = (byRegister[e.registerId] || 0) + 1;
  });
  const topRegisters = Object.entries(byRegister)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([registerId, count]) => ({ registerId, count }));
  const byType = {};
  events.forEach((e) => {
    byType[e.type] = (byType[e.type] || 0) + 1;
  });
  return { totalSuspicious, topRegisters, byType };
}

async function sendDigest(type) {
  const days = type === 'weekly' ? 7 : 1;
  for (const tenant of db.tenants || []) {
    const prefs = getPrefsForTenant(tenant.id);
    if (type === 'daily' && !prefs.receiveDailyDigest) continue;
    if (type === 'weekly' && !prefs.receiveWeeklyDigest) continue;
    await repos.notifications.enqueueNotificationJob({
      tenantId: tenant.id,
      type: 'digest',
      channels: JSON.stringify(['email']),
      status: 'pending',
      meta: JSON.stringify(buildDigestSummary(tenant.id, days)),
    });
  }
}

function startDigestScheduler() {
  if (!cron) return;
  if (process.env.DIGEST_SCHEDULER_ENABLED !== 'true') return;
  cron.schedule('0 7 * * *', () => sendDigest('daily'));
  cron.schedule('30 7 * * 1', () => sendDigest('weekly'));
}

module.exports = { startDigestScheduler };
