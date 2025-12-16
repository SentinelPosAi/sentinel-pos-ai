// Business routes include plan-gated tenant analytics/notifications with short-lived aggregation caching.
const express = require('express');
const { v4: uuid } = require('uuid');
const { liveEmitter } = require('../data/store');
const { requireAuth, requireRole, requirePermission, optionalAuth } = require('../middleware/auth');
const { requireActiveSubscription } = require('../middleware/subscription');
const { recordClipProcessing } = require('../middleware/metrics');
const { logAudit } = require('../utils/audit');
const { logAuditEventFromRequest, logAccessAudit, auditActions } = require('../services/auditService');
const { createCheckoutSession, stripeReady } = require('../services/stripeService');
const { getPrefsForTenant } = require('../notifications/dispatcher');
const { annotateClip, summarizeRegisterDay, generateSmartSuggestions } = require('../integrations/ai');
const { getClipUrlsForEvent } = require('../storage/clips');
const { getSubscriptionForTenantWithRepos } = require('../utils/subscriptions');
const { normalizePhone } = require('../notifications/whatsapp');
const { resolveCapabilities, normalizeFeatures, getPlanCapabilities } = require('../utils/plans');
const { getPlanForTenant: getPlanForTenantWithRepos } = require('../utils/tenantPlans');
const { repos } = require('../repos');
const { ingestCameraDetection, resolveCamera, testCamera } = require('../services/visionPipeline');
const { ingestPosEvent } = require('../services/posIngestionService');
const { isFfmpegAvailable } = require('../utils/ffmpeg');
const { Readable, pipeline } = require('stream');
const {
  analyzeSuspiciousEvent,
  getLatestAnalysisWithItems,
  listIncidentsForTenant,
  createAndQueueAnalysis,
} = require('../services/analysisService');
const { listAlertsForTenant } = require('../services/alertsService');
const { ok } = require('../utils/apiResponse');
const { logger } = require('../utils/logger');
const { createIncidentNotification } = require('../services/notificationsService');
const { buildTimeline } = require('../services/timelineService');
const { validatePosEvent } = require('../middleware/validatePos');
const {
  validateCameraCreate,
  validateCameraUpdate,
  validateCameraHeartbeat,
  validateCameraDetection,
} = require('../middleware/validateCameras');
const { validateTriggerIncident } = require('../middleware/validateIncidents');


const router = express.Router();
const MAX_EXPORT_DAYS = 90;

function enforceDateRange(from, to, maxDays = MAX_EXPORT_DAYS) {
  if (!from || !to) return { from, to };
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return { from, to };
  const diffDays = Math.abs((end - start) / (1000 * 60 * 60 * 24));
  if (diffDays > maxDays) {
    const limitedEnd = new Date(start.getTime() + maxDays * 24 * 60 * 60 * 1000);
    return { from: start.toISOString(), to: limitedEnd.toISOString() };
  }
  return { from, to };
}

function toCsv(rows = []) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (str.includes('"') || str.includes(',') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = headers.join(',');
  const lines = rows.map((row) => headers.map((h) => escape(row[h])).join(','));
  return [headerLine, ...lines].join('\n');
}

const CAMERA_CAPABILITY_ERROR = {
  code: 'TRIAL_PLAN_CAMERA_DISABLED',
  message: 'Camera linking is disabled on the trial plan. Upgrade your subscription to connect cameras.',
};

const POS_CAPABILITY_ERROR = {
  code: 'TRIAL_PLAN_POS_DISABLED',
  message: 'POS integration is disabled on the trial plan. Upgrade your subscription to connect your POS.',
};

function respondCapabilityError(res, error) {
  return res.status(403).json({ error, code: error.code, message: error.message });
}

async function ensureTenant(req, res) {
  if (!req.user.tenantId) {
    res.status(400).json({ message: 'Tenant context required' });
    return null;
  }
  const tenant = await req.repos.tenants.getById(req.user.tenantId);
  if (!tenant) {
    res.status(404).json({ message: 'Tenant not found' });
    return null;
  }
  return tenant;
}

async function ensureTenantWithRepos(req, res) {
  return ensureTenant(req, res);
}

function isModelMissing(err) {
  return err?.message?.includes('not available in Prisma schema');
}

async function safeListInvoices(reposInstance, tenantId) {
  try {
    return await reposInstance.invoices.listByTenantId(tenantId);
  } catch (err) {
    if (isModelMissing(err)) return [];
    throw err;
  }
}

async function safeCreateInvoice(reposInstance, tenantId, data) {
  try {
    return await reposInstance.invoices.create(tenantId, data);
  } catch (err) {
    if (isModelMissing(err)) return null;
    throw err;
  }
}

function sanitizeWhatsappRecipients(recipients = []) {
  const normalized = (recipients || []).map((r) => normalizePhone(r)).filter(Boolean);
  return Array.from(new Set(normalized));
}

function normalizePlanFeatures(plan) {
  if (!plan) return plan;
  const raw = plan.features;
  let features = [];
  if (Array.isArray(raw)) {
    features = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        features = parsed;
      } else {
        features = String(raw).split(',').map((f) => f.trim()).filter(Boolean);
      }
    } catch (err) {
      features = String(raw).split(',').map((f) => f.trim()).filter(Boolean);
    }
  } else if (raw && typeof raw === 'object') {
    features = Object.values(raw);
  }
  return { ...plan, features };
}

function normalizeNotificationPrefs(pref, tenantId) {
  const channels = pref?.channels || { email: true, sms: false, whatsapp: false };
  const alertDestinations = pref?.alertDestinations || {};
  return {
    id: pref?.id,
    tenantId,
    channels: {
      email: channels.email !== undefined ? Boolean(channels.email) : true,
      sms: channels.sms || false,
      whatsapp: channels.whatsapp || false,
    },
    severity: pref?.severity || 'medium',
    digestFrequency: pref?.digestFrequency || 'daily',
    planLimit: pref?.planLimit || null,
    highSeverityAlertsEnabled: pref?.highSeverityAlertsEnabled !== undefined ? pref.highSeverityAlertsEnabled : true,
    receiveDailyDigest: pref?.receiveDailyDigest !== undefined ? pref.receiveDailyDigest : false,
    receiveWeeklyDigest: pref?.receiveWeeklyDigest !== undefined ? pref.receiveWeeklyDigest : false,
    alertDestinations: { whatsapp: sanitizeWhatsappRecipients(alertDestinations.whatsapp || []) },
    updatedAt: pref?.updatedAt || new Date().toISOString(),
    createdAt: pref?.createdAt || new Date().toISOString(),
  };
}

async function loadCapabilities(reposInstance, tenantId) {
  const planContext = await getPlanForTenantWithRepos(tenantId, { repos: reposInstance }).catch(() => null);
  const capabilities = planContext?.capabilities || getPlanCapabilities(planContext?.plan);
  if (!capabilities && process.env.NODE_ENV === 'development') {
    // eslint-disable-next-line no-console
    console.warn('[plan-capabilities] missing capabilities for tenant', tenantId);
  }
  return capabilities || getPlanCapabilities(null);
}

async function canUseWhatsappForTenant(reposInstance, tenantId) {
  const capabilities = await loadCapabilities(reposInstance, tenantId);
  return Boolean(capabilities.canUseWhatsAppAlerts);
}

async function allowIntegration(req, res, next) {
  try {
    const apiKey = req.headers['x-api-key'];
    if (apiKey) {
      const register = await req.repos.registers.getByApiKey(apiKey);
      if (!register) {
        return res.status(401).json({ message: 'Invalid API key' });
      }
      const location = register.locationId ? await req.repos.locations.getById(register.locationId) : null;
      if (!location) {
        return res.status(401).json({ message: 'Invalid register context' });
      }
      req.user = { id: 'integration', role: 'integration', tenantId: location.tenantId };
      req.registerFromKey = register;
      return next();
    }
    return requireAuth(req, res, next);
  } catch (err) {
    return next(err);
  }
}

async function allowCameraIntegration(req, res, next) {
  try {
    const cameraKey = req.headers['x-camera-key'];
    if (cameraKey) {
      const camera = await req.repos.cameras.getByIngestKey(cameraKey);
      if (!camera) {
        return res.status(401).json({ message: 'Invalid camera key' });
      }
      req.cameraFromKey = camera;
      req.user = { id: 'camera-ingest', role: 'integration', tenantId: camera.tenantId };
      await req.repos.cameraHeartbeats.record(camera.tenantId, camera.id, { status: 'online' });
      await req.repos.cameras.update(camera.tenantId, camera.id, { status: camera.status || 'online' });
      return next();
    }
    return requireAuth(req, res, next);
  } catch (err) {
    return next(err);
  }
}

