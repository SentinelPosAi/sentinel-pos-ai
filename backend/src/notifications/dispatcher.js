const { v4: uuid } = require('uuid');
const { db, save } = require('../data/store');
const { sendNotification, getProvidersReady } = require('./providers');
const { sendWhatsAppAlert, whatsappReady, normalizePhone } = require('./whatsapp');
const { canUseWhatsAppAlerts } = require('../utils/plans');

function getPrefsForTenant(tenantId) {
  db.notificationPreferences = db.notificationPreferences || [];
  let prefs = db.notificationPreferences.find((p) => p.tenantId === tenantId);
  if (!prefs) {
    prefs = {
      id: uuid(),
      tenantId,
      channels: { email: true, sms: false, whatsapp: false },
      severity: 'medium',
      digestFrequency: 'daily',
      planLimit: null,
      updatedAt: new Date().toISOString(),
      highSeverityAlertsEnabled: true,
      receiveDailyDigest: false,
      receiveWeeklyDigest: false,
      alertDestinations: { whatsapp: [] },
    };
    db.notificationPreferences.push(prefs);
  } else {
    if (!prefs.channels) prefs.channels = { email: true, sms: false, whatsapp: false };
    if (prefs.highSeverityAlertsEnabled === undefined) prefs.highSeverityAlertsEnabled = true;
    if (prefs.receiveDailyDigest === undefined) prefs.receiveDailyDigest = false;
    if (prefs.receiveWeeklyDigest === undefined) prefs.receiveWeeklyDigest = false;
    if (!prefs.severity) prefs.severity = 'medium';
    if (!prefs.alertDestinations) prefs.alertDestinations = { whatsapp: [] };
    if (!Array.isArray(prefs.alertDestinations.whatsapp)) prefs.alertDestinations.whatsapp = [];
  }
  const allowedWhatsApp = canUseWhatsAppAlerts(tenantId);
  if (!allowedWhatsApp && prefs.channels.whatsapp) {
    prefs.channels.whatsapp = false;
  }
  prefs.alertDestinations.whatsapp = sanitizeWhatsappRecipients(prefs.alertDestinations.whatsapp);
  return prefs;
}

function sanitizeWhatsappRecipients(recipients = []) {
  const normalized = (recipients || []).map((r) => normalizePhone(r)).filter(Boolean);
  return Array.from(new Set(normalized));
}

async function dispatchNotification({ tenantId, severity = 'info', channel = 'email', subject, body }) {
  const prefs = getPrefsForTenant(tenantId);
  if (channel === 'whatsapp' && !canUseWhatsAppAlerts(tenantId)) {
    return { skipped: true, reason: 'plan-not-allowed' };
  }
  if (!prefs.channels[channel]) {
    return { skipped: true, reason: 'channel-disabled' };
  }
  const providerStatus = getProvidersReady();
  db.notificationLogs = db.notificationLogs || [];

  if (channel === 'whatsapp') {
    const allowed = canUseWhatsAppAlerts(tenantId);
    if (!allowed) return { skipped: true, reason: 'plan-not-allowed' };
    const ready = whatsappReady();
    const recipients = sanitizeWhatsappRecipients(prefs.alertDestinations?.whatsapp || []);
    if (!recipients.length) return { skipped: true, reason: 'no-recipients' };
    const entries = [];
    for (const to of recipients) {
      let status = 'sent';
      try {
        await sendWhatsAppAlert({ tenantId, to, subject, body });
      } catch (err) {
        status = 'failed';
      }
      const entry = {
        id: uuid(),
        tenantId,
        severity,
        channel,
        subject,
        body,
        providerReady: ready.ready,
        result: status,
        to,
        createdAt: new Date().toISOString(),
      };
      db.notificationLogs.push(entry);
      entries.push(entry);
    }
    if (db.notificationLogs.length > 2000) {
      db.notificationLogs = db.notificationLogs.slice(-2000);
    }
    if (entries.length && Math.random() < 0.5) save();
    return entries[entries.length - 1] || { skipped: true, reason: 'no-recipients' };
  }

  const ready = providerStatus[channel];
  const result = await sendNotification({ channel, to: 'demo@tenant', subject, body });
  const entry = {
    id: uuid(),
    tenantId,
    severity,
    channel,
    subject,
    body,
    providerReady: ready,
    result: result.status,
    createdAt: new Date().toISOString(),
  };
  db.notificationLogs.push(entry);
  if (db.notificationLogs.length > 2000) {
    db.notificationLogs = db.notificationLogs.slice(-2000);
  }
  if (Math.random() < 0.5) save();
  return entry;
}

function recordDigest(tenantId, frequency) {
  db.notificationLogs.push({
    id: uuid(),
    tenantId,
    severity: 'info',
    channel: 'digest',
    subject: `${frequency} digest sent`,
    body: 'Digest placeholder',
    providerReady: true,
    result: 'sent',
    createdAt: new Date().toISOString(),
  });
  if (db.notificationLogs.length > 2000) {
    db.notificationLogs = db.notificationLogs.slice(-2000);
  }
  save();
}

module.exports = { getPrefsForTenant, dispatchNotification, recordDigest };
