const { v4: uuid } = require('uuid');
const { db, save } = require('../data/store');
const { logAudit } = require('../utils/audit');

const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_API_KEY;
const WHATSAPP_PHONE_ID = process.env.WHATSAPP_PHONE_ID;
const WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY || 'sentinel_verify';

function normalizePhone(phone) {
  return String(phone || '').replace(/[^\d]/g, '');
}

function whatsappReady() {
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_ID) {
    return { ready: false, error: { code: 'WHATSAPP_NOT_CONFIGURED', message: 'WhatsApp is not configured. Please contact support.' } };
  }
  if (typeof fetch !== 'function') {
    return { ready: false, error: { code: 'WHATSAPP_NOT_CONFIGURED', message: 'Fetch is not available in this environment' } };
  }
  return { ready: true };
}

function formatAlertMessage(subject, body) {
  const headline = subject ? String(subject).trim() : 'Sentinel alert';
  const details = body ? String(body).trim() : 'An alert was triggered.';
  return `[Sentinel Alert] ${headline}${details ? `\n${details}` : ''}`;
}

async function sendWhatsAppAlert({ tenantId, to, subject, body, repos }) {
  const ready = whatsappReady();
  if (!ready.ready) {
    const err = new Error(ready.error.message);
    err.code = ready.error.code;
    throw err;
  }
  const normalizedTo = normalizePhone(to);
  if (!normalizedTo) {
    const err = new Error('Recipient number is required for WhatsApp alerts');
    err.code = 'WHATSAPP_RECIPIENT_REQUIRED';
    throw err;
  }
  const url = `https://graph.facebook.com/v20.0/${WHATSAPP_PHONE_ID}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to: normalizedTo,
    type: 'text',
    text: { body: formatAlertMessage(subject, body) },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error?.message || 'WhatsApp send failed');
    err.code = 'WHATSAPP_SEND_FAILED';
    err.payload = data;
    throw err;
  }
  const messageId = data.messages?.[0]?.id || uuid();
  const now = new Date().toISOString();
  if (repos?.whatsappMessages?.create) {
    await repos.whatsappMessages.create(tenantId, {
      id: uuid(),
      tenantId,
      from: `+${WHATSAPP_PHONE_ID}`,
      to: normalizedTo,
      body: payload.text.body,
      direction: 'outgoing',
      status: 'sent',
      whatsappMessageId: messageId,
      createdAt: now,
      updatedAt: now,
      category: 'alert',
      subject,
    });
  } else {
    db.whatsappMessages.push({
      id: uuid(),
      tenantId,
      from: `+${WHATSAPP_PHONE_ID}`,
      to: normalizedTo,
      body: payload.text.body,
      direction: 'outgoing',
      status: 'sent',
      whatsappMessageId: messageId,
      createdAt: now,
      updatedAt: now,
      category: 'alert',
      subject,
    });
    save();
  }
  logAudit('whatsapp.alert.sent', { tenantId: tenantId || null, meta: { to: normalizedTo, messageId } });
  return { messageId, createdAt: now };
}

async function updateMessageStatus({ whatsappMessageId, status, repos }) {
  if (!whatsappMessageId || !status) return;
  if (repos?.whatsappMessages?.updateStatusByWhatsappId) {
    await repos.whatsappMessages.updateStatusByWhatsappId(whatsappMessageId, status);
    return;
  }
  const existing = (db.whatsappMessages || []).find((m) => m.whatsappMessageId === whatsappMessageId);
  if (existing) {
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
    save();
  }
}

async function getTenantConfigByPhoneId(phoneId, repos) {
  if (!phoneId) return null;
  if (repos?.whatsappConfigs?.getByPhoneNumberId) {
    const cfg = await repos.whatsappConfigs.getByPhoneNumberId(phoneId);
    if (cfg) return cfg;
  }
  const configs = db.whatsappConfigs || [];
  return configs.find((c) => c.phoneNumberId === phoneId) || null;
}

async function getTenantForWebhook(value = {}, repos) {
  const phoneId = value.metadata?.phone_number_id || value.metadata?.phoneNumberId;
  const cfg = phoneId ? await getTenantConfigByPhoneId(phoneId, repos) : null;
  if (cfg) return cfg.tenantId;
  return db.tenants[0]?.id || null;
}

module.exports = {
  normalizePhone,
  whatsappReady,
  sendWhatsAppAlert,
  updateMessageStatus,
  getTenantForWebhook,
  WHATSAPP_VERIFY_TOKEN,
};