router.get('/tenant/overview', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { tenantId } = req.user;
    const [events, suspicious, locations, registers, subscription, planContext] = await Promise.all([
      req.repos.posEvents.listByTenantId(tenantId),
      req.repos.suspiciousEvents.listByTenantId(tenantId),
      req.repos.locations.listByTenantId(tenantId),
      req.repos.registers.listByTenantId(tenantId),
      req.repos.subscriptions.getByTenantId(tenantId),
      getPlanForTenantWithRepos(tenantId, { repos: req.repos }).catch(() => ({})),
    ]);
    const caps = planContext?.capabilities || getPlanCapabilities(planContext?.plan);
    const totalSales = events.filter((e) => e.eventType === 'sale').reduce((sum, e) => sum + (e.amount || 0), 0);

    return res.json({
      tenant,
      plan: planContext?.plan || null,
      subscription: planContext?.subscription || subscription,
      capabilities: caps || getPlanCapabilities(null),
      summary: {
        totalSales,
        totalEvents: events.length,
        suspiciousEvents: suspicious.length,
        locations: locations.length,
        registers: registers.length,
        latestSuspicious: suspicious.slice(-5).reverse(),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/locations', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const locations = await req.repos.locations.listByTenantId(tenant.id);
    res.json(locations);
  } catch (err) {
    next(err);
  }
});

router.post('/locations', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    try {
      const capabilities = await loadCapabilities(req.repos, tenant.id);
      const maxLocations = Number.isFinite(Number(capabilities.maxLocations)) ? Number(capabilities.maxLocations) : Infinity;
      if (Number.isFinite(maxLocations)) {
        const existingLocations = await req.repos.locations.listByTenantId(tenant.id);
        if (existingLocations.length >= maxLocations) {
          return res.status(400).json({
            message: `Your current plan allows up to ${maxLocations} location(s). Please upgrade your plan to add more locations.`,
          });
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[locations] maxLocations guard failed', { tenantId: tenant.id, error: err?.message || err });
    }
    const {
      name, address, timezone, isActive = true, planId,
    } = req.body || {};
    if (!name) return res.status(400).json({ message: 'Name is required' });
    const plan = planId ? await req.repos.plans.getById(planId) : await req.repos.plans.getById(tenant.planId);
    if (!plan) return res.status(400).json({ message: 'Valid planId is required for a location' });
    const now = new Date().toISOString();
    const location = await req.repos.locations.create(tenant.id, {
      id: uuid(),
      name,
      address: address || '',
      timezone: timezone || 'UTC',
      isActive,
      planId: plan.id,
      createdAt: now,
      updatedAt: now,
    });
    logAudit('location.create', { tenantId: tenant.id, userId: req.user.id, meta: { locationId: location.id, planId: plan.id } });
    res.status(201).json(location);
  } catch (err) {
    next(err);
  }
});

router.patch('/locations/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const location = await req.repos.locations.getById(req.params.id);
    if (!location || location.tenantId !== tenant.id) {
      return res.status(404).json({ message: 'Location not found' });
    }
    const {
      name, address, timezone, isActive, planId,
    } = req.body || {};
    const updates = {};
    if (name) updates.name = name;
    if (address !== undefined) updates.address = address;
    if (timezone) updates.timezone = timezone;
    if (planId) {
      const plan = await req.repos.plans.getById(planId);
      if (!plan) return res.status(400).json({ message: 'Invalid planId' });
      updates.planId = plan.id;
    }
    if (isActive !== undefined) updates.isActive = isActive;
    updates.updatedAt = new Date().toISOString();
    const updated = await req.repos.locations.update(location.id, updates);
    logAudit('location.update', { tenantId: tenant.id, userId: req.user.id, meta: { locationId: location.id } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete('/locations/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const location = await req.repos.locations.getById(req.params.id);
    if (!location || location.tenantId !== tenant.id) {
      return res.status(404).json({ message: 'Location not found' });
    }
    const locationId = location.id;
    const registers = await req.repos.registers.listByLocationId(locationId);
    const registerIds = registers.map((r) => r.id);
    await req.repos.posEvents.deleteByLocationId(locationId);
    await req.repos.suspiciousEvents.deleteByLocationId(locationId);
    if (registerIds.length) {
      await req.repos.posEvents.deleteByRegisterIds(registerIds);
      await req.repos.suspiciousEvents.deleteByRegisterIds(registerIds);
    }
    await req.repos.registers.deleteByLocationId(locationId);
    await req.repos.locations.delete(locationId);
    logAudit('location.delete', { tenantId: tenant.id, userId: req.user.id, meta: { locationId } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/registers', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const registers = await req.repos.registers.listByTenantId(tenant.id);
    res.json(registers);
  } catch (err) {
    next(err);
  }
});

router.post('/registers', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { locationId, name, status = 'online' } = req.body || {};
    if (!locationId) return res.status(400).json({ message: 'locationId is required' });
    const location = await req.repos.locations.getById(locationId);
    if (!location || location.tenantId !== tenant.id) return res.status(400).json({ message: 'Invalid location' });
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    const maxRegisters = capabilities.maxRegistersPerLocation || Infinity;
    const existingRegisters = await req.repos.registers.listByLocationId(locationId);
    if (existingRegisters.length >= maxRegisters) {
      return res.status(400).json({
        message: `Your current plan allows up to ${maxRegisters} registers at this location. Upgrade your plan or create a new location with its own subscription to add more registers.`,
      });
    }
    const now = new Date().toISOString();
    const register = await req.repos.registers.create(tenant.id, locationId, {
      id: uuid(),
      name: name || 'Register',
      status,
      apiKey: uuid(),
      tenantId: tenant.id,
      createdAt: now,
      updatedAt: now,
    });
    logAudit('register.create', { tenantId: tenant.id, userId: req.user.id, meta: { registerId: register.id } });
    res.status(201).json(register);
  } catch (err) {
    next(err);
  }
});

if (process.env.NODE_ENV !== 'production') {
  router.post('/dev/simulate-pos-traffic', requireAuth, requireRole('business_user'), async (req, res, next) => {
    try {
      const tenant = await ensureTenant(req, res);
      if (!tenant) return;
      const { pattern = 'mixed', count = 50 } = req.body || {};
      const registers = await req.repos.registers.listByTenantId(tenant.id);
      if (!registers.length) {
        return res.status(400).json({ message: 'No registers to simulate for' });
      }
      const total = Number.isFinite(Number(count)) ? Math.max(1, Number(count)) : 50;
      const now = new Date();
      const events = [];
      const cyclingTypes = ['sale', 'refund', 'void', 'no_sale'];
      for (let i = 0; i < total; i += 1) {
        const reg = registers[i % registers.length];
        let eventType;
        if (pattern === 'refund-heavy') {
          eventType = i % 3 === 0 ? 'refund' : 'sale';
        } else {
          eventType = cyclingTypes[i % cyclingTypes.length];
        }
        let amount = 0;
        if (eventType === 'sale') {
          amount = 10 + i;
        } else if (eventType === 'refund') {
          amount = -(5 + i * 0.1);
        } else if (eventType === 'void') {
          amount = -(2 + i * 0.05);
        }
        const result = await ingestPosEvent({
          tenantId: tenant.id,
          rawEvent: {
            registerId: reg.id,
            locationId: reg.locationId,
            eventType,
            amount,
            metadata: { source: 'demo-simulator', pattern },
            timestamp: new Date(now.getTime() - i * 60000).toISOString(),
          },
          repos: req.repos,
          liveEmitter,
        });
        if (result.ok && result.event) {
          events.push(result.event);
        }
      }
      res.json({ created: events.length });
    } catch (err) {
      next(err);
    }
  });
  router.post('/dev/simulate-camera-detections', requireAuth, requireRole('business_user'), async (req, res, next) => {
    try {
      const tenant = await ensureTenant(req, res);
      if (!tenant) return;
      const cameras = await req.repos.cameras.listByTenantId(tenant.id);
      if (!cameras.length) {
        return res.status(400).json({ message: 'Add a camera first to generate demo detections.' });
      }
      const allPosEvents = (await req.repos.posEvents.listByTenantId(tenant.id))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      if (!allPosEvents.length) {
        return res.status(400).json({ message: 'No POS events available. Generate demo POS events first.' });
      }
      const requested = Number.isFinite(Number(req.body?.count)) ? Number(req.body.count) : 3;
      const total = Math.max(1, Math.min(requested, 10));
      const created = [];
      for (let i = 0; i < total; i += 1) {
        const camera = req.body?.cameraId
          ? cameras.find((c) => c.id === req.body.cameraId)
          : cameras[i % cameras.length];
        if (!camera) return res.status(400).json({ message: 'Camera not found for this tenant' });
        const posEvent = allPosEvents[i % allPosEvents.length];
        const baseTs = new Date(posEvent.timestamp || Date.now());
        const jitterMs = Math.floor(Math.random() * 4000) - 1500;
        const detectionTs = new Date(baseTs.getTime() + jitterMs).toISOString();
        try {
          const { event } = await ingestCameraDetection({
            cameraId: camera.id,
            tenantId: tenant.id,
            locationId: camera.locationId,
            registerId: camera.registerId || posEvent.registerId,
            type: req.body?.type || 'demo_detection',
            confidenceScore: req.body?.confidenceScore || 0.74,
            timestamp: detectionTs,
            metadata: { source: 'demo-generator', posEventId: posEvent.id },
            videoClipUrl: req.body?.videoClipUrl,
            thumbnailUrl: req.body?.thumbnailUrl,
          }, { repos: req.repos });
          created.push(event);
        } catch (err) {
          return res.status(400).json({ message: err.message || 'Unable to simulate detections' });
        }
      }
      res.json({
        created: created.length,
        cameraIds: Array.from(new Set(created.map((e) => e.cameraId))),
        alignedPosEvents: allPosEvents.slice(0, total).map((e) => e.id),
      });
    } catch (err) {
      next(err);
    }
  });
}

router.post('/registers/:id/api-key/reset', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const reg = await req.repos.registers.getById(req.params.id);
    if (!reg) return res.status(404).json({ message: 'Register not found' });
    const location = reg.locationId ? await req.repos.locations.getById(reg.locationId) : null;
    const belongsToTenant = reg.tenantId === tenant.id || location?.tenantId === tenant.id;
    if (!belongsToTenant) return res.status(404).json({ message: 'Register not found' });
    const updated = await req.repos.registers.resetApiKey(reg.id);
    logAudit('register.apiKey.reset', { tenantId: tenant.id, userId: req.user.id, meta: { registerId: reg.id } });
    res.json({ apiKey: updated.apiKey });
  } catch (err) {
    next(err);
  }
});

router.patch('/registers/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const register = await req.repos.registers.getById(req.params.id);
    if (!register) return res.status(404).json({ message: 'Register not found' });
    const location = register.locationId ? await req.repos.locations.getById(register.locationId) : null;
    if (!location || location.tenantId !== tenant.id) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    const updates = {};
    if (req.body.name) updates.name = req.body.name;
    if (req.body.status) updates.status = req.body.status;
    if (req.body.locationId) {
      const newLocation = await req.repos.locations.getById(req.body.locationId);
      if (!newLocation || newLocation.tenantId !== tenant.id) return res.status(400).json({ message: 'Invalid location' });
      updates.locationId = newLocation.id;
      updates.tenantId = tenant.id;
    }
    const wantsPosMappingChange = (
      req.body.externalRegisterId !== undefined
      || req.body.externalRegisterLabel !== undefined
      || req.body.externalProvider !== undefined
    );
    if (wantsPosMappingChange && !capabilities.canUsePosIntegration) {
      return respondCapabilityError(res, POS_CAPABILITY_ERROR);
    }
    if (req.body.externalRegisterId !== undefined) updates.externalRegisterId = req.body.externalRegisterId;
    if (req.body.externalRegisterLabel !== undefined) updates.externalRegisterLabel = req.body.externalRegisterLabel;
    if (req.body.externalProvider !== undefined) updates.externalProvider = req.body.externalProvider;
    updates.updatedAt = new Date().toISOString();
    const updated = await req.repos.registers.update(register.id, updates);
    logAudit('register.update', { tenantId: tenant.id, userId: req.user.id, meta: { registerId: register.id } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete('/registers/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const register = await req.repos.registers.getById(req.params.id);
    if (!register) return res.status(404).json({ message: 'Register not found' });
    const location = register.locationId ? await req.repos.locations.getById(register.locationId) : null;
    const registerTenantId = register.tenantId || location?.tenantId || null;
    if ((!location && registerTenantId !== tenant.id) || (location && location.tenantId !== tenant.id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    await req.repos.posEvents.deleteByRegisterId(register.id);
    await req.repos.suspiciousEvents.deleteByRegisterId(register.id);
    await req.repos.registers.delete(register.id);
    logAudit('register.delete', { tenantId: tenant.id, userId: req.user.id, meta: { registerId: register.id } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/cameras', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { locationId } = req.query || {};
    const cameras = locationId
      ? await req.repos.cameras.listByLocationId(tenant.id, locationId)
      : await req.repos.cameras.listByTenantId(tenant.id);
    res.json(cameras);
  } catch (err) {
    next(err);
  }
});

router.get('/pos/integration', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const integ = await req.repos.posIntegrations.getByTenantId(tenant.id);
    res.json(integ || null);
  } catch (err) {
    next(err);
  }
});

router.post('/pos/integration', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    if (!capabilities.canUsePosIntegration) {
      return respondCapabilityError(res, POS_CAPABILITY_ERROR);
    }
    const { provider, status, authType, accessToken, refreshToken, externalStoreId } = req.body || {};
    if (!provider) return res.status(400).json({ message: 'provider required' });
    const normalizedProvider = String(provider).toUpperCase();
    const allowedProviders = new Set(['LOCAL', 'DEMO_LOCAL', 'LOCAL_SENTINEL']);
    if (!allowedProviders.has(normalizedProvider)) {
      return res.status(400).json({ message: 'This POS provider is not supported yet. Use Demo or Local Sentinel connector for now.' });
    }
    const now = new Date().toISOString();
    const integ = await req.repos.posIntegrations.upsert(tenant.id, {
      id: uuid(),
      provider: normalizedProvider,
      status: status || 'NOT_CONNECTED',
      authType: authType || 'API_KEY',
      accessToken: accessToken || null,
      refreshToken: refreshToken || null,
      externalStoreId: externalStoreId || null,
      updatedAt: now,
      createdAt: now,
    });
    logAudit('pos.integration.update', { tenantId: tenant.id, userId: req.user.id, meta: { provider, status: integ.status } });
    res.json(integ);
  } catch (err) {
    next(err);
  }
});

router.post('/pos/integration/:provider/connect', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    if (!capabilities.canUsePosIntegration) {
      return respondCapabilityError(res, POS_CAPABILITY_ERROR);
    }
    const now = new Date().toISOString();
    const provider = req.params.provider.toUpperCase();
    const registersCache = mockRegistersForProvider(provider);
    const integ = await req.repos.posIntegrations.upsert(tenant.id, {
      id: uuid(),
      provider,
      status: 'CONNECTED',
      authType: 'API_KEY',
      accessToken: 'mock-token',
      refreshToken: null,
      externalStoreId: 'mock-store',
      registersCache,
      createdAt: now,
      updatedAt: now,
    });
    logAudit('pos.integration.connect', { tenantId: tenant.id, userId: req.user.id, meta: { provider } });
    res.json(integ);
  } catch (err) {
    next(err);
  }
});

router.get('/pos/registers', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const integ = await req.repos.posIntegrations.getByTenantId(tenant.id);
    const provider = integ?.provider || 'LOCAL';
    const cloudRegs = ['SQUARE', 'SHOPIFY', 'CLOVER'].includes(provider)
      ? (integ?.registersCache?.length ? integ.registersCache : mockRegistersForProvider(provider))
      : [];
    if (integ && cloudRegs.length && !integ.registersCache?.length) {
      await req.repos.posIntegrations.upsert(tenant.id, { ...integ, registersCache: cloudRegs });
    }
    res.json({ provider, status: integ?.status || 'NOT_CONNECTED', registers: cloudRegs });
  } catch (err) {
    next(err);
  }
});

router.post('/cameras', requireAuth, requireRole('business_user'), validateCameraCreate, async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const {
      name,
      label,
      locationId,
      registerId,
      rtspUrl,
      streamUrl,
      ingestKey,
      ingestProtocol,
      status,
      preRollMs,
      postRollMs,
    } = req.body || {};
    if (!locationId) return res.status(400).json({ message: 'locationId is required' });
    if (!name && !label) return res.status(400).json({ message: 'name or label is required' });

    const location = await req.repos.locations.getById(locationId);
    if (!location || location.tenantId !== tenant.id) {
      return res.status(404).json({ message: 'Location not found' });
    }
    if (registerId) {
      const register = await req.repos.registers.getById(registerId);
      if (!register || register.tenantId !== tenant.id) {
        return res.status(404).json({ message: 'Register not found' });
      }
    }
    const camera = await req.repos.cameras.create(tenant.id, {
      locationId,
      registerId: registerId || null,
      name,
      label,
      rtspUrl,
      streamUrl,
      ingestKey,
      ingestProtocol,
      status,
      preRollMs,
      postRollMs,
    });
    logAudit('camera.create', { tenantId: tenant.id, userId: req.user.id, meta: { cameraId: camera.id, locationId } });
    logger.info('Camera created', { tenantId: tenant.id, cameraId: camera.id, locationId });
    res.status(201).json(camera);
  } catch (err) {
    next(err);
  }
});

