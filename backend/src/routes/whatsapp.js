const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { whatsappReady, getTenantForWebhook, updateMessageStatus, WHATSAPP_VERIFY_TOKEN } = require('../notifications/whatsapp');
const { getPrefsForTenant } = require('../notifications/dispatcher');
const { getPlanForTenant } = require('../utils/tenantPlans');

const router = express.Router();

async function canUseWhatsApp(repos, tenantId) {
  const { capabilities } = await getPlanForTenant(tenantId, { repos });
  return Boolean(capabilities?.canUseWhatsAppAlerts);
}

function ensureTenantAllowed(req, res) {
  const tenantId = req.user.tenantId || null;
  if (!tenantId) {
    res.status(400).json({ success: false, error: { code: 'TENANT_CONTEXT_REQUIRED', message: 'Tenant context required' } });
    return null;
  }
  return tenantId;
}

function deprecatedMessaging(res) {
  return res.status(410).json({
    success: false,
    error: { code: 'WHATSAPP_ALERTS_ONLY', message: 'WhatsApp customer messaging is disabled. WhatsApp is reserved for internal alerts only.' },
  });
}

router.get('/status', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!req.user.tenantId) {
      return res.status(400).json({ success: false, error: { code: 'TENANT_CONTEXT_REQUIRED', message: 'Tenant context required' } });
    }
    const tenantId = req.user.tenantId;
    const prefs = getPrefsForTenant(tenantId);
    const ready = whatsappReady();
    const allowed = await canUseWhatsApp(req.repos, tenantId);
    const messages = await req.repos.whatsappMessages.listByTenantId(tenantId, { direction: 'outgoing' });
    const sorted = (messages || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const last = sorted[0] || null;
    return res.json({
      mode: 'alerts-only',
      allowed,
      providerReady: ready.ready,
      providerError: ready.error || null,
      channelEnabled: allowed && prefs.channels?.whatsapp,
      recipients: prefs.alertDestinations?.whatsapp || [],
      lastAlertAt: last?.createdAt || null,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/messages', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    const tenantId = ensureTenantAllowed(req, res);
    if (!tenantId) return;
    const allowed = await canUseWhatsApp(req.repos, tenantId);
    if (!allowed) {
      return res.status(403).json({ success: false, error: { code: 'WHATSAPP_NOT_ALLOWED', message: 'WhatsApp alerts are only available on Ultra Pro, Vision, and Pro Vision plans.' } });
    }
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const items = await req.repos.whatsappMessages.listByTenantId(tenantId, { direction: 'outgoing' });
    const sorted = (items || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const slice = sorted.slice(offset, offset + limit);
    return res.json({ total: sorted.length, items: slice, nextOffset: offset + slice.length });
  } catch (err) {
    return next(err);
  }
});

router.post('/send', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.get('/menus', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.post('/menus', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.put('/menus/:id', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.delete('/menus/:id', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.post('/menus/:id/items', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.put('/menus/items/:itemId', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.delete('/menus/items/:itemId', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.post('/broadcasts', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.get('/broadcasts', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));
router.get('/broadcasts/:id', requireAuth, requireRole(['business_user', 'super_admin']), (req, res) => deprecatedMessaging(res));

router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const verifyToken = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && verifyToken === WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
});

router.post('/webhook', express.json({ type: '*/*' }), async (req, res) => {
  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    if (!value) return res.status(200).json({ received: true });
    const tenantId = await getTenantForWebhook(value, req.repos);
    if (!tenantId) return res.status(200).json({ received: true });
    const statuses = value.statuses || [];
    for (const s of statuses) {
      await updateMessageStatus({ whatsappMessageId: s.id, status: s.status || 'delivered', repos: req.repos });
    }
    return res.status(200).json({ received: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[whatsapp] webhook error', err);
    return res.status(200).json({ received: true });
  }
});

module.exports = router;