router.patch('/cameras/:id', requireAuth, requireRole('business_user'), validateCameraUpdate, async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const camera = await req.repos.cameras.getById(tenant.id, req.params.id);
    if (!camera) return res.status(404).json({ message: 'Camera not found' });

    const {
      name,
      label,
      locationId,
      rtspUrl,
      streamUrl,
      ingestKey,
      registerId,
      status,
    } = req.body || {};

    const updates = {};
    if (name !== undefined) updates.name = name;
    if (label !== undefined) updates.label = label;
    if (rtspUrl !== undefined) updates.rtspUrl = rtspUrl;
    if (streamUrl !== undefined) updates.streamUrl = streamUrl;
    if (ingestKey !== undefined) updates.ingestKey = ingestKey;
    if (status !== undefined) updates.status = status;

    let nextLocationId = camera.locationId;
    if (locationId) {
      const location = await req.repos.locations.getById(locationId);
      if (!location || location.tenantId !== tenant.id) {
        return res.status(404).json({ message: 'Location not found' });
      }
      updates.locationId = location.id;
      nextLocationId = location.id;
    }
    if (registerId !== undefined) {
      if (registerId === null) {
        updates.registerId = null;
      } else {
        const register = await req.repos.registers.getById(registerId);
        if (!register || register.tenantId !== tenant.id) {
          return res.status(404).json({ message: 'Register not found' });
        }
        if (nextLocationId && register.locationId !== nextLocationId) {
          return res.status(400).json({ message: 'Register must belong to the target location' });
        }
        updates.registerId = register.id;
      }
    }

    const updated = await req.repos.cameras.update(tenant.id, camera.id, updates);
    logAudit('camera.update', { tenantId: tenant.id, userId: req.user.id, meta: { cameraId: camera.id } });
    logger.info('Camera updated', { tenantId: tenant.id, cameraId: camera.id, changedFields: Object.keys(updates) });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post('/cameras/:id/heartbeat', allowCameraIntegration, validateCameraHeartbeat, async (req, res, next) => {
  try {
    const tenantId = req.user.tenantId;
    const camera = req.cameraFromKey || await req.repos.cameras.getById(tenantId, req.params.id);
    if (!camera || camera.tenantId !== tenantId) return res.status(404).json({ message: 'Camera not found' });
    if (req.cameraFromKey && req.cameraFromKey.id !== camera.id) return res.status(403).json({ message: 'Camera key does not match target camera' });
    const status = req.body.status || camera.status || 'online';
    const lastHeartbeatAt = req.body.lastSeenAt ? new Date(req.body.lastSeenAt).toISOString() : new Date().toISOString();
    await req.repos.cameraHeartbeats.record(tenantId, camera.id, { status, lastSeenAt: lastHeartbeatAt, meta: req.body.meta });
    await req.repos.cameras.update(tenantId, camera.id, { status, lastHeartbeatAt });
    logAudit('camera.heartbeat', { tenantId, userId: req.user.id, meta: { cameraId: camera.id, status } });
    logger.info('Camera heartbeat recorded', { tenantId, cameraId: camera.id, status });
    res.json({ ok: true, status, lastHeartbeatAt });
  } catch (err) {
    next(err);
  }
});

router.post('/cameras/:id/test', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const camera = await req.repos.cameras.getById(tenant.id, req.params.id);
    if (!camera) return res.status(404).json({ message: 'Camera not found' });
    const ffmpegOk = await isFfmpegAvailable();
    if (!ffmpegOk) {
      return res.status(503).json({
        success: false,
        error: { code: 'FFMPEG_NOT_AVAILABLE', message: 'ffmpeg is required for camera tests' },
      });
    }
    const result = await testCamera({ camera, timeoutMs: 8000 });
    const ok = result.status === 'success';
    res.json({
      ok,
      status: result.status,
      message: result.message,
      details: result.details || null,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/camera-mappings', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const mappings = await req.repos.cameraMappings.listByTenantId(tenant.id);
    res.json(mappings);
  } catch (err) {
    next(err);
  }
});

router.post('/camera-mappings', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { cameraId, registerId, registerLabel = '', notes = '' } = req.body || {};
    if (!cameraId || !registerId) return res.status(400).json({ message: 'cameraId and registerId are required' });
    const camera = await req.repos.cameras.getById(tenant.id, cameraId);
    if (!camera) return res.status(404).json({ message: 'Camera not found' });
    const register = await req.repos.registers.getById(registerId);
    if (!register || register.tenantId !== tenant.id) return res.status(404).json({ message: 'Register not found' });
    try {
      const mapping = await req.repos.cameraMappings.upsert(tenant.id, {
        cameraId,
        registerId,
        registerLabel,
        notes,
      });
      logAudit('camera.mapping.create', { tenantId: tenant.id, userId: req.user.id, meta: { cameraId, registerId } });
      res.status(201).json(mapping);
    } catch (err) {
      if (err.code === 'CAMERA_MAPPING_UNIQUE_CONSTRAINT') {
        return res.status(409).json({ message: 'Mapping already exists for this camera and register' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

router.patch('/camera-mappings/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const mapping = await req.repos.cameraMappings.getById(tenant.id, req.params.id);
    if (!mapping) return res.status(404).json({ message: 'Mapping not found' });

    const cameraId = req.body.cameraId || mapping.cameraId;
    const registerId = req.body.registerId || mapping.registerId;
    const registerLabel = req.body.registerLabel !== undefined ? req.body.registerLabel : mapping.registerLabel;
    const notes = req.body.notes !== undefined ? req.body.notes : mapping.notes;

    const camera = await req.repos.cameras.getById(tenant.id, cameraId);
    if (!camera) return res.status(404).json({ message: 'Camera not found' });
    const register = await req.repos.registers.getById(registerId);
    if (!register || register.tenantId !== tenant.id) return res.status(404).json({ message: 'Register not found' });

    try {
      const updated = await req.repos.cameraMappings.upsert(tenant.id, {
        id: mapping.id,
        cameraId,
        registerId,
        registerLabel,
        notes,
      });
      logAudit('camera.mapping.update', { tenantId: tenant.id, userId: req.user.id, meta: { id: mapping.id } });
      res.json(updated);
    } catch (err) {
      if (err.code === 'CAMERA_MAPPING_UNIQUE_CONSTRAINT') {
        return res.status(409).json({ message: 'Mapping already exists for this camera and register' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

router.delete('/camera-mappings/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const mapping = await req.repos.cameraMappings.getById(tenant.id, req.params.id);
    if (!mapping) return res.status(404).json({ message: 'Mapping not found' });
    await req.repos.cameraMappings.deleteById(tenant.id, mapping.id);
    logAudit('camera.mapping.delete', { tenantId: tenant.id, userId: req.user.id, meta: { id: mapping.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/mapping/registers-and-cameras', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const [registers, cameras, mappings] = await Promise.all([
      req.repos.registers.listByTenantId(tenant.id),
      req.repos.cameras.listByTenantId(tenant.id),
      req.repos.cameraMappings.listByTenantId(tenant.id),
    ]);
    res.json({ registers, cameras, mappings });
  } catch (err) {
    next(err);
  }
});

router.post('/cameras/:id/detections', allowCameraIntegration, validateCameraDetection, async (req, res, next) => {
  try {
    const tenantId = req.user.tenantId;
    const camera = req.cameraFromKey || await req.repos.cameras.getById(tenantId, req.params.id);
    if (!camera || camera.tenantId !== tenantId) return res.status(404).json({ message: 'Camera not found' });
    if (req.cameraFromKey && req.cameraFromKey.id !== camera.id) return res.status(403).json({ message: 'Camera key does not match target camera' });

    const {
      timestamp,
      type,
      label,
      confidence,
      payload,
      metadata,
      posEventId,
      suspiciousEventId,
    } = req.body || {};
    if (!timestamp) return res.status(400).json({ message: 'timestamp is required' });
    if (!type && !label) return res.status(400).json({ message: 'type or label is required' });
    const tsDate = new Date(timestamp);
    if (Number.isNaN(tsDate.getTime())) return res.status(400).json({ message: 'timestamp is invalid' });

    const detection = await req.repos.cameraDetections.create(tenantId, {
      cameraId: camera.id,
      timestamp: tsDate,
      type: type || label,
      label: label || type,
      confidence: confidence ?? req.body?.confidenceScore ?? null,
      payload: payload || metadata || null,
      posEventId: posEventId || null,
      suspiciousEventId: suspiciousEventId || null,
    });
    logger.info('Camera detection ingested', {
      tenantId,
      cameraId: camera.id,
      label: label || type,
      confidence: confidence ?? req.body?.confidenceScore ?? null,
    });
    res.status(201).json(detection);
  } catch (err) {
    return next(err);
  }
});

router.get('/cashiers', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cashiers = await req.repos.cashiers.listByTenantId(tenant.id);
    res.json(cashiers);
  } catch (err) {
    next(err);
  }
});

router.post('/cashiers', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { name, employeeId, assignedRegisters = [] } = req.body || {};
    if (!name) return res.status(400).json({ message: 'Name is required' });
    const now = new Date().toISOString();
    const cashier = await req.repos.cashiers.create(tenant.id, {
      id: uuid(),
      tenantId: tenant.id,
      name,
      employeeId: employeeId || '',
      assignedRegisters,
      createdAt: now,
    });
    res.status(201).json(cashier);
  } catch (err) {
    next(err);
  }
});

router.get('/alert-rules', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const rules = await req.repos.alertRules.listByTenantId(tenant.id);
    res.json(rules);
  } catch (err) {
    next(err);
  }
});

router.get('/alerts', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const limit = req.query.limit ? Math.min(200, Math.max(1, parseInt(req.query.limit, 10))) : 100;
    const offset = req.query.offset ? Math.max(0, parseInt(req.query.offset, 10)) : 0;
    const alerts = await listAlertsForTenant({ tenantId: tenant.id, repos: req.repos, limit, offset });
    logAudit('alerts.list', { tenantId: tenant.id, userId: req.user.id, meta: { count: alerts.length } });
    await logAccessAudit(req, {
      action: auditActions.ALERTS_VIEWED,
      tenantId: tenant.id,
      entityType: 'alert',
      metadata: { count: alerts.length, offset, limit },
    });
    res.json(alerts);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/export/alerts', requireAuth, requireRole('business_user'), requirePermission('canExportData'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { format = 'csv' } = req.query;
    const { from, to } = enforceDateRange(req.query.from, req.query.to, MAX_EXPORT_DAYS);
    const alerts = await listAlertsForTenant({
      tenantId: tenant.id,
      repos: req.repos,
      limit: 1000,
      offset: 0,
      from,
      to,
      severity: req.query.severity,
    });
    await logAccessAudit(req, {
      action: auditActions.EXPORT_REQUESTED,
      tenantId: tenant.id,
      entityType: 'alert',
      metadata: { format, count: alerts.length },
    });
    const rows = (alerts || []).map((a) => ({
      id: a.id,
      ruleId: a.ruleId || a.alertRuleId || null,
      type: a.type || a.alertType || null,
      severity: a.severity || null,
      message: a.message || a.body || '',
      createdAt: a.createdAt || a.timestamp,
    }));
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="alerts.json"');
      await logAccessAudit(req, {
        action: auditActions.EXPORT_COMPLETED,
        tenantId: tenant.id,
        entityType: 'alert',
        metadata: { format, rows: rows.length },
      });
      return res.json(rows);
    }
    const csv = toCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="alerts.csv"');
    await logAccessAudit(req, {
      action: auditActions.EXPORT_COMPLETED,
      tenantId: tenant.id,
      entityType: 'alert',
      metadata: { format: 'csv', rows: rows.length },
    });
    return res.send(csv);
  } catch (err) {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_FAILED,
      tenantId: req.user?.tenantId || null,
      entityType: 'alert',
      metadata: { error: err?.message?.slice(0, 200) || 'export failed' },
    });
    next(err);
  }
});

router.post('/alert-rules', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { type, threshold = 1, channels = ['email'], isActive = true, severity = 'medium' } = req.body || {};
    if (!type) return res.status(400).json({ message: 'Type required' });
    const rule = await req.repos.alertRules.create(tenant.id, {
      id: uuid(),
      tenantId: tenant.id,
      type,
      threshold,
      channels,
      isActive,
      severity,
      createdAt: new Date().toISOString(),
    });
    logAudit('alert.create', { tenantId: tenant.id, userId: req.user.id, meta: { alertId: rule.id, type } });
    res.status(201).json(rule);
  } catch (err) {
    next(err);
  }
});

router.patch('/alert-rules/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const rules = await req.repos.alertRules.listByTenantId(tenant.id);
    const rule = rules.find((r) => r.id === req.params.id);
    if (!rule) return res.status(404).json({ message: 'Alert not found' });
    const { type, threshold, channels, isActive, severity } = req.body || {};
    const updates = {};
    if (type) updates.type = type;
    if (threshold !== undefined) updates.threshold = threshold;
    if (channels) updates.channels = Array.isArray(channels) ? channels : String(channels).split(',').map((c) => c.trim());
    if (isActive !== undefined) updates.isActive = Boolean(isActive);
    if (severity) updates.severity = severity;
    const updated = await req.repos.alertRules.update(rule.id, updates);
    logAudit('alert.update', { tenantId: tenant.id, userId: req.user.id, meta: { alertId: rule.id } });
    res.json(updated || { ...rule, ...updates });
  } catch (err) {
    next(err);
  }
});

router.delete('/alert-rules/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const rules = await req.repos.alertRules.listByTenantId(tenant.id);
    const exists = rules.find((r) => r.id === req.params.id);
    if (!exists) return res.status(404).json({ message: 'Alert not found' });
    await req.repos.alertRules.delete(req.params.id);
    logAudit('alert.delete', { tenantId: tenant.id, userId: req.user.id, meta: { alertId: req.params.id } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/events', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { type, locationId, registerId, from, to, search } = req.query;
    const events = await req.repos.posEvents.listByTenantId(tenant.id, { type, locationId, registerId, from, to });
    const filtered = events.filter((event) => {
      if (search && !JSON.stringify(event.metadata || {}).toLowerCase().includes(String(search).toLowerCase())) {
        return false;
      }
      return true;
    });
    res.json(filtered.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
  } catch (err) {
    next(err);
  }
});

router.post('/pos-events', allowIntegration, validatePosEvent, async (req, res, next) => {
  try {
    const tenantId = req.user.tenantId || req.registerFromKey?.tenantId;
    if (!tenantId) return res.status(400).json({ message: 'tenantId required' });
    logger.info('POS ingest received', {
      tenantId,
      eventType: req.body.eventType,
      registerId: req.body.registerId || req.registerFromKey?.id || null,
    });
    const result = await ingestPosEvent({
      tenantId,
      rawEvent: req.body,
      repos: req.repos,
      registerFromKey: req.registerFromKey,
      liveEmitter,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ message: result.errors?.join('; ') || 'Invalid POS event' });
    }
    logger.info('POS event ingested', {
      tenantId,
      eventType: req.body.eventType,
      registerId: req.body.registerId || req.registerFromKey?.id || null,
      duplicated: Boolean(result.duplicated),
    });
    return res.status(result.duplicated ? 200 : 201).json(result.event);
  } catch (err) {
    next(err);
  }
});

router.post('/connectors/local/pos-events', validatePosEvent, async (req, res, next) => {
  try {
    const registerKey = req.headers['x-register-key'];
    if (!registerKey) return res.status(401).json({ message: 'Register API key required in X-Register-Key header' });
    const register = await req.repos.registers.getByApiKey(registerKey);
    if (!register) return res.status(401).json({ message: 'Invalid register API key' });
    const location = register.locationId ? await req.repos.locations.getById(register.locationId) : null;
    const tenantId = location?.tenantId || register.tenantId;
    if (!tenantId) return res.status(400).json({ message: 'Unable to resolve tenant from register' });
    const result = await ingestPosEvent({
      tenantId,
      rawEvent: req.body,
      repos: req.repos,
      registerFromKey: register,
      liveEmitter,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ message: result.errors?.join('; ') || 'Invalid POS event' });
    }
    logger.info('POS event ingested (local connector)', {
      tenantId,
      eventType: req.body.eventType,
      registerId: register.id,
      duplicated: Boolean(result.duplicated),
    });
    return res.json({ status: 'accepted', eventId: result.event.id });
  } catch (err) {
    next(err);
  }
});

router.post('/tenants/:tenantId/pos/events', requireAuth, requireRole('business_user'), validatePosEvent, async (req, res, next) => {
  try {
    const tenantId = req.params.tenantId;
    if (!tenantId || (req.user.tenantId && req.user.tenantId !== tenantId && req.user.role !== 'super_admin')) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const result = await ingestPosEvent({
      tenantId,
      rawEvent: req.body,
      repos: req.repos,
      liveEmitter,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ message: result.errors?.join('; ') || 'Invalid POS event' });
    }
    logger.info('POS event ingested (tenant scoped)', {
      tenantId,
      eventType: req.body.eventType,
      registerId: req.body.registerId || null,
      duplicated: Boolean(result.duplicated),
    });
    return res.status(result.duplicated ? 200 : 201).json({ status: 'accepted', eventId: result.event.id, event: result.event });
  } catch (err) {
    next(err);
  }
});

router.get('/suspicious-events', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const {
      status, type, from, to, cameraId, registerId,
    } = req.query;
    const [events, posIntegration, registers, locations, cameras] = await Promise.all([
      req.repos.suspiciousEvents.listByTenantId(tenant.id, {
        status, type, registerId, cameraId, from, to,
      }),
      req.repos.posIntegrations.getByTenantId(tenant.id),
      req.repos.registers.listByTenantId(tenant.id),
      req.repos.locations.listByTenantId(tenant.id),
      req.repos.cameras.listByTenantId(tenant.id),
    ]);
    const filtered = events.map((event) => {
      const register = registers.find((r) => r.id === event.registerId) || null;
      const location = register ? locations.find((l) => l.id === register.locationId) : null;
      const camera = event.cameraId ? cameras.find((c) => c.id === event.cameraId) : null;
      return {
        ...event,
        registerName: register ? register.name : null,
        locationName: location ? location.name : null,
        cameraName: camera ? camera.name : null,
        posProvider: event.posProvider || posIntegration?.provider || null,
        posRegisterLabel: event.posRegisterLabel || register?.externalRegisterLabel || null,
        posRegisterId: event.posRegisterId || register?.externalRegisterId || null,
      };
    });
    res.json(filtered.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
  } catch (err) {
    next(err);
  }
});

router.post('/suspicious-events', allowIntegration, async (req, res, next) => {
  try {
    const tenantId = req.user.tenantId || req.body.tenantId;
    if (!tenantId) return res.status(400).json({ message: 'tenantId required' });
    const tenant = await req.repos.tenants.getById(tenantId);
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const registerId = req.body.registerId || req.registerFromKey?.id;
    const register = registerId ? await req.repos.registers.getById(registerId) : null;
    const locationId = req.body.locationId || register?.locationId || null;
    const {
      cashierId, posEventId, type, confidenceScore = 0, videoClipUrl = '', thumbnailUrl = '', timestamp, cameraId,
    } = req.body || {};
    const camera = cameraId ? await resolveCamera(cameraId, req.repos) : null;
    if (camera && camera.tenantId !== tenantId) {
      return res.status(403).json({ message: 'Camera does not belong to this tenant' });
    }
    const resolvedRegisterId = registerId || camera?.registerId;
    const resolvedLocationId = locationId || camera?.locationId;
    if (!resolvedLocationId || !resolvedRegisterId || !type) {
      return res.status(400).json({ message: 'locationId, registerId, and type are required' });
    }
    if (cameraId) {
      try {
        const { event } = await ingestCameraDetection({
          cameraId,
          tenantId,
          locationId: resolvedLocationId,
          registerId: resolvedRegisterId,
          type,
          confidenceScore,
          timestamp,
          metadata: req.body.metadata || {},
          videoClipUrl,
          thumbnailUrl,
          clipDurationSeconds: req.body.clipDurationSeconds,
          clipPreRollMs: req.body.clipPreRollMs,
          clipPostRollMs: req.body.clipPostRollMs,
        }, { repos: req.repos });
        return res.status(201).json(event);
      } catch (err) {
        return res.status(400).json({ message: err.message || 'Unable to ingest suspicious event' });
      }
    }
    const event = await req.repos.suspiciousEvents.create(tenantId, {
      id: uuid(),
      tenantId,
      locationId: resolvedLocationId,
      registerId: resolvedRegisterId,
      cashierId: cashierId || null,
      posEventId: posEventId || null,
      type,
      confidenceScore,
      videoClipUrl,
      thumbnailUrl,
      timestamp: timestamp || new Date().toISOString(),
      status: 'new',
    });
    if (timestamp) {
      const processingMs = Date.now() - new Date(timestamp).getTime();
      await req.repos.suspiciousEvents.update(event.id, { processingMs });
      recordClipProcessing(tenantId, processingMs);
      event.processingMs = processingMs;
    }
    liveEmitter.emit(`suspicious:${tenantId}`, event);
    const tenantRules = await req.repos.alertRules.listByTenantId(tenantId);
    const matchingRules = tenantRules.filter((r) => r.tenantId === tenantId && r.isActive !== false && r.type === type);
    const prefs = getPrefsForTenant(tenantId);
    const canUseWhatsapp = await canUseWhatsappForTenant(req.repos, tenantId);
    matchingRules.forEach((rule) => {
      if (rule.severity === 'high' && prefs.highSeverityAlertsEnabled !== false) {
        const channels = ['email'];
        if (canUseWhatsapp && prefs.channels?.whatsapp) {
          channels.push('whatsapp');
        }
        repos.notifications.enqueueNotificationJob({
          tenantId,
          alertRuleId: rule.id,
          eventId: event.id,
          type: 'high_severity_alert',
          channels: JSON.stringify(channels),
        }).catch(() => {});
      }
    });
    try {
      await createAndQueueAnalysis({
        tenantId,
        sourceType: 'POS_EVENT',
        sourceId: event.id,
        videoUrl: event.videoClipUrl || null,
        metadata: {
          registerId: event.registerId,
          cashierId: event.cashierId,
          posEventId: event.posEventId,
          locationId: event.locationId,
          type: event.type,
        },
        repos: req.repos,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[incidents] failed to queue analysis', err?.message || err);
    }
    return res.status(201).json(event);
  } catch (err) {
    next(err);
  }
});

router.patch('/suspicious-events/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const event = await req.repos.suspiciousEvents.getById(req.params.id);
    if (!event || event.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });
    const updates = {};
    if (req.body.status) updates.status = req.body.status;
    if (req.body.notes !== undefined) updates.notes = req.body.notes;
    const updated = await req.repos.suspiciousEvents.update(event.id, updates);
    logAudit('suspicious.update', { tenantId: tenant.id, userId: req.user.id, meta: { id: event.id, status: updated?.status || updates.status } });
    res.json(updated || { ...event, ...updates });
  } catch (err) {
    next(err);
  }
});

router.get(['/suspicious-events/:id/analysis', '/suspicious/:id/analysis'], requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const result = await getLatestAnalysisWithItems(req.params.id, tenant.id, { repos: req.repos });
    if (!result) return res.status(404).json({ message: 'No analysis found for this event' });
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(['/suspicious-events/:id/analyze', '/suspicious/:id/analyze'], requireAuth, requireRole('business_user'), async (req, res) => {
  const tenant = await ensureTenant(req, res);
  if (!tenant) return;
  try {
    const analyzeCapabilities = await loadCapabilities(req.repos, tenant.id);
    if (!analyzeCapabilities?.canUseAnalyze) {
      return res.status(403).json({
        message: 'Analyze is not available on your current plan. Please upgrade to enable this feature.',
      });
    }
  } catch (err) {
    // Fail-safe: log but allow Analyze to proceed to avoid breaking existing tenants.
    // eslint-disable-next-line no-console
    console.error('[analyze] failed to fetch capabilities', { tenantId: tenant.id, error: err?.message || err });
  }
  try {
    const force = req.body?.forceReanalyze || req.query.forceReanalyze === 'true';
    const result = await analyzeSuspiciousEvent(req.params.id, {
      tenantId: tenant.id,
      forceReanalyze: Boolean(force),
      triggeredByUserId: req.user.id,
      repos: req.repos,
    });
    logAudit('suspicious.analyze', { tenantId: tenant.id, userId: req.user.id, meta: { id: req.params.id, force } });
    return res.json(result);
  } catch (err) {
    const msg = err.message || 'Unable to analyze event';
    const status = msg === 'Suspicious event not found' ? 404 : msg === 'Forbidden' ? 403 : 400;
    return res.status(status).json({ message: msg });
  }
});

router.get('/clips', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
  const tenant = await ensureTenant(req, res);
  if (!tenant) return;
  const { status, type, from, to, registerId, cameraId } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(5, parseInt(req.query.limit, 10) || 20));
  const [clips, posIntegration, registers, locations, cameras] = await Promise.all([
    req.repos.suspiciousEvents.listByTenantId(tenant.id, {
      status, type, registerId, cameraId, from, to,
    }),
    req.repos.posIntegrations.getByTenantId(tenant.id),
    req.repos.registers.listByTenantId(tenant.id),
    req.repos.locations.listByTenantId(tenant.id),
    req.repos.cameras.listByTenantId(tenant.id),
  ]);
  const all = clips.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const start = (page - 1) * pageSize;
  const items = all.slice(start, start + pageSize).map((clip) => {
    const register = registers.find((r) => r.id === clip.registerId) || null;
    const location = register ? locations.find((l) => l.id === register.locationId) : null;
    const camera = clip.cameraId ? cameras.find((c) => c.id === clip.cameraId) : null;
    return {
      ...clip,
      registerName: register ? register.name : 'Unknown register',
      locationName: location ? location.name : 'Unknown location',
      cameraName: camera ? camera.name : null,
      posProvider: clip.posProvider || posIntegration?.provider || null,
      posRegisterLabel: clip.posRegisterLabel || register?.externalRegisterLabel || null,
      posRegisterId: clip.posRegisterId || register?.externalRegisterId || null,
      hasVideo: Boolean(clip.videoClipUrl || clip.clipStorageKey),
      hasThumbnail: Boolean(clip.thumbnailUrl || clip.thumbnailStorageKey),
    };
  });
  logAudit('clips.view', { tenantId: tenant.id, userId: req.user.id, meta: { count: items.length } });
  res.json({
    items,
    page,
    pageSize,
    total: all.length,
    hasMore: start + items.length < all.length,
    nextPage: start + items.length < all.length ? page + 1 : null,
  });
  } catch (err) {
    next(err);
  }
});

// Fetch single clip by id (same shape as list items). Additive, preserves existing routes.
router.get('/clips/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const clip = await req.repos.suspiciousEvents.getById(req.params.id);
    if (!clip || clip.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });

    const [posIntegration, registers, locations, cameras] = await Promise.all([
      req.repos.posIntegrations.getByTenantId(tenant.id),
      req.repos.registers.listByTenantId(tenant.id),
      req.repos.locations.listByTenantId(tenant.id),
      req.repos.cameras.listByTenantId(tenant.id),
    ]);
    const register = registers.find((r) => r.id === clip.registerId) || null;
    const location = register ? locations.find((l) => l.id === register.locationId) : null;
    const camera = clip.cameraId ? cameras.find((c) => c.id === clip.cameraId) : null;
    const mapped = {
      ...clip,
      registerName: register ? register.name : 'Unknown register',
      locationName: location ? location.name : 'Unknown location',
      cameraName: camera ? camera.name : null,
      posProvider: clip.posProvider || posIntegration?.provider || null,
      posRegisterLabel: clip.posRegisterLabel || register?.externalRegisterLabel || null,
      posRegisterId: clip.posRegisterId || register?.externalRegisterId || null,
      hasVideo: Boolean(clip.videoClipUrl || clip.clipStorageKey),
      hasThumbnail: Boolean(clip.thumbnailUrl || clip.thumbnailStorageKey),
    };
    logAudit('clips.view_single', { tenantId: tenant.id, userId: req.user.id, meta: { clipId: clip.id } });
    return res.json(mapped);
  } catch (err) {
    next(err);
  }
});

router.get('/clips/:id/url', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const clip = await req.repos.suspiciousEvents.getById(req.params.id);
    if (!clip || clip.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });
    const urls = await getClipUrlsForEvent(clip);
    if (process.env.DEBUG_CLIP_URLS === '1') {
      const resolvedUrl = urls?.videoUrl || null;
      const isDropbox = Boolean((resolvedUrl || '').includes('dropbox.com'));
      const hasRaw1 = resolvedUrl ? /[?&]raw=1\b/.test(resolvedUrl) : false;
      logger.info('[clip:url]', {
        clipId: clip.id,
        tenantId: tenant.id,
        resolvedUrlPreview: resolvedUrl ? resolvedUrl.slice(0, 120) : null,
        isDropbox,
        hasRaw1,
      });
    }
    res.json(urls);
  } catch (err) {
    next(err);
  }
});

router.get('/clips/:id/stream', optionalAuth, async (req, res, next) => {
  try {
    const clipId = req.params.id;
    const isDemoRequest = process.env.NODE_ENV !== 'production'
      && clipId
      && clipId.startsWith('clip-demo-');
    let clip = null;
    let tenant = null;

    if (req.user) {
      if (req.user.role !== 'business_user') {
        return res.status(403).json({ error: 'FORBIDDEN', message: 'Authorization required' });
      }
      tenant = await ensureTenant(req, res);
      if (!tenant) return;
      clip = await req.repos.suspiciousEvents.getById(clipId);
      if (!clip || clip.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });
    } else {
      if (!isDemoRequest) {
        return res.status(401).json({ error: 'AUTH_TOKEN_MISSING', message: 'Authorization required' });
      }
      clip = await req.repos.suspiciousEvents.getById(clipId);
      if (!clip || clip.tenantId !== 'tenant-demo') {
        return res.status(401).json({ error: 'AUTH_TOKEN_MISSING', message: 'Authorization required' });
      }
      tenant = { id: clip.tenantId };
    }

    const urls = await getClipUrlsForEvent(clip);
    const targetUrl = urls?.videoUrl || null;
    if (!targetUrl) {
      return res.status(404).json({ error: 'CLIP_NOT_FOUND', message: 'Clip URL unavailable' });
    }

    if (typeof targetUrl === 'string' && targetUrl.startsWith('/api/storage/demo/')) {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, targetUrl);
    }

    const requestRange = req.headers.range || null;
    const upstreamHeaders = {};
    if (requestRange) {
      upstreamHeaders.Range = requestRange;
    }

    let upstream;
    try {
      upstream = await fetch(targetUrl, { headers: upstreamHeaders });
    } catch (err) {
      return res.status(502).json({
        success: false,
        error: { code: 'CLIP_STREAM_FAILED', message: err.message || 'Upstream request failed' },
      });
    }

    const status = upstream.status;
    if (status !== 200 && status !== 206) {
      let message = upstream.statusText || 'Upstream error';
      try {
        message = (await upstream.text()) || message;
      } catch (err) {
        /* ignore */
      }
      return res.status(502).json({
        success: false,
        error: { code: 'CLIP_STREAM_FAILED', message: message?.slice?.(0, 300) || message },
      });
    }

    const contentType = upstream.headers.get('content-type') || 'video/mp4';
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    const effectiveStatus = requestRange && contentRange ? 206 : status;

    res.status(effectiveStatus);
    res.setHeader('Content-Type', contentType || 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (process.env.DEBUG_CLIP_URLS === '1') {
      const isDropbox = Boolean((targetUrl || '').includes('dropbox.com'));
      const hasRaw1 = targetUrl ? /[?&]raw=1\b/.test(targetUrl) : false;
      const originalUrl = clip.clipStorageKey || clip.videoClipUrl || null;
      logger.info('[clip:stream]', {
        clipId: clip.id,
        tenantId: tenant?.id || null,
        resolvedUrlPreview: targetUrl.slice(0, 120),
        isDropbox,
        hasRaw1,
        status: effectiveStatus,
        upstreamStatus: status,
        range: requestRange,
        upstreamContentType: contentType || null,
        upstreamContentRange: contentRange || null,
        upstreamContentLength: contentLength || null,
        originalUrl,
        normalizedUrl: targetUrl,
      });
    }

    const bodyStream = upstream.body ? Readable.fromWeb(upstream.body) : null;
    if (!bodyStream) {
      return res.status(502).json({
        success: false,
        error: { code: 'CLIP_STREAM_FAILED', message: 'Upstream response missing body' },
      });
    }

    pipeline(bodyStream, res, (err) => {
      if (err && !res.headersSent) {
        res.status(502).json({ success: false, error: { code: 'CLIP_STREAM_FAILED', message: err.message } });
      }
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/clips/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const clip = await req.repos.suspiciousEvents.getById(req.params.id);
    if (!clip || clip.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });
    const updates = {};
    if (req.body.status) updates.status = req.body.status;
    if (req.body.notes !== undefined) updates.notes = req.body.notes;
    const updated = await req.repos.suspiciousEvents.update(clip.id, updates);
    logAudit('clips.update', { tenantId: tenant.id, userId: req.user.id, meta: { clipId: clip.id, status: updated?.status || updates.status } });
    res.json(updated || { ...clip, ...updates });
  } catch (err) {
    next(err);
  }
});

router.post('/clips/:id/ai-annotate', requireAuth, requireRole('business_user'), requireActiveSubscription, async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const clip = await req.repos.suspiciousEvents.getById(req.params.id);
    if (!clip || clip.tenantId !== tenant.id) return res.status(404).json({ message: 'Not found' });
    const result = await annotateClip(clip);
    const updates = {
      aiLabels: result.labels || [],
      aiSummary: result.summary || '',
      aiDemo: result.demoOnly || false,
      aiLastUpdatedAt: new Date().toISOString(),
    };
    const updatedClip = await req.repos.suspiciousEvents.update(clip.id, updates);
    logAudit('ai.clip.annotate', { tenantId: tenant.id, userId: req.user.id, meta: { clipId: clip.id, demo: updates.aiDemo } });
    res.json({ clip: updatedClip || { ...clip, ...updates } });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[ai] annotate failed', err);
    next(err);
  }
});

const INCIDENT_STATUSES = ['NEW', 'IN_REVIEW', 'RESOLVED', 'ESCALATED'];

function formatIncidentForResponse(i, planContext = null) {
  const start = i.startOffsetSec ?? i.startOffsetSeconds ?? null;
  const end = i.endOffsetSec ?? i.endOffsetSeconds ?? null;
  const { decideNotification } = require('../services/notificationPolicy'); // lazy load to avoid cycles
  const notificationDecision = decideNotification({ incident: i, plan: planContext });
  return {
    id: i.id,
    analysisId: i.aiAnalysisId,
    clipId: i.suspiciousEventId || i.clipId || null,
    suspiciousEventId: i.suspiciousEventId || null,
    cameraId: i.cameraId || null,
    cameraName: i.cameraName || null,
    locationName: i.locationName || null,
    occurredAt: i.eventTimestamp || i.createdAt || null,
    incidentStartSeconds: start,
    incidentEndSeconds: end,
    summary: i.label || i.description || i.behaviorLabel || i.behaviorType || 'AI incident',
    riskLevel: i.riskLevel || i.riskCategory || null,
    riskCategory: i.riskCategory || null,
    riskScore: i.riskScore || null,
    behaviorType: i.behaviorType || null,
    status: i.status || 'NEW',
    evidence: i.evidence || null,
    notificationDecision,
    metadata: {
      registerName: i.registerName || null,
      posEventId: i.posEventId || null,
      notes: i.notes || null,
      quality: i.evidence?.quality || i.quality || null,
    },
  };
}

async function ensureIncidentsAccess(tenantId, req) {
  // Incidents are base-access: always allowed for authenticated, scoped tenants.
  const planContext = await getPlanForTenantWithRepos(tenantId, { repos: req.repos }).catch(() => ({}));
  return { allowed: true, planContext };
}

async function listIncidentsHandler(req, res, next) {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const access = await ensureIncidentsAccess(tenant.id, req);
    const {
      riskLevel,
      behaviorType,
      registerId,
      cameraId,
      locationId,
      from,
      to,
      status,
      page,
      limit: limitParam,
    } = req.query || {};
    const limit = limitParam ? Math.min(200, Math.max(1, parseInt(limitParam, 10))) : 50;
    const pageNum = Math.max(1, parseInt(page || '1', 10));
    const offset = (pageNum - 1) * limit;
    const items = await listIncidentsForTenant({
      tenantId: tenant.id,
      filters: {
        riskCategory: riskLevel || undefined,
        behaviorType: behaviorType || undefined,
        registerId: registerId || undefined,
        cameraId: cameraId || undefined,
        locationId: locationId || undefined,
        from: from || undefined,
        to: to || undefined,
        status: status || undefined,
      },
      repos: req.repos,
    });
    const paged = items.slice(offset, offset + limit);
    logger.debug('Incidents list requested', {
      tenantId: tenant.id,
      riskLevel: riskLevel || undefined,
      behaviorType: behaviorType || undefined,
    });
    logAudit('incidents.list', { tenantId: tenant.id, userId: req.user.id, meta: { count: paged.length } });
    await logAccessAudit(req, {
      action: auditActions.INCIDENTS_VIEWED,
      tenantId: tenant.id,
      entityType: 'incident',
      metadata: { count: paged.length, total: items.length, page: pageNum },
    });
    return res.json({
      items: paged.map((item) => formatIncidentForResponse(item, access.planContext)),
      total: items.length,
      page: pageNum,
      hasMore: offset + paged.length < items.length,
    });
  } catch (err) {
    next(err);
  }
}

// Tenant incidents: central list of AI-detected incidents/snippets with clip + timestamp context.
router.get('/incidents', requireAuth, requireRole('business_user'), listIncidentsHandler);
router.get('/tenant/incidents', requireAuth, requireRole('business_user'), listIncidentsHandler);

router.get('/tenant/export/incidents', requireAuth, requireRole('business_user'), requirePermission('canExportData'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { format = 'csv' } = req.query;
    const { from, to } = enforceDateRange(req.query.from, req.query.to, MAX_EXPORT_DAYS);
    const items = await listIncidentsForTenant({
      tenantId: tenant.id,
      filters: {
        from,
        to,
        cameraId: req.query.cameraId,
        riskLevel: req.query.severity || req.query.riskLevel,
        behaviorType: req.query.behaviorType,
      },
      repos: req.repos,
    });
    await logAccessAudit(req, {
      action: auditActions.EXPORT_REQUESTED,
      tenantId: tenant.id,
      entityType: 'incident',
      metadata: { format, count: items.length },
    });
    const rows = items.map((i) => ({
      id: i.id,
      riskLevel: i.riskLevel || i.riskCategory,
      behaviorType: i.behaviorType,
      eventTimestamp: i.eventTimestamp,
      cameraId: i.cameraId,
      registerId: i.registerId,
      status: i.status,
      createdAt: i.createdAt,
    }));
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="incidents.json"');
      await logAccessAudit(req, {
        action: auditActions.EXPORT_COMPLETED,
        tenantId: tenant.id,
        entityType: 'incident',
        metadata: { format, rows: rows.length },
      });
      return res.json(rows);
    }
    const csv = toCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="incidents.csv"');
    await logAccessAudit(req, {
      action: auditActions.EXPORT_COMPLETED,
      tenantId: tenant.id,
      entityType: 'incident',
      metadata: { format: 'csv', rows: rows.length },
    });
    return res.send(csv);
  } catch (err) {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_FAILED,
      tenantId: req.user?.tenantId || null,
      entityType: 'incident',
      metadata: { error: err?.message?.slice(0, 200) || 'export failed' },
    });
    next(err);
  }
});

async function loadIncidentWithMeta(tenantId, incidentId, repos) {
  const items = await listIncidentsForTenant({ tenantId, repos });
  return items.find((i) => i.id === incidentId) || null;
}

router.get('/tenant/incidents/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const incident = await loadIncidentWithMeta(tenant.id, req.params.id, req.repos);
    if (!incident) return res.status(404).json({ error: 'INCIDENT_NOT_FOUND' });
    const planContext = await getPlanForTenantWithRepos(tenant.id, { repos: req.repos }).catch(() => ({}));
    const notes = req.repos.incidentNotes?.listByIncidentId
      ? await req.repos.incidentNotes.listByIncidentId(req.params.id, { tenantId: tenant.id })
      : [];
    return res.json({ incident: formatIncidentForResponse(incident, planContext), notes });
  } catch (err) {
    next(err);
  }
});

router.patch('/tenant/incidents/:id/status', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const desired = String(req.body?.status || '').toUpperCase();
    if (!INCIDENT_STATUSES.includes(desired)) {
      return res.status(400).json({ error: 'INVALID_STATUS', message: 'Status must be NEW, IN_REVIEW, RESOLVED, or ESCALATED.' });
    }
    if (!req.repos.aiAnalysisItems?.updateStatus || !req.repos.aiAnalysisItems?.getByIdForTenant) {
      return res.status(501).json({ error: 'NOT_IMPLEMENTED' });
    }
    const existing = await req.repos.aiAnalysisItems.getByIdForTenant(req.params.id, tenant.id);
    if (!existing) return res.status(404).json({ error: 'INCIDENT_NOT_FOUND' });
    const updated = await req.repos.aiAnalysisItems.updateStatus(req.params.id, desired, { tenantId: tenant.id });
    logAudit('incidents.status_update', { tenantId: tenant.id, userId: req.user.id, meta: { incidentId: req.params.id, status: desired } });
    const planContext = await getPlanForTenantWithRepos(tenant.id, { repos: req.repos }).catch(() => ({}));
    const incident = await loadIncidentWithMeta(tenant.id, req.params.id, req.repos) || updated;
    return res.json({ incident: formatIncidentForResponse(incident, planContext) });
  } catch (err) {
    next(err);
  }
});

router.post('/tenant/incidents/:id/notes', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'NOTE_REQUIRED', message: 'Note text is required.' });
    if (!req.repos.incidentNotes?.create) return res.status(501).json({ error: 'NOT_IMPLEMENTED' });
    const incident = await loadIncidentWithMeta(tenant.id, req.params.id, req.repos);
    if (!incident) return res.status(404).json({ error: 'INCIDENT_NOT_FOUND' });
    await req.repos.incidentNotes.create(tenant.id, req.params.id, { text, userId: req.user.id });
    logAudit('incidents.note_create', { tenantId: tenant.id, userId: req.user.id, meta: { incidentId: req.params.id } });
    const notes = await req.repos.incidentNotes.listByIncidentId(req.params.id, { tenantId: tenant.id });
    return res.status(201).json({ notes });
  } catch (err) {
    next(err);
  }
});

const { requireFeature } = require('../middleware/requireFeature');

// Tenant analytics: insights
router.get('/tenant/analytics/insights', requireAuth, requireRole('business_user'), requireFeature('securityInsights'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cacheKey = `tenant-insights:${tenant.id}`;
    // Cache tenant analytics aggregation for 15s to avoid repeated heavy scans.
    const cached = require('../utils/aggregationCache').get(cacheKey);
    if (cached) return res.json(cached);

    const alerts = req.repos.notificationLogs?.listByTenantId
      ? await req.repos.notificationLogs.listByTenantId(tenant.id, { limit: 1000 })
      : [];
    const incidents = req.repos.aiAnalysisItems?.listByTenantId
      ? await req.repos.aiAnalysisItems.listByTenantId(tenant.id, { limit: 1000 })
      : [];
    const runLogs = (await require('../services/analyzeLogService').listAnalyzeRunLogs({ tenantId: tenant.id }, { page: 1, limit: 1000 })).items || [];
    const usageLogs = (await require('../services/analyzeLogService').listTwelveLabsUsageLogs({ tenantId: tenant.id }, { page: 1, limit: 1000 })).items || [];

    const sevCounts = {};
    alerts.forEach((a) => {
      const sev = (a.severity || 'unknown').toLowerCase();
      sevCounts[sev] = (sevCounts[sev] || 0) + 1;
    });
    const topAlertTypes = Object.entries(sevCounts).map(([severity, count]) => ({ severity, count })).sort((a, b) => b.count - a.count).slice(0, 5);

    const camCounts = incidents.reduce((acc, i) => {
      if (!i.cameraId) return acc;
      acc[i.cameraId] = (acc[i.cameraId] || 0) + 1;
      return acc;
    }, {});
    const noisyCameras = Object.entries(camCounts).map(([cameraId, count]) => ({ cameraId, count })).sort((a, b) => b.count - a.count).slice(0, 5);

    const statusCounts = runLogs.reduce((acc, r) => {
      const status = (r.status || 'SUCCESS').toUpperCase();
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {});
    const totalRuns = runLogs.length || 1;
    const analyzeStats = {
      total: runLogs.length,
      success: statusCounts.SUCCESS || 0,
      failed: statusCounts.FAILED || 0,
      skipped: statusCounts.SKIPPED || 0,
      successRate: ((statusCounts.SUCCESS || 0) / totalRuns) * 100,
      failureRate: ((statusCounts.FAILED || 0) / totalRuns) * 100,
    };

    const tlCounts = usageLogs.reduce((acc, u) => {
      const status = (u.status || 'PENDING').toUpperCase();
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {});
    const tlTotal = usageLogs.length || 1;
    const twelveLabsStats = {
      total: usageLogs.length,
      success: tlCounts.SUCCESS || 0,
      failed: tlCounts.FAILED || 0,
      skipped: tlCounts.SKIPPED || 0,
      successRate: ((tlCounts.SUCCESS || 0) / tlTotal) * 100,
      failureRate: ((tlCounts.FAILED || 0) / tlTotal) * 100,
      skipRate: ((tlCounts.SKIPPED || 0) / tlTotal) * 100,
    };

    const response = {
      tenantId: tenant.id,
      topAlertTypes,
      noisyCameras,
      analyzeStats,
      twelveLabsStats,
      totalAlerts: alerts.length,
      totalIncidents: incidents.length,
    };
    require('../utils/aggregationCache').set(cacheKey, response, 15000);
    res.json(response);
  } catch (err) {
    next(err);
  }
});

// Tenant predictive signals
router.get('/tenant/analytics/predictive-signals', requireAuth, requireRole('business_user'), requireFeature('securitySignals'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cacheKey = `tenant-signals:${tenant.id}`;
    // Cache predictive signals per tenant for 15s (signals reuse aggregation + usage logs).
    const cached = require('../utils/aggregationCache').get(cacheKey);
    if (cached) return res.json(cached);
    const { computePredictiveSignals } = require('../services/predictiveSignalsService');
    const response = await computePredictiveSignals({ repos: req.repos, tenantId: tenant.id });
    require('../utils/aggregationCache').set(cacheKey, response, 15000);
    res.json(response);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/security-overview', requireAuth, requireRole('business_user'), requireFeature('securityInsights'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cacheKey = `tenant-security-overview:${tenant.id}`;
    const cache = require('../utils/aggregationCache');
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const incidents = await listIncidentsForTenant({ tenantId: tenant.id, repos: req.repos });
    const now = new Date();
    const last24 = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const last30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const incidentsLast24h = incidents.filter((i) => new Date(i.eventTimestamp || i.createdAt) >= last24).length;
    const incidentsLast7d = incidents.filter((i) => new Date(i.eventTimestamp || i.createdAt) >= last7).length;
    const highRiskLast7d = incidents.filter((i) => {
      const ts = new Date(i.eventTimestamp || i.createdAt);
      return ts >= last7 && String(i.riskCategory || i.riskLevel || '').toUpperCase() === 'HIGH';
    }).length;

    const resolvedIn30d = incidents.filter((i) => new Date(i.eventTimestamp || i.createdAt) >= last30 && String(i.status || '').toUpperCase() === 'RESOLVED').length;
    const total30d = incidents.filter((i) => new Date(i.eventTimestamp || i.createdAt) >= last30).length || 1;
    const resolvedRateLast30d = Math.round((resolvedIn30d / total30d) * 100);

    const topCameras = Object.values(incidents.reduce((acc, i) => {
      if (!i.cameraId) return acc;
      const key = i.cameraId;
      acc[key] = acc[key] || { cameraId: i.cameraId, cameraName: i.cameraName || i.cameraId, incidentCount: 0 };
      acc[key].incidentCount += 1;
      return acc;
    }, {})).sort((a, b) => b.incidentCount - a.incidentCount).slice(0, 5);

    const incidentsByStatus = incidents.reduce((acc, i) => {
      const st = String(i.status || 'NEW').toUpperCase();
      acc[st] = (acc[st] || 0) + 1;
      return acc;
    }, {});

    const latestHighRisk = incidents
      .filter((i) => String(i.riskCategory || i.riskLevel || '').toUpperCase() === 'HIGH')
      .sort((a, b) => new Date(b.eventTimestamp || b.createdAt) - new Date(a.eventTimestamp || a.createdAt))
      .slice(0, 5)
      .map(formatIncidentForResponse);

    const response = {
      incidentsLast24h,
      incidentsLast7d,
      highRiskLast7d,
      resolvedRateLast30d,
      topCameras,
      incidentsByStatus,
      latestHighRisk,
    };
    cache.set(cacheKey, response, 15000);
    res.json(response);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/timeline', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50);
    const offset = parseInt(req.query.cursor || req.query.offset || '0', 10) || 0;
    const timeline = await buildTimeline({
      tenantId: tenant.id,
      filters: {
        from: req.query.from,
        to: req.query.to,
        cameraId: req.query.cameraId,
        severity: req.query.severity,
        type: req.query.type,
      },
      limit,
      offset,
      repos: req.repos,
    });
    await logAccessAudit(req, {
      action: auditActions.TIMELINE_VIEWED,
      tenantId: tenant.id,
      entityType: 'timeline',
      metadata: { count: (timeline.items || []).length, offset, limit },
    });
    return res.json(timeline);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/timeline/export', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const timeline = await buildTimeline({
      tenantId: tenant.id,
      filters: {
        from: req.query.from,
        to: req.query.to,
        cameraId: req.query.cameraId,
        severity: req.query.severity,
        type: req.query.type,
      },
      limit: 500,
      offset: 0,
      repos: req.repos,
    });
    await logAccessAudit(req, {
      action: auditActions.EXPORT_REQUESTED,
      tenantId: tenant.id,
      entityType: 'timeline',
      metadata: { format: 'json', count: (timeline.items || []).length },
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="timeline.json"');
    const payload = JSON.stringify(timeline.items || []);
    await logAccessAudit(req, {
      action: auditActions.EXPORT_COMPLETED,
      tenantId: tenant.id,
      entityType: 'timeline',
      metadata: { format: 'json', count: (timeline.items || []).length },
    });
    return res.status(200).send(payload);
  } catch (err) {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_FAILED,
      tenantId: req.user?.tenantId || null,
      entityType: 'timeline',
      metadata: { error: err?.message?.slice(0, 200) || 'export failed' },
    });
    next(err);
  }
});

router.get('/tenant/cameras/:cameraId/history', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cameraId = req.params.cameraId;
    const camera = await req.repos.cameras.getById(cameraId);
    if (!camera || camera.tenantId !== tenant.id) {
      return res.status(404).json({ error: 'CAMERA_NOT_FOUND' });
    }
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50);
    const offset = parseInt(req.query.cursor || req.query.offset || '0', 10) || 0;
    const timeline = await buildTimeline({
      tenantId: tenant.id,
      filters: {
        from: req.query.from,
        to: req.query.to,
        cameraId,
        severity: req.query.severity,
        type: req.query.type,
      },
      limit,
      offset,
      repos: req.repos,
    });
    await logAccessAudit(req, {
      action: auditActions.CAMERA_HISTORY_VIEWED,
      tenantId: tenant.id,
      entityType: 'camera',
      entityId: cameraId,
      metadata: { count: (timeline.items || []).length, offset, limit },
    });
    return res.json(timeline);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/cameras/:cameraId/history/export', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const cameraId = req.params.cameraId;
    const camera = await req.repos.cameras.getById(cameraId);
    if (!camera || camera.tenantId !== tenant.id) {
      return res.status(404).json({ error: 'CAMERA_NOT_FOUND' });
    }
    const timeline = await buildTimeline({
      tenantId: tenant.id,
      filters: {
        from: req.query.from,
        to: req.query.to,
        cameraId,
        severity: req.query.severity,
        type: req.query.type,
      },
      limit: 500,
      offset: 0,
      repos: req.repos,
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=\"camera-history.json\"');
    return res.status(200).send(JSON.stringify(timeline.items || []));
  } catch (err) {
    next(err);
  }
});

// Tenant notification feed
router.get('/tenant/notifications', requireAuth, requireRole('business_user'), requireFeature('tenantNotifications'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50);
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const logs = req.repos.notificationLogs?.listByTenantId
      ? await req.repos.notificationLogs.listByTenantId(tenant.id, { limit, offset })
      : [];
    res.json({ items: logs, total: logs.length, hasMore: logs.length === limit });
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/security-notifications', requireAuth, requireRole('business_user'), requireFeature('tenantNotifications'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    if (!req.repos.securityNotifications?.listByTenantId) {
      return res.json({ items: [], total: 0, hasMore: false });
    }
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * limit;
    const result = await req.repos.securityNotifications.listByTenantId(tenant.id, { limit, offset });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/tenant/security-notifications/:id/read', requireAuth, requireRole('business_user'), requireFeature('tenantNotifications'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    if (!req.repos.securityNotifications?.markRead) return res.status(501).json({ error: 'NOT_IMPLEMENTED' });
    const updated = await req.repos.securityNotifications.markRead(req.params.id, tenant.id);
    if (!updated) return res.status(404).json({ error: 'NOTIFICATION_NOT_FOUND' });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Tenant usage + plan summary
router.get('/tenant/usage-and-plan', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const planContext = await getPlanForTenantWithRepos(tenant.id, { repos: req.repos }).catch(() => ({}));
    const plan = planContext?.plan || null;
    const caps = planContext?.capabilities || getPlanCapabilities(plan);
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    end.setMilliseconds(end.getMilliseconds() - 1);
    // Cache monthly usage snapshot per tenant for 15s to avoid recomputing heavy lists.
    const cacheKey = `tenant-usage:${tenant.id}:${start.toISOString()}`;
    const cache = require('../utils/aggregationCache');
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const runLogs = (await require('../services/analyzeLogService').listAnalyzeRunLogs(
      { tenantId: tenant.id, dateFrom: start.toISOString(), dateTo: end.toISOString() },
      { page: 1, limit: 10000 },
    )).items || [];
    const usageLogs = (await require('../services/analyzeLogService').listTwelveLabsUsageLogs(
      { tenantId: tenant.id, dateFrom: start.toISOString(), dateTo: end.toISOString() },
      { page: 1, limit: 20000 },
    )).items || [];
    const alerts = req.repos.notificationLogs?.listByTenantId
      ? await req.repos.notificationLogs.listByTenantId(tenant.id, { since: start.toISOString(), until: end.toISOString(), limit: 5000 })
      : [];

    const currentUsage = {
      analyzeRunsThisMonth: runLogs.length,
      twelveLabsQueriesThisMonth: usageLogs.length,
      alertsThisMonth: alerts.length,
    };

    const response = {
      tenantId: tenant.id,
      planId: plan?.id || null,
      planName: plan?.name || null,
      billingMode: planContext?.tenant?.billingMode || tenant.billingMode || 'manual',
      billingStatus: planContext?.tenant?.billingStatus || tenant.billingStatus || tenant.status || 'active',
      features: {
        securityInsights: caps.canUseSecurityInsights,
        securitySignals: caps.canUseSecuritySignals,
        notifications: caps.canUseTenantNotifications,
      },
      limits: {
        analyzeRunsPerMonth: caps.analyzeRunsPerMonth,
        twelveLabsQueriesPerMonth: caps.twelveLabsQueriesPerMonth,
        alertsPerMonth: caps.alertsPerMonth,
      },
      currentUsage,
      stripeReady: require('../services/stripeService').stripeReady,
    };
    cache.set(cacheKey, response, 15000);
    res.json(response);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant/export/audit-logs', requireAuth, requireRole('business_user'), requirePermission('canExportData'), async (req, res, next) => {
  const { format = 'csv', action, from, to } = req.query;
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { from: boundedFrom, to: boundedTo } = enforceDateRange(from, to, MAX_EXPORT_DAYS);
    await logAccessAudit(req, {
      action: auditActions.EXPORT_REQUESTED,
      tenantId: tenant.id,
      entityType: 'auditLog',
      metadata: { format },
    });
    const logs = await req.repos.auditLogs.listByTenantId(tenant.id, {
      action: action || undefined,
      since: boundedFrom || undefined,
      until: boundedTo || undefined,
      limit: Math.min(2000, Math.max(1, parseInt(req.query.limit, 10) || 1000)),
      offset: 0,
    });
    const rows = logs.map((l) => ({
      id: l.id,
      tenantId: l.tenantId,
      userId: l.userId,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      ip: l.ip,
      userAgent: l.userAgent,
      metadata: JSON.stringify(l.metadata || l.meta || {}),
      createdAt: l.createdAt,
    }));
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.json"');
      await logAccessAudit(req, {
        action: auditActions.EXPORT_COMPLETED,
        tenantId: tenant.id,
        entityType: 'auditLog',
        metadata: { format, rows: rows.length },
      });
      return res.json(rows);
    }
    const csv = toCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.csv"');
    await logAccessAudit(req, {
      action: auditActions.EXPORT_COMPLETED,
      tenantId: tenant.id,
      entityType: 'auditLog',
      metadata: { format: 'csv', rows: rows.length },
    });
    return res.send(csv);
  } catch (err) {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_FAILED,
      tenantId: req.user?.tenantId || null,
      entityType: 'auditLog',
      metadata: { error: err?.message?.slice(0, 200) || 'export failed' },
    });
    next(err);
  }
});

router.get('/incidents/:id', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const analysis = await req.repos.aiAnalyses.getById(tenant.id, req.params.id);
    if (!analysis) {
      return res.status(404).json({ error: 'INCIDENT_NOT_FOUND' });
    }
    const items = await req.repos.aiAnalysisItems.listByAnalysisId(tenant.id, req.params.id);
    logAudit('incidents.detail', { tenantId: tenant.id, userId: req.user.id, meta: { analysisId: req.params.id, items: items.length } });
    logger.info('Incident detail viewed', { tenantId: tenant.id, analysisId: req.params.id, itemsCount: items.length });
    return res.json({ analysis, items });
  } catch (err) {
    next(err);
  }
});

router.post('/incidents/trigger-analysis', requireAuth, requireRole('business_user'), validateTriggerIncident, async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const { sourceType, sourceId, videoUrl, metadata } = req.body || {};
    const analysis = await createAndQueueAnalysis({
      tenantId: tenant.id,
      sourceType,
      sourceId,
      videoUrl: videoUrl || null,
      metadata: metadata || {},
      repos: req.repos,
    });
    logAudit('incidents.trigger', { tenantId: tenant.id, userId: req.user.id, meta: { sourceType, sourceId, analysisId: analysis?.id } });
    logger.info('Incident analysis triggered', {
      tenantId: tenant.id,
      sourceType,
      sourceId,
      analysisId: analysis?.id || null,
    });
    return res.status(201).json({ analysis });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/overview', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    if (!capabilities.canUseReports) {
      return res.status(403).json({ message: 'Reports are locked on your current plan. Upgrade to access reports.' });
    }
    const { tenantId } = req.user;
    const [events, suspicious] = await Promise.all([
      req.repos.posEvents.listByTenantId(tenantId),
      req.repos.suspiciousEvents.listByTenantId(tenantId),
    ]);
    const salesByDay = {};
    events.forEach((e) => {
      const day = new Date(e.timestamp).toISOString().slice(0, 10);
      salesByDay[day] = (salesByDay[day] || 0) + (e.eventType === 'sale' ? e.amount : 0);
    });
    const suspiciousByType = {};
    suspicious.forEach((s) => {
      suspiciousByType[s.type] = (suspiciousByType[s.type] || 0) + 1;
    });
    res.json({
      salesByDay,
      suspiciousByType,
      totals: {
        events: events.length,
        suspicious: suspicious.length,
        sales: events.filter((e) => e.eventType === 'sale').reduce((sum, e) => sum + (e.amount || 0), 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/locations', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenant(req, res);
    if (!tenant) return;
    const capabilities = await loadCapabilities(req.repos, tenant.id);
    if (!capabilities.canUseReports) {
      return res.status(403).json({ message: 'Reports are locked on your current plan. Upgrade to access reports.' });
    }
    const { from, to } = req.query;
    const [locs, registers, events, suspicious] = await Promise.all([
      req.repos.locations.listByTenantId(tenant.id),
      req.repos.registers.listByTenantId(tenant.id),
      req.repos.posEvents.listByTenantId(tenant.id, { from, to }),
      req.repos.suspiciousEvents.listByTenantId(tenant.id, { from, to }),
    ]);
    const byLocation = locs.map((loc) => {
      const locEvents = events.filter((e) => e.locationId === loc.id);
      const locSuspicious = suspicious.filter((s) => s.locationId === loc.id);
      const totalSales = locEvents.filter((e) => e.eventType === 'sale').reduce((sum, e) => sum + (e.amount || 0), 0);
      const suspiciousRate = locEvents.length ? Math.round((locSuspicious.length / locEvents.length) * 100) : 0;
      return {
        id: loc.id,
        name: loc.name,
        eventCount: locEvents.length,
        suspiciousCount: locSuspicious.length,
        suspiciousRate,
        totalSales,
      };
    });
    const byRegister = registers.map((reg) => {
      const regEvents = events.filter((e) => e.registerId === reg.id);
      const regSuspicious = suspicious.filter((s) => s.registerId === reg.id);
      const totalSales = regEvents.filter((e) => e.eventType === 'sale').reduce((sum, e) => sum + (e.amount || 0), 0);
      const suspiciousRate = regEvents.length ? Math.round((regSuspicious.length / regEvents.length) * 100) : 0;
      return {
        id: reg.id,
        name: reg.name,
        locationId: reg.locationId,
        eventCount: regEvents.length,
        suspiciousCount: regSuspicious.length,
        suspiciousRate,
        totalSales,
      };
    });
    res.json({ byLocation, byRegister });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/ai/summaries', requireAuth, requireRole('business_user'), requireActiveSubscription, async (req, res) => {
  const tenant = await ensureTenant(req, res);
  if (!tenant) return;
  const { registerId, date } = req.query;
  const register = registerId ? await req.repos.registers.getById(registerId) : null;
  const capabilities = await loadCapabilities(req.repos, tenant.id);
  if (!capabilities.canUseAiSummaries) {
    return res.status(403).json({ message: 'AI summaries are locked on your current plan. Upgrade to access this feature.' });
  }
  try {
    const summary = await summarizeRegisterDay({ tenantId: tenant.id, registerId, date });
    const suggestions = await generateSmartSuggestions({ tenantId: tenant.id, dateRange: { date } });
    res.json({ summary, suggestions });
  } catch (err) {
    res.status(500).json({ message: 'AI summaries not available' });
  }
});

router.get('/billing', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const subscription = await getSubscriptionForTenantWithRepos(tenant.id, { repos: req.repos }) || null;
    const planId = subscription ? subscription.planId : tenant.planId;
    const planRaw = planId ? await req.repos.plans.getById(planId) : null;
    const plan = normalizePlanFeatures(planRaw);
    const status = subscription?.status || 'trial';
    const planContext = await getPlanForTenantWithRepos(tenant.id, { repos: req.repos }).catch(() => ({}));
    const capabilities = planContext?.capabilities || getPlanCapabilities(plan);
    res.json({ plan, subscription: { status, ...(subscription || {}) }, capabilities, stripeReady });
  } catch (err) {
    next(err);
  }
});

router.get('/billing/payments', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const payments = await req.repos.paymentRecords.listByTenantId(tenant.id);
    const sorted = payments.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.get('/billing/plans', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const listPlans = req.repos.plans.listAll || req.repos.plans.list;
    const plans = await listPlans.call(req.repos.plans);
    const activePlans = plans.filter((p) => p.isActive !== false).map(normalizePlanFeatures);
    res.json(activePlans.slice().sort((a, b) => (a.price || 0) - (b.price || 0)));
  } catch (err) {
    next(err);
  }
});

router.get('/billing/plan-requests', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const requests = await req.repos.planRequests.listByTenantId(tenant.id);
    res.json(requests || []);
  } catch (err) {
    next(err);
  }
});

router.post('/billing/plan-requests', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { requestedPlanId } = req.body || {};
    if (!requestedPlanId) return res.status(400).json({ message: 'requestedPlanId required' });
    const plans = await (req.repos.plans.listAll ? req.repos.plans.listAll() : req.repos.plans.list());
    const plan = plans.find((p) => p.id === requestedPlanId);
    if (!plan) return res.status(400).json({ message: 'Invalid plan' });
    const existingPending = (await req.repos.planRequests.listByTenantId(tenant.id)).find((r) => r.status === 'PENDING');
    if (existingPending) {
      return res.status(400).json({ message: 'A plan request is already pending approval.' });
    }
    const request = await req.repos.planRequests.create({
      tenantId: tenant.id,
      requestedPlanId,
      requestedByUserId: req.user.id,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    });
    logAudit('plan.request', { tenantId: tenant.id, userId: req.user.id, meta: { requestedPlanId } });
    res.status(201).json(request);
  } catch (err) {
    next(err);
  }
});

router.get('/billing/invoices', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const invoices = await safeListInvoices(req.repos, tenant.id);
    const sorted = invoices.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.post('/billing/subscribe', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { planId } = req.body || {};
    const plan = planId ? await req.repos.plans.getById(planId) : null;
    if (!plan) return res.status(400).json({ message: 'Plan not found' });
    let subscription = await req.repos.subscriptions.getByTenantId(tenant.id);
    const now = new Date();
    const nextBillingDate = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30).toISOString();
    if (!subscription) {
      subscription = await req.repos.subscriptions.create(tenant.id, {
        id: uuid(),
        tenantId: tenant.id,
        planId: plan.id,
        status: plan.id === 'plan-trial' ? 'trial' : 'active',
        billingMethod: 'stripe',
        billingCycleDays: 30,
        trialEndDate: null,
        nextBillingDate,
        externalPaymentId: null,
        createdAt: now.toISOString(),
      });
    } else {
      const updates = {
        planId: plan.id,
        status: plan.id === 'plan-trial' ? 'trial' : 'active',
        nextBillingDate: subscription.nextBillingDate || nextBillingDate,
        billingMethod: subscription.billingMethod || 'stripe',
        billingCycleDays: subscription.billingCycleDays || 30,
      };
      subscription = await req.repos.subscriptions.update(subscription.id, updates) || { ...subscription, ...updates };
    }
    const billingMode = (subscription?.billingMethod || req.body?.billingMethod || '').toLowerCase() === 'stripe' ? 'stripe' : 'manual';
    const billingStatus = billingMode === 'stripe' ? (subscription?.status || 'active') : 'active';
    await req.repos.tenants.update(tenant.id, {
      planId: plan.id,
      status: plan.id === 'plan-trial' ? 'trial' : 'active',
      billingMode,
      billingStatus,
      stripeSubscriptionId: billingMode === 'stripe' ? subscription?.id || null : tenant.stripeSubscriptionId || null,
    });
    await safeCreateInvoice(req.repos, tenant.id, {
      id: uuid(),
      tenantId: tenant.id,
      planId: plan.id,
      status: 'open',
      totalCents: (plan.price || 0) * 100,
      createdAt: now.toISOString(),
      dueDate: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7).toISOString(),
    });
    logAudit('billing.plan_change', { tenantId: tenant.id, userId: req.user.id, meta: { planId } });
    res.json({ subscription, plan: normalizePlanFeatures(plan) });
  } catch (err) {
    next(err);
  }
});

router.get('/billing/history', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const [history, payments] = await Promise.all([
      req.repos.billingHistory.listByTenantId(tenant.id),
      req.repos.paymentRecords.listByTenantId(tenant.id),
    ]);
    res.json({ history, payments });
  } catch (err) {
    next(err);
  }
});

router.post('/billing/create-checkout-session', requireAuth, requireRole('business_user'), async (req, res) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { planId } = req.body || {};
    if (!planId) return res.status(400).json({ message: 'planId required' });
    const plan = await req.repos.plans.getById(planId);
    if (!plan) return res.status(404).json({ message: 'Plan not found' });
    let session;
    try {
      session = await createCheckoutSession({
        tenant,
        planId,
        successUrl: req.body.successUrl,
        cancelUrl: req.body.cancelUrl,
        repos: req.repos,
      });
    } catch (err) {
      if (err.code === 'STRIPE_PRICE_NOT_CONFIGURED') {
        return res.status(400).json({ message: 'Stripe price not configured for plan.' });
      }
      throw err;
    }
    logAudit('billing.checkout', { tenantId: tenant.id, userId: req.user.id, meta: { planId, demo: session.demo } });
    res.json({ url: session.url || session, stripeReady });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[billing] checkout error', err);
    res.status(500).json({ message: 'Unable to start checkout' });
  }
});

router.post('/billing/stripe/create-checkout-session', requireAuth, requireRole('business_user'), async (req, res) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { planId } = req.body || {};
    if (!planId) return res.status(400).json({ message: 'planId required' });
    const plan = await req.repos.plans.getById(planId);
    if (!plan) return res.status(404).json({ message: 'Plan not found' });
    let session;
    try {
      session = await createCheckoutSession({
        tenant,
        planId,
        successUrl: req.body.successUrl,
        cancelUrl: req.body.cancelUrl,
        repos: req.repos,
      });
    } catch (err) {
      if (err.code === 'STRIPE_PRICE_NOT_CONFIGURED') {
        return res.status(400).json({ message: 'Stripe price not configured for plan.' });
      }
      throw err;
    }
    logAudit('billing.checkout', { tenantId: tenant.id, userId: req.user.id, meta: { planId, demo: session.demo } });
    res.json({ url: session.url || session, stripeReady });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[billing] checkout error', err);
    res.status(500).json({ message: 'Unable to start checkout' });
  }
});

router.get('/notifications/preferences', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const existing = await req.repos.notificationPreferences.getByTenantId(tenant.id);
    const canUseWhatsapp = await canUseWhatsappForTenant(req.repos, tenant.id);
    const prefs = normalizeNotificationPrefs(existing || {}, tenant.id);
    if (!canUseWhatsapp) {
      prefs.channels.whatsapp = false;
      prefs.alertDestinations.whatsapp = prefs.alertDestinations.whatsapp || [];
    }
    if (!existing) {
      await req.repos.notificationPreferences.upsert(tenant.id, prefs);
    }
    res.json({ ...prefs, canUseWhatsAppAlerts: canUseWhatsapp });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/preferences', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const existing = await req.repos.notificationPreferences.getByTenantId(tenant.id);
    const basePrefs = normalizeNotificationPrefs(existing || {}, tenant.id);
    const canUseWhatsapp = await canUseWhatsappForTenant(req.repos, tenant.id);
    const nextChannels = { ...basePrefs.channels, ...(req.body.channels || {}) };
    nextChannels.whatsapp = canUseWhatsapp ? Boolean(nextChannels.whatsapp) : false;
    let alertDestinations = basePrefs.alertDestinations || { whatsapp: [] };
    const requestedRecipients = req.body.alertDestinations?.whatsapp || req.body.whatsappRecipients;
    if (canUseWhatsapp && requestedRecipients !== undefined) {
      const recips = Array.isArray(requestedRecipients)
        ? requestedRecipients
        : String(requestedRecipients)
          .split(/[\n,]/)
          .map((r) => r.trim())
          .filter(Boolean);
      alertDestinations = { ...alertDestinations, whatsapp: sanitizeWhatsappRecipients(recips) };
    }
    if (!canUseWhatsapp) {
      alertDestinations = { ...alertDestinations, whatsapp: alertDestinations.whatsapp || [] };
    }
    const updatedPrefs = {
      ...basePrefs,
      channels: nextChannels,
      severity: req.body.severity || basePrefs.severity,
      digestFrequency: req.body.digestFrequency || basePrefs.digestFrequency,
      highSeverityAlertsEnabled: req.body.highSeverityAlertsEnabled !== undefined ? req.body.highSeverityAlertsEnabled : basePrefs.highSeverityAlertsEnabled,
      receiveDailyDigest: req.body.receiveDailyDigest !== undefined ? req.body.receiveDailyDigest : basePrefs.receiveDailyDigest,
      receiveWeeklyDigest: req.body.receiveWeeklyDigest !== undefined ? req.body.receiveWeeklyDigest : basePrefs.receiveWeeklyDigest,
      alertDestinations,
      updatedAt: new Date().toISOString(),
    };
    const saved = await req.repos.notificationPreferences.upsert(tenant.id, updatedPrefs);
    logAudit('notifications.preferences.update', { tenantId: tenant.id, userId: req.user.id });
    res.json({ ...saved, canUseWhatsAppAlerts: canUseWhatsapp });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications/logs', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const logs = await req.repos.notificationLogs.listByTenantId(tenant.id);
    const sorted = logs.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.get('/account/profile', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const user = await req.repos.users.getById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const subscription = await getSubscriptionForTenantWithRepos(tenant.id, { repos: req.repos }) || { status: 'trial' };
    const planId = subscription ? subscription.planId : tenant.planId;
    const planRecord = planId ? await req.repos.plans.getById(planId) : null;
    const capabilities = resolveCapabilities(planRecord);
    const plan = planRecord
      ? { ...planRecord, features: normalizeFeatures(planRecord.features), capabilities }
      : {
          id: 'plan-trial',
          name: 'Trial',
          price: 0,
          features: [],
          capabilities: resolveCapabilities(null),
        };
    const [locations, registers] = await Promise.all([
      req.repos.locations.listByTenantId(tenant.id),
      req.repos.registers.listByTenantId(tenant.id),
    ]);
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
        lastLogin: user.lastLogin || null,
      },
      tenant,
      subscription,
      plan,
      capabilities,
      usage: { locations: locations.length, registers: registers.length },
      activity: {
        createdAt: tenant.createdAt,
        lastLogin: user.lastLogin || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/account/profile', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const user = await req.repos.users.getById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const updates = {};
    if (req.body.name) updates.name = req.body.name;
    updates.updatedAt = new Date().toISOString();
    const updated = Object.keys(updates).length ? await req.repos.users.update(user.id, updates) : user;
    const resultUser = updated || { ...user, ...updates };
    res.json({ user: { id: resultUser.id, name: resultUser.name, email: resultUser.email }, tenant });
  } catch (err) {
    next(err);
  }
});

router.post('/usage/tools', requireAuth, requireRole('business_user'), async (req, res, next) => {
  try {
    const tenant = await ensureTenantWithRepos(req, res);
    if (!tenant) return;
    const { toolKey, count = 1 } = req.body || {};
    if (!toolKey) return res.status(400).json({ message: 'toolKey required' });
    const entry = await req.repos.toolUsage.increment(tenant.id, toolKey, count);
    res.json({ success: true, entry });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
function mockRegistersForProvider(provider) {
  if (!provider) return [];
  const base = [
    { id: 'ext-01', label: 'POS Lane 1' },
    { id: 'ext-02', label: 'POS Lane 2' },
    { id: 'ext-03', label: 'POS Lane 3' },
  ];
  return base.map((r, idx) => ({ ...r, label: `${provider} ${r.label.replace('Lane', 'Register')}`, id: `${provider.toLowerCase()}-${idx + 1}` }));
}
