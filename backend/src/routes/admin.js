
const express = require('express');
const { v4: uuid } = require('uuid');
const bcrypt = require('bcryptjs');
const { requireAuth, requireRole, requirePermission } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { logAccessAudit, logAuditEventFromRequest, auditActions } = require('../services/auditService');
const { stripeReady } = require('../services/stripeService');
const { getProvidersReady } = require('../notifications/providers');
const { getSubscriptionForTenantWithRepos } = require('../utils/subscriptions');
const { canUseWhatsAppAlerts, getPlanCapabilities } = require('../utils/plans');
const { ok } = require('../utils/apiResponse');
const asyncHandler = require('../utils/asyncHandler');
const {
  listAnalyzeRunLogs,
  listTwelveLabsUsageLogs,
  getAnalyzeRunLogHealth,
  getTwelveLabsUsageHealth,
} = require('../services/analyzeLogService');
const { backfillTelemetry } = require('../services/telemetryBackfillService');
const { computeCorrelations } = require('../services/correlationEngine');
const { computePredictiveSignals } = require('../services/predictiveSignalsService');
const { sendPredictiveNotifications } = require('../services/predictiveNotificationService');
const { runCleanup, getCleanupStatus } = require('../services/retentionService');
const cache = require('../utils/aggregationCache');

const TELEMETRY_VERSION = 'telemetry-v1.0.0';
const { getPrisma } = require('../repos/pg/prisma');

const router = express.Router();

const isModelMissing = (err) => err?.message?.includes('not available in Prisma schema');
const listPlans = (repos) => (repos.plans.listAll ? repos.plans.listAll() : repos.plans.list());
const allowedSubscriptionStatuses = ['active', 'suspended', 'trial', 'trialing', 'past_due', 'cancelled', 'setup'];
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

async function getSubscriptionCounts(repos) {
  const subs = repos.subscriptions.listAll ? await repos.subscriptions.listAll() : [];
  return {
    paidTenants: subs.filter((s) => s.status === 'active').length,
    trialTenants: subs.filter((s) => s.status === 'trial').length,
  };
}

async function safeListInvoices(repos, tenantId) {
  try {
    if (tenantId) {
      return await repos.invoices.listByTenantId(tenantId);
    }
    if (repos.invoices.listAll) {
      return await repos.invoices.listAll();
    }
    return [];
  } catch (err) {
    if (isModelMissing(err)) return [];
    throw err;
  }
}

async function safeCreateInvoice(repos, tenantId, data) {
  try {
    return await repos.invoices.create(tenantId, data);
  } catch (err) {
    if (isModelMissing(err)) return null;
    throw err;
  }
}

async function tenantSnapshot(tenantId, repos) {
  const tenant = await repos.tenants.getById(tenantId);
  if (!tenant) return null;
  const subscription = await getSubscriptionForTenantWithRepos(tenant.id, { repos });
  const [events, registers, suspicious, payments, invoices] = await Promise.all([
    repos.posEvents.listByTenantId(tenant.id),
    repos.registers.listByTenantId(tenant.id),
    repos.suspiciousEvents.listByTenantId(tenant.id),
    repos.paymentRecords.listByTenantId(tenant.id),
    safeListInvoices(repos, tenant.id),
  ]);
  const usage = {
    events: events.length,
    suspicious: suspicious.length,
    registers: registers.length,
  };
  const sortedPayments = payments.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 10);
  const sortedInvoices = invoices.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 10);
  return { tenant, subscription, usage, payments: sortedPayments, invoices: sortedInvoices };
}

async function getTenantUserQuotaMessage(tenantId, repos) {
  if (!tenantId) return null;
  const tenant = await repos.tenants.getById(tenantId);
  const subscription = await repos.subscriptions.getByTenantId(tenantId);
  const planId = subscription?.planId || tenant?.planId || null;
  const plan = planId ? await repos.plans.getById(planId) : null;
  const capabilities = getPlanCapabilities(plan);
  const maxUsers = Number.isFinite(Number(capabilities.maxUsers)) ? Number(capabilities.maxUsers) : Infinity;
  const existingUsers = repos?.users?.listByTenant
    ? (await repos.users.listByTenant(tenantId)).length
    : 0;
  if (existingUsers >= maxUsers) {
    return `Your current plan allows up to ${maxUsers} user(s). Please upgrade your plan to add more users.`;
  }
  return null;
}

async function getPaymentsWithFallback(repos) {
  const payments = repos.paymentRecords.listAll ? await repos.paymentRecords.listAll() : [];
  if (payments.length) return payments;
  // Create lightweight synthetic payments from subscriptions so analytics has data even before billing is wired up.
  const [subscriptions, plans] = await Promise.all([
    repos.subscriptions.listAll ? repos.subscriptions.listAll() : [],
    listPlans(repos),
  ]);
  return (subscriptions || []).map((s) => {
    const plan = plans.find((p) => p.id === s.planId);
    const amountCents = (plan?.price || 0) * 100;
    return {
      id: uuid(),
      tenantId: s.tenantId,
      planId: s.planId,
      amountCents,
      currency: 'USD',
      status: s.status === 'active' ? 'paid' : s.status || 'trial',
      type: s.status === 'trial' ? 'trial' : 'renewal',
      method: 'stripe',
      createdAt: s.createdAt || new Date().toISOString(),
    };
  });
}

router.get('/tenants', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [events, suspicious, tenantsList, subscriptions, plans] = await Promise.all([
      req.repos.posEvents.listAll(),
      req.repos.suspiciousEvents.listAll(),
      req.repos.tenants.list(),
      req.repos.subscriptions.listAll ? req.repos.subscriptions.listAll() : [],
      listPlans(req.repos),
    ]);
    const planById = new Map(plans.map((p) => [p.id, p]));
    const subByTenant = subscriptions.reduce((acc, sub) => {
      const current = acc[sub.tenantId];
      if (!current || new Date(sub.createdAt || 0) > new Date(current.createdAt || 0)) {
        acc[sub.tenantId] = sub;
      }
      return acc;
    }, {});
    const eventCount = events.reduce((acc, e) => {
      acc[e.tenantId] = (acc[e.tenantId] || 0) + 1;
      return acc;
    }, {});
    const suspiciousCount = suspicious.reduce((acc, e) => {
      acc[e.tenantId] = (acc[e.tenantId] || 0) + 1;
      return acc;
    }, {});
    const lastActivity = {};
    [...events, ...suspicious].forEach((e) => {
      const ts = e.timestamp || e.createdAt;
      if (!ts) return;
      const current = lastActivity[e.tenantId];
      if (!current || new Date(ts) > new Date(current)) {
        lastActivity[e.tenantId] = ts;
      }
    });

    const tenants = tenantsList.map((t) => {
      const subscription = subByTenant[t.id] || null;
      const plan = planById.get(subscription?.planId || t.planId);
      const subscriptionStatus = subscription ? subscription.status : 'none';
      return {
        ...t,
        planName: plan ? plan.name : t.planId || 'Unknown',
        subscriptionId: subscription?.id || null,
        subscriptionStatus,
        eventCount: eventCount[t.id] || 0,
        suspiciousCount: suspiciousCount[t.id] || 0,
        lastActiveAt: lastActivity[t.id] || null,
      };
    });
    res.json(tenants);
  } catch (err) {
    next(err);
  }
});

router.get('/tenants/:id', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const snap = await tenantSnapshot(tenant.id, req.repos);
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

router.get('/tenants/:tenantId/pos-events', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenantId = req.params.tenantId;
    const events = await req.repos.posEvents.listByTenantId(tenantId);
    res.json(events);
  } catch (err) {
    next(err);
  }
});

router.post('/tenants', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const { name, contactEmail, planId, ownerName, ownerEmail, ownerPassword = 'changeme123' } = req.body || {};
    if (!name) return res.status(400).json({ message: 'Name is required' });
    const now = new Date().toISOString();
    const tenantId = uuid();
    const plans = await listPlans(req.repos);
    const defaultPlanId = planId || plans[0]?.id;
    await req.repos.tenants.create({
      id: tenantId,
      name,
      contactEmail: contactEmail || ownerEmail || '',
      planId: defaultPlanId,
      status: 'trial',
      createdAt: now,
      updatedAt: now,
    });
    if (defaultPlanId) {
      await req.repos.subscriptions.create(tenantId, {
        id: uuid(),
        tenantId,
        planId: defaultPlanId,
        status: 'trial',
        trialEndDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString(),
        nextBillingDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
        externalPaymentId: null,
        createdAt: now,
      });
    }
    if (ownerEmail) {
      const quotaMessage = await getTenantUserQuotaMessage(tenantId, req.repos);
      if (quotaMessage) {
        return res.status(400).json({ message: quotaMessage });
      }
      await req.repos.users.create({
        id: uuid(),
        name: ownerName || `${name} Owner`,
        email: ownerEmail,
        passwordHash: bcrypt.hashSync(ownerPassword, 10),
        role: 'business_user',
        tenantId,
        createdAt: now,
      });
    }
    logAudit('admin.tenant.create', { tenantId, userId: req.user.id, meta: { name } });
    res.status(201).json({ id: tenantId });
  } catch (err) {
    next(err);
  }
});

router.patch('/tenants/:id', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const updates = {};
    if (req.body.status) updates.status = req.body.status;
    if (req.body.planId) updates.planId = req.body.planId;
    updates.updatedAt = new Date().toISOString();
    const updated = await req.repos.tenants.update(tenant.id, updates);
    logAudit('admin.tenant.update', { tenantId: tenant.id, userId: req.user.id, meta: { status: updates.status || tenant.status, planId: updates.planId || tenant.planId } });
    res.json(updated || { ...tenant, ...updates });
  } catch (err) {
    next(err);
  }
});

router.patch('/tenants/:id/subscription-status', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) return res.status(404).json({ success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' } });
    const subscription = await req.repos.subscriptions.getByTenantId(tenant.id);
    if (!subscription) {
      return res.status(404).json({ success: false, error: { code: 'SUBSCRIPTION_NOT_FOUND', message: 'Subscription not found' } });
    }
    const { status, reason } = req.body || {};
    const statusNormalized = String(status || '').toLowerCase();
    if (!allowedSubscriptionStatuses.includes(statusNormalized)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_STATUS', message: 'Invalid subscription status' } });
    }
    const prev = subscription.status;
    const updatedAt = new Date().toISOString();
    const updatedSub = await req.repos.subscriptions.update(subscription.id, { status: statusNormalized, updatedAt }) || { ...subscription, status: statusNormalized, updatedAt };
    await req.repos.tenants.update(tenant.id, { status: statusNormalized, updatedAt });
    logAudit('admin.subscription.status', {
      userId: req.user.id,
      tenantId: tenant.id,
      meta: { from: prev, to: statusNormalized, reason: reason || null },
    });
    res.json({ subscription: updatedSub });
  } catch (err) {
    next(err);
  }
});

router.patch('/tenants/:tenantId/assign-plan', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const { tenantId } = req.params;
    const { planId, startDate, endDate } = req.body || {};
    if (!tenantId) return res.status(400).json({ message: 'tenantId required' });
    if (!planId) return res.status(400).json({ message: 'planId required' });

    const prisma = getPrisma();
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan) return res.status(404).json({ message: 'Plan not found' });

    const now = new Date();
    const renewal = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30);
    const existing = await prisma.subscription.findFirst({
      where: { tenantId, status: 'active' },
      orderBy: { createdAt: 'desc' },
    });

    let subscription = null;
    if (existing) {
      subscription = await prisma.subscription.update({
        where: { id: existing.id },
        data: {
          planId,
          status: 'active',
          startsAt: existing.startsAt || startDate || now,
          nextBillingDate: endDate || renewal,
          updatedAt: now,
        },
      });
    } else {
      subscription = await prisma.subscription.create({
        data: {
          tenantId,
          planId,
          status: 'active',
          startsAt: startDate || now,
          nextBillingDate: endDate || renewal,
          createdAt: now,
          updatedAt: now,
          billingMethod: 'manual',
          billingCycleDays: 30,
        },
      });
    }

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { planId, status: 'active', updatedAt: now },
    });

    res.json({ success: true, message: 'Plan assigned successfully', subscription });
  } catch (err) {
    next(err);
  }
});

async function createManualPayment({ tenant, body, user, repos }) {
  const {
    planId,
    amount,
    amountCents,
    currency,
    method = 'manual',
    billingCycleDays = 30,
    paidAt,
    reference,
    notes,
    type = 'manual',
  } = body || {};
  const paidDate = paidAt ? new Date(paidAt) : new Date();
  const plans = await listPlans(repos);
  const plan = planId ? plans.find((p) => p.id === planId) : plans.find((p) => p.id === tenant.planId) || plans[0];
  if (!plan) {
    return { error: { status: 400, body: { code: 'PLAN_NOT_FOUND', message: 'Plan not found' } } };
  }
  const amtCents = amountCents !== undefined
    ? Number(amountCents)
    : amount !== undefined
    ? Math.round(Number(amount) * 100)
    : Math.round((plan.price || 0) * 100);
  if (!amtCents || amtCents <= 0 || Number.isNaN(amtCents)) {
    return { error: { status: 400, body: { code: 'INVALID_AMOUNT', message: 'Amount must be greater than zero' } } };
  }
  const cycleDays = Number(billingCycleDays) || 30;
  let subscription = await repos.subscriptions.getByTenantId(tenant.id);
  const nextBillingDate = new Date(paidDate.getTime() + 1000 * 60 * 60 * 24 * cycleDays).toISOString();
  if (!subscription) {
    subscription = await repos.subscriptions.create(tenant.id, {
      id: uuid(),
      tenantId: tenant.id,
      planId: plan.id,
      status: 'active',
      billingMethod: method,
      billingCycleDays: cycleDays,
      trialEndDate: null,
      nextBillingDate,
      externalPaymentId: null,
      createdAt: paidDate.toISOString(),
    });
  } else {
    const updates = {
      planId: plan.id,
      status: 'active',
      billingMethod: method,
      billingCycleDays: cycleDays || subscription.billingCycleDays || 30,
      nextBillingDate,
      trialEndDate: null,
      updatedAt: new Date().toISOString(),
    };
    subscription = await repos.subscriptions.update(subscription.id, updates) || { ...subscription, ...updates };
  }
  await repos.tenants.update(tenant.id, { planId: plan.id, status: 'active', updatedAt: new Date().toISOString() });
  await repos.paymentRecords.create(tenant.id, {
    id: uuid(),
    tenantId: tenant.id,
    planId: plan.id,
    amountCents: amtCents,
    currency: currency || 'TTD',
    status: 'paid',
    type,
    method,
    reference: reference || null,
    notes: notes || null,
    createdAt: paidDate.toISOString(),
  });
  await safeCreateInvoice(repos, tenant.id, {
    id: uuid(),
    tenantId: tenant.id,
    planId: plan.id,
    status: 'paid',
    totalCents: amtCents,
    createdAt: paidDate.toISOString(),
    dueDate: paidDate.toISOString(),
  });
  logAudit('admin.manualPayment.create', {
    userId: user?.id || null,
    tenantId: tenant.id,
    meta: {
      planId: plan.id,
      amountCents: amtCents,
      currency: currency || 'TTD',
      billingCycleDays: cycleDays,
      method,
      reference: reference || null,
    },
  });
  return { snapshot: await tenantSnapshot(tenant.id, repos) };
}

router.post('/tenants/:id/manual-payment', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const result = await createManualPayment({ tenant, body: req.body, user: req.user, repos: req.repos });
    if (result.error) return res.status(result.error.status).json(result.error.body);
    res.json(result.snapshot);
  } catch (err) {
    next(err);
  }
});

router.post('/tenants/:id/payments/manual', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' } });
    }
    const result = await createManualPayment({ tenant, body: req.body, user: req.user, repos: req.repos });
    if (result.error) return res.status(result.error.status).json(result.error.body);
    res.json(result.snapshot);
  } catch (err) {
    next(err);
  }
});

router.get('/plans', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const plans = await listPlans(req.repos);
    res.json(plans);
  } catch (err) {
    next(err);
  }
});

router.get('/plan-requests', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const status = req.query.status || undefined;
    const requests = await req.repos.planRequests.listAll({ status });
    const tenants = await req.repos.tenants.list();
    const plans = await listPlans(req.repos);
    const planMap = Object.fromEntries(plans.map((p) => [p.id, p]));
    const enriched = requests.map((r) => {
      const tenant = tenants.find((t) => t.id === r.tenantId);
      return {
        ...r,
        tenantName: tenant?.name || r.tenantId,
        requestedPlanName: planMap[r.requestedPlanId]?.name || r.requestedPlanId,
        currentPlanName: tenant ? (planMap[tenant.planId]?.name || tenant.planId) : null,
      };
    });
    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

router.post('/plan-requests/:id/approve', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const request = await req.repos.planRequests.getById(req.params.id);
    if (!request) return res.status(404).json({ message: 'Request not found' });
    if (request.status !== 'PENDING') return res.status(400).json({ message: 'Request already processed' });
    const tenant = await req.repos.tenants.getById(request.tenantId);
    if (!tenant) return res.status(404).json({ message: 'Tenant not found' });
    const plans = await listPlans(req.repos);
    const plan = plans.find((p) => p.id === request.requestedPlanId);
    if (!plan) return res.status(400).json({ message: 'Plan not found' });

    await req.repos.tenants.update(tenant.id, { planId: plan.id, status: 'active' });
    if (req.repos.subscriptions?.getByTenantId) {
      const sub = await req.repos.subscriptions.getByTenantId(tenant.id);
      const payload = {
        tenantId: tenant.id,
        planId: plan.id,
        status: 'active',
        billingMethod: 'offline',
        billingCycleDays: 30,
        updatedAt: new Date().toISOString(),
        nextBillingDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
      };
      if (sub) {
        await req.repos.subscriptions.update(sub.id, payload);
      } else if (req.repos.subscriptions.create) {
        await req.repos.subscriptions.create(tenant.id, { id: uuid(), ...payload, createdAt: new Date().toISOString() });
      }
    }
    if (req.repos.paymentRecords?.create) {
      const amountCents = Math.round(((plan.price || 0) * 100));
      await req.repos.paymentRecords.create(tenant.id, {
        id: uuid(),
        planId: plan.id,
        amountCents,
        currency: 'USD',
        status: 'paid',
        type: 'activation',
        method: 'offline',
        reference: `plan-request-${request.id}`,
        notes: 'Manual plan activation (offline)',
        createdAt: new Date().toISOString(),
      });
    }

    const updated = await req.repos.planRequests.updateStatus(request.id, 'APPROVED', { approvedByAdminId: req.user.id });
    logAudit('plan.request.approve', { tenantId: tenant.id, userId: req.user.id, meta: { requestId: request.id, planId: plan.id } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post('/plan-requests/:id/reject', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const request = await req.repos.planRequests.getById(req.params.id);
    if (!request) return res.status(404).json({ message: 'Request not found' });
    if (request.status !== 'PENDING') return res.status(400).json({ message: 'Request already processed' });
    const updated = await req.repos.planRequests.updateStatus(request.id, 'REJECTED', { approvedByAdminId: req.user.id });
    logAudit('plan.request.reject', { tenantId: request.tenantId, userId: req.user.id, meta: { requestId: request.id } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post('/plans', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const {
      name,
      price = 0,
      features = [],
      limits = {},
      maxRegistersPerLocation = null,
      maxCamerasPerLocation = null,
      maxCameraPerLocation = null,
      maxLocations = null,
      maxUsers = null,
      monthlyAnalyzeLimit = null,
      monthlyTwelveLabsMinutes = null,
      isActive = true,
      canUseAnalyze,
      canUseTwelveLabs,
      canUseWhatsAppAlerts,
      canUseKnowledgeBase,
      canUseReports,
      canUseAiSummaries,
    } = req.body || {};
    if (!name) return res.status(400).json({ message: 'Name is required' });
    const now = new Date().toISOString();
    const normalizedFeatures = Array.isArray(features) ? JSON.stringify(features) : features;
    const plan = await req.repos.plans.create({
      id: uuid(),
      name,
      price,
      features: normalizedFeatures,
      limits,
      isActive,
      canUseAnalyze,
      canUseTwelveLabs,
      canUseWhatsAppAlerts,
      canUseKnowledgeBase,
      canUseReports,
      canUseAiSummaries,
      maxRegistersPerLocation: maxRegistersPerLocation ?? limits.registers ?? null,
      maxCamerasPerLocation: maxCameraPerLocation ?? maxCamerasPerLocation ?? null,
      maxCameraPerLocation: maxCameraPerLocation ?? maxCamerasPerLocation ?? null,
      maxLocations,
      maxUsers,
      monthlyAnalyzeLimit,
      monthlyTwelveLabsMinutes,
      createdAt: now,
      updatedAt: now,
    });
    logAudit('admin.plan.create', { userId: req.user.id, meta: { planId: plan.id } });
    res.status(201).json(plan);
  } catch (err) {
    next(err);
  }
});

router.patch('/plans/:id', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const plan = await req.repos.plans.getById(req.params.id);
    if (!plan) return res.status(404).json({ message: 'Plan not found' });
    const updates = {};
    if (req.body.name) updates.name = req.body.name;
    if (req.body.price !== undefined) updates.price = req.body.price;
    if (req.body.features) updates.features = Array.isArray(req.body.features) ? JSON.stringify(req.body.features) : req.body.features;
    if (req.body.limits) updates.limits = req.body.limits;
    if (req.body.isActive !== undefined) updates.isActive = req.body.isActive;
    if (req.body.canUseAnalyze !== undefined) updates.canUseAnalyze = req.body.canUseAnalyze;
    if (req.body.canUseTwelveLabs !== undefined) updates.canUseTwelveLabs = req.body.canUseTwelveLabs;
    if (req.body.canUseWhatsAppAlerts !== undefined) updates.canUseWhatsAppAlerts = req.body.canUseWhatsAppAlerts;
    if (req.body.canUseKnowledgeBase !== undefined) updates.canUseKnowledgeBase = req.body.canUseKnowledgeBase;
    if (req.body.canUseReports !== undefined) updates.canUseReports = req.body.canUseReports;
    if (req.body.canUseAiSummaries !== undefined) updates.canUseAiSummaries = req.body.canUseAiSummaries;
    if (req.body.maxLocations !== undefined) updates.maxLocations = req.body.maxLocations;
    if (req.body.maxUsers !== undefined) updates.maxUsers = req.body.maxUsers;
    if (req.body.monthlyAnalyzeLimit !== undefined) updates.monthlyAnalyzeLimit = req.body.monthlyAnalyzeLimit;
    if (req.body.monthlyTwelveLabsMinutes !== undefined) updates.monthlyTwelveLabsMinutes = req.body.monthlyTwelveLabsMinutes;
    if (req.body.maxRegistersPerLocation !== undefined) {
      updates.maxRegistersPerLocation = req.body.maxRegistersPerLocation;
    } else if (!plan.maxRegistersPerLocation && (updates.limits?.registers || plan.limits?.registers)) {
      updates.maxRegistersPerLocation = updates.limits?.registers || plan.limits?.registers;
    }
    if (req.body.maxCamerasPerLocation !== undefined) {
      updates.maxCamerasPerLocation = req.body.maxCamerasPerLocation;
      updates.maxCameraPerLocation = req.body.maxCamerasPerLocation;
    }
    if (req.body.maxCameraPerLocation !== undefined) {
      updates.maxCameraPerLocation = req.body.maxCameraPerLocation;
      if (updates.maxCamerasPerLocation === undefined) {
        updates.maxCamerasPerLocation = req.body.maxCameraPerLocation;
      }
    }
    updates.updatedAt = new Date().toISOString();
    const updated = await req.repos.plans.update(plan.id, updates);
    logAudit('admin.plan.update', { userId: req.user.id, meta: { planId: plan.id } });
    res.json(updated || { ...plan, ...updates });
  } catch (err) {
    next(err);
  }
});

router.delete('/plans/:id', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const plan = await req.repos.plans.getById(req.params.id);
    if (!plan) return res.status(404).json({ message: 'Plan not found' });
    const [tenants, subs] = await Promise.all([
      req.repos.tenants.list(),
      req.repos.subscriptions.listAll ? req.repos.subscriptions.listAll() : [],
    ]);
    const usedByTenant = tenants.some((t) => t.planId === plan.id);
    const usedBySub = subs.some((s) => s.planId === plan.id);
    if (usedByTenant || usedBySub) {
      return res.status(400).json({ message: 'Plan in use by tenants/subscriptions; cannot delete' });
    }
    await req.repos.plans.delete(plan.id);
    logAudit('admin.plan.delete', { userId: req.user.id, meta: { planId: plan.id } });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
router.get('/analytics', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenantsList = await req.repos.tenants.list();
    const tenants = tenantsList.length;
    const active = tenantsList.filter((t) => t.status === 'active').length;
    const trial = tenantsList.filter((t) => t.status === 'trial').length;
    const [totalEvents, registers, suspicious, alertRules, locations] = await Promise.all([
      req.repos.posEvents.countAll(),
      req.repos.registers.listAll(),
      req.repos.suspiciousEvents.listAll(),
      req.repos.alertRules.listAll ? req.repos.alertRules.listAll() : [],
      req.repos.locations.listAll ? req.repos.locations.listAll() : [],
    ]);
    const totalSuspicious = suspicious.length;
    const featureUsage = {
      alerts: alertRules.length,
      locations: locations.length,
      registers: registers.length,
    };
    res.json({ tenants, active, trial, totalEvents, totalSuspicious, featureUsage });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/revenue', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const payments = await getPaymentsWithFallback(req.repos);
    const [tenants, plans] = await Promise.all([
      req.repos.tenants.list(),
      listPlans(req.repos),
    ]);
    const currency = payments[0]?.currency || 'USD';
    const now = new Date();
    const startCurrent = new Date(now.getFullYear(), now.getMonth(), 1);
    const startPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const startNext = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const sumAmount = (records) => records.reduce((sum, p) => sum + (p.amountCents || 0), 0);

    const paymentsThisMonth = payments.filter((p) => new Date(p.createdAt) >= startCurrent && new Date(p.createdAt) < startNext);
    const paymentsLastMonth = payments.filter((p) => new Date(p.createdAt) >= startPrev && new Date(p.createdAt) < startCurrent);

    const totalRevenueThisMonth = sumAmount(paymentsThisMonth);
    const totalRevenueLastMonth = sumAmount(paymentsLastMonth);
    const monthOverMonth = totalRevenueLastMonth ? ((totalRevenueThisMonth - totalRevenueLastMonth) / totalRevenueLastMonth) : null;

    const revenueByPlanThisMonth = paymentsThisMonth.reduce((acc, p) => {
      const plan = plans.find((pl) => pl.id === p.planId);
      const key = plan ? plan.name : p.planId || 'Unknown';
      acc[key] = (acc[key] || 0) + (p.amountCents || 0);
      return acc;
    }, {});

    const revenueTimeline = {};
    paymentsThisMonth.forEach((p) => {
      const day = new Date(p.createdAt).toISOString().slice(0, 10);
      revenueTimeline[day] = (revenueTimeline[day] || 0) + (p.amountCents || 0);
    });

    const recentPayments = payments
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10)
      .map((p) => {
        const tenant = tenants.find((t) => t.id === p.tenantId);
        const plan = plans.find((pl) => pl.id === p.planId);
        return {
          id: p.id,
          tenantId: p.tenantId,
          tenantName: tenant ? tenant.name : 'Unknown tenant',
          planName: plan ? plan.name : p.planId,
          amountCents: p.amountCents,
          currency: p.currency || currency,
          status: p.status || 'paid',
          createdAt: p.createdAt,
        };
      });

    const activationsThisMonth = paymentsThisMonth.filter((p) => p.type === 'activation' || p.status === 'activation').length;
    const { trialTenants, paidTenants } = await getSubscriptionCounts(req.repos);

    res.json({
      currency,
      totalRevenueThisMonth,
      totalRevenueLastMonth,
      monthOverMonth,
      revenueByPlanThisMonth,
      revenueTimeline,
      recentPayments,
      activationsThisMonth,
      trialTenants,
      paidTenants,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/revenue-overview', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const payments = await getPaymentsWithFallback(req.repos);
    const currency = payments[0]?.currency || 'USD';
    const totalRevenue = payments.reduce((sum, p) => sum + (p.amountCents || 0), 0);
    const { paidTenants, trialTenants } = await getSubscriptionCounts(req.repos);
    res.json({ currency, totalRevenue, paidTenants, trialTenants });
  } catch (err) {
    next(err);
  }
});

router.get('/recent-payments', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const payments = await getPaymentsWithFallback(req.repos);
    const [tenants, plans] = await Promise.all([req.repos.tenants.list(), listPlans(req.repos)]);
    const result = payments
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20)
      .map((p) => {
        const tenant = tenants.find((t) => t.id === p.tenantId);
        const plan = plans.find((pl) => pl.id === p.planId);
        return {
          ...p,
          tenantName: tenant ? tenant.name : 'Unknown tenant',
          planName: plan ? plan.name : p.planId,
        };
      });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/tool-usage', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [usage, tenants] = await Promise.all([
      req.repos.toolUsage.listAll ? req.repos.toolUsage.listAll() : [],
      req.repos.tenants.list(),
    ]);
    const activeTenants = tenants.filter((t) => t.status === 'active');
    const activeCount = activeTenants.length || 1;
    const toolLabels = {
      pos_monitoring: 'POS Monitoring',
      suspicious_events: 'Suspicious Events',
      alerts: 'Alerts',
      reports: 'Reports & Analytics',
      highlight_reel: 'Highlight Reel',
      docs_onboarding: 'Docs: Onboarding',
      docs_billing: 'Docs: Billing',
      docs_integration: 'Docs: Integration',
      notifications_settings: 'Notification Settings',
      reports_locations: 'Location Reports',
      analyze: 'Analyze',
      vision: 'Vision / 12Labs',
      ai_summaries: 'AI Summaries',
      ai_clip_annotations: 'AI Clip Annotations',
      admin_performance: 'Admin Performance',
      admin_notifications: 'Admin Notifications',
      admin_ai_analytics: 'Admin AI Analytics',
      admin_locations_analytics: 'Admin Locations',
    };
    const aggregated = {};
    usage.forEach((u) => {
      aggregated[u.toolKey] = aggregated[u.toolKey] || { toolKey: u.toolKey, tenants: new Set(), totalCount: 0 };
      aggregated[u.toolKey].tenants.add(u.tenantId);
      aggregated[u.toolKey].totalCount += u.count || 0;
    });
    const tools = Object.entries(toolLabels).map(([toolKey, label]) => {
      const entry = aggregated[toolKey];
      const tenantCount = entry ? entry.tenants.size : 0;
      return {
        toolKey,
        label,
        tenantCount,
        percentOfActive: Math.round((tenantCount / activeCount) * 100),
        totalCount: entry ? entry.totalCount : 0,
      };
    });
    const totalUsage = tools.reduce((sum, t) => sum + t.totalCount, 0);
    res.json({ totalUsage, tools, activeTenants: activeCount });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/locations', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [tenants, locs] = await Promise.all([
      req.repos.tenants.list(),
      req.repos.locations.listAll ? req.repos.locations.listAll() : [],
    ]);
    const [suspicious, events] = await Promise.all([
      req.repos.suspiciousEvents.listAll(),
      req.repos.posEvents.listAll(),
    ]);
    const topLocations = locs.map((loc) => {
      const locEvents = events.filter((e) => e.locationId === loc.id);
      const locSuspicious = suspicious.filter((s) => s.locationId === loc.id);
      const rate = locEvents.length ? Math.round((locSuspicious.length / locEvents.length) * 100) : 0;
      return {
        locationId: loc.id,
        locationName: loc.name,
        tenantId: loc.tenantId,
        tenantName: tenants.find((t) => t.id === loc.tenantId)?.name || 'Unknown',
        eventCount: locEvents.length,
        suspiciousCount: locSuspicious.length,
        suspiciousRate: rate,
      };
    }).sort((a, b) => b.suspiciousRate - a.suspiciousRate).slice(0, 10);
    res.json({ topLocations });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/subscription-summary', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenants = await req.repos.tenants.list();
    const statusCounts = tenants.reduce((acc, t) => {
      const key = t.status || 'unknown';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const now = new Date();
    const startCurrent = new Date(now.getFullYear(), now.getMonth(), 1);
    const trialsStartedThisMonth = tenants.filter((t) => t.status === 'trial' && new Date(t.createdAt) >= startCurrent).length;
    const conversionsThisMonth = tenants.filter((t) => t.status === 'active' && new Date(t.createdAt) >= startCurrent).length;
    const conversionRate = trialsStartedThisMonth ? Math.round((conversionsThisMonth / trialsStartedThisMonth) * 100) : 0;

    res.json({
      statusCounts,
      trialsStartedThisMonth,
      conversionsThisMonth,
      conversionRate,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/top-tenants', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const payments = await getPaymentsWithFallback(req.repos);
    const [events, suspicious, tenants, plans] = await Promise.all([
      req.repos.posEvents.listAll(),
      req.repos.suspiciousEvents.listAll(),
      req.repos.tenants.list(),
      listPlans(req.repos),
    ]);
    const byRevenueMap = {};
    payments.forEach((p) => {
      byRevenueMap[p.tenantId] = (byRevenueMap[p.tenantId] || 0) + (p.amountCents || 0);
    });
    const byRevenue = Object.entries(byRevenueMap)
      .map(([tenantId, amount]) => {
        const tenant = tenants.find((t) => t.id === tenantId);
        const plan = plans.find((pl) => pl.id === (tenant ? tenant.planId : null));
        return { tenantId, tenantName: tenant ? tenant.name : 'Unknown', planName: plan ? plan.name : '-', amountCents: amount };
      })
      .sort((a, b) => b.amountCents - a.amountCents)
      .slice(0, 5);

    const now = new Date();
    const startCurrent = new Date(now.getFullYear(), now.getMonth(), 1);
    const byActivityMap = {};
    events.forEach((e) => {
      if (new Date(e.timestamp) >= startCurrent) {
        byActivityMap[e.tenantId] = (byActivityMap[e.tenantId] || 0) + 1;
      }
    });
    const byActivity = Object.entries(byActivityMap)
      .map(([tenantId, count]) => {
        const tenant = tenants.find((t) => t.id === tenantId);
        const plan = plans.find((pl) => pl.id === (tenant ? tenant.planId : null));
        return { tenantId, tenantName: tenant ? tenant.name : 'Unknown', planName: plan ? plan.name : '-', eventCount: count };
      })
      .sort((a, b) => b.eventCount - a.eventCount)
      .slice(0, 5);

    res.json({ byRevenue, byActivity });
  } catch (err) {
    next(err);
  }
});

router.get('/system-health', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const now = new Date();
    const events = await req.repos.posEvents.listAll();
    const issues = events.length ? [] : ['No POS events received yet'];
    const lastEventReceivedAt = events.reduce((latest, e) => {
      const ts = e.timestamp ? new Date(e.timestamp).toISOString() : null;
      if (!ts) return latest;
      if (!latest || new Date(ts) > new Date(latest)) return ts;
      return latest;
    }, null);
    const heartbeat = {
      status: issues.length ? 'degraded' : 'ok',
      checkedAt: now.toISOString(),
      lastEventReceivedAt,
      issues,
    };
    res.json(heartbeat);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/performance', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const metrics = req.repos.metrics?.getAll ? await req.repos.metrics.getAll() : {};
    const api = metrics.api || {};
    const computeP95 = (samples) => {
      if (!samples.length) return 0;
      const sorted = samples.slice().sort((a, b) => a - b);
      const idx = Math.max(0, Math.floor(sorted.length * 0.95) - 1);
      return sorted[idx];
    };
    const routeTable = Object.entries(api).map(([key, entry]) => {
      const avg = entry.count ? entry.totalMs / entry.count : 0;
      return {
        route: key,
        count: entry.count,
        avgMs: Math.round(avg),
        p95Ms: Math.round(computeP95(entry.samples || [])),
        lastRequestAt: entry.lastRequestAt,
      };
    });
    const clipProcessing = Array.isArray(metrics.clipProcessing) ? metrics.clipProcessing : (metrics.clipProcessing || []);
    const clipSamples = clipProcessing.map((c) => c.durationMs);
    const clipAvg = clipSamples.length ? clipSamples.reduce((s, v) => s + v, 0) / clipSamples.length : 0;
    const clipP95 = computeP95(clipSamples);
    const tenantLoad = {};
    clipProcessing.forEach((c) => {
      tenantLoad[c.tenantId] = (tenantLoad[c.tenantId] || 0) + 1;
    });
    const events = await req.repos.posEvents.listAll();
    const suspicious = await req.repos.suspiciousEvents.listAll();
    const todayString = new Date().toDateString();
    const eventsTodayByTenant = events.reduce((acc, e) => {
      if (new Date(e.timestamp).toDateString() === todayString) {
        acc[e.tenantId] = (acc[e.tenantId] || 0) + 1;
      }
      return acc;
    }, {});
    const queueMetrics = {};
    const tenants = await req.repos.tenants.list();
    tenants.forEach((t) => {
      const pending = suspicious.filter((s) => s.tenantId === t.id && s.status !== 'reviewed').length;
      const todayEvents = eventsTodayByTenant[t.id] || 0;
      queueMetrics[t.id] = {
        pending,
        eventsToday: todayEvents,
        spike: todayEvents > 50,
      };
    });
    const slowestEndpoints = routeTable.slice().sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 5);
    const heaviestTenants = Object.entries(tenantLoad)
      .map(([tenantId, count]) => {
        const tenant = tenants.find((t) => t.id === tenantId);
        return { tenantId, tenantName: tenant ? tenant.name : tenantId, clips: count };
      })
      .sort((a, b) => b.clips - a.clips)
      .slice(0, 5);
    res.json({
      routes: routeTable,
      clipProcessing: { avgMs: Math.round(clipAvg), p95Ms: Math.round(clipP95), samples: clipProcessing || [] },
      tenantLoad,
      queueMetrics,
      slowestEndpoints,
      heaviestTenants,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/incidents', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const cacheKey = `incidents-analytics:${JSON.stringify(req.query || {})}`;
    const cached = cache.get(cacheKey);
    if (cached) return ok(res, cached);
    const { tenantId, dateFrom, dateTo } = req.query;
    const items = req.repos.aiAnalysisItems?.listAll ? await req.repos.aiAnalysisItems.listAll() : [];
    const alerts = req.repos.notificationLogs?.listAll
      ? await req.repos.notificationLogs.listAll({ tenantId: tenantId || undefined, channel: 'web', since: dateFrom, until: dateTo, limit: 10000 })
      : [];
    const withinRange = (ts) => {
      const dt = new Date(ts);
      if (dateFrom && dt < new Date(dateFrom)) return false;
      if (dateTo && dt > new Date(dateTo)) return false;
      return true;
    };
    const summary = {};
    (items || []).forEach((i) => {
      if (tenantId && i.tenantId !== tenantId) return;
      const stamp = i.eventTimestamp || i.createdAt || i.timestamp || i.updatedAt;
      if (!stamp || !withinRange(stamp)) return;
      const day = new Date(stamp).toISOString().slice(0, 10);
      summary[day] = summary[day] || { date: day, incidentCount: 0, alertCount: 0 };
      summary[day].incidentCount += 1;
    });
    (alerts || []).forEach((a) => {
      if (tenantId && a.tenantId !== tenantId) return;
      const stamp = a.createdAt || a.timestamp;
      if (!stamp || !withinRange(stamp)) return;
      const day = new Date(stamp).toISOString().slice(0, 10);
      summary[day] = summary[day] || { date: day, incidentCount: 0, alertCount: 0 };
      summary[day].alertCount += 1;
    });
    const itemsOut = Object.values(summary).sort((a, b) => (a.date > b.date ? 1 : -1));
    const response = { items: itemsOut, total: itemsOut.length, hasMore: false };
    cache.set(cacheKey, response, 15000);
    return ok(res, response);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/alerts-summary', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const cacheKey = `alerts-summary:${JSON.stringify(req.query || {})}`;
    const cached = cache.get(cacheKey);
    if (cached) return ok(res, cached);
    const { tenantId, from, to } = req.query;
    const logs = req.repos.notificationLogs?.listAll
      ? await req.repos.notificationLogs.listAll({
        tenantId: tenantId || undefined,
        since: from,
        until: to,
        limit: 10000,
      })
      : [];
    const withinRange = (ts) => {
      const dt = new Date(ts);
      if (from && dt < new Date(from)) return false;
      if (to && dt > new Date(to)) return false;
      return true;
    };
    const summary = {};
    (logs || []).forEach((log) => {
      if (tenantId && log.tenantId !== tenantId) return;
      const stamp = log.createdAt || log.timestamp;
      if (!stamp || !withinRange(stamp)) return;
      const day = new Date(stamp).toISOString().slice(0, 10);
      const sev = (log.severity || '').toLowerCase() || 'unknown';
      const channel = (log.channel || 'unknown').toLowerCase();
      summary[day] = summary[day] || { date: day, totalAlerts: 0, bySeverity: {}, byChannel: {} };
      summary[day].totalAlerts += 1;
      summary[day].bySeverity[sev] = (summary[day].bySeverity[sev] || 0) + 1;
      summary[day].byChannel[channel] = (summary[day].byChannel[channel] || 0) + 1;
    });
    const items = Object.values(summary).sort((a, b) => (a.date > b.date ? 1 : -1));
    const response = { items, total: items.length, hasMore: false };
    cache.set(cacheKey, response, 15000);
    return ok(res, response);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/telemetry-health', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const cacheKey = 'telemetry-health';
    const cached = cache.get(cacheKey);
    if (cached) return ok(res, cached);
    const toolUsageHealth = req.repos.toolUsage?.getHealth ? req.repos.toolUsage.getHealth() : { mode: 'memory', lastError: 'no repo' };
    const metricsHealth = req.repos.metrics?.getHealth ? req.repos.metrics.getHealth() : { mode: 'memory', lastError: 'no repo' };
    const alertsHealth = req.repos.notificationLogs?.getHealth ? req.repos.notificationLogs.getHealth() : { mode: 'memory', lastError: 'no repo' };
    const analyzeHealth = getAnalyzeRunLogHealth ? getAnalyzeRunLogHealth() : { mode: 'memory', lastError: 'no repo' };
    const usageHealth = getTwelveLabsUsageHealth ? getTwelveLabsUsageHealth() : { mode: 'memory', lastError: 'no repo' };
    const notificationHealth = req.repos.notificationLogs?.getHealth ? req.repos.notificationLogs.getHealth() : { mode: 'memory', lastError: 'no repo' };
    const format = (name, health) => ({
      mode: health.mode,
      status: health.mode === 'prisma' && !health.lastError ? 'ok' : 'degraded',
      lastError: health.lastError || null,
      suggestion: health.mode === 'store' && (health.lastError || '').toLowerCase().includes('not found')
        ? `Run Prisma migrations to enable DB-backed ${name}.`
        : null,
    });
    const response = {
      version: TELEMETRY_VERSION,
      subsystems: {
        toolUsage: format('tool usage', toolUsageHealth),
        metrics: format('metrics', metricsHealth),
        analyzeRunLogs: format('analyze run logs', analyzeHealth),
        twelveLabsUsageLogs: format('12Labs usage logs', usageHealth),
        alertsAnalytics: format('alerts analytics', alertsHealth),
        notificationLogs: format('notification logs', notificationHealth),
      },
    };
    cache.set(cacheKey, response, 5000);
    return ok(res, response);
  } catch (err) {
    next(err);
  }
});

router.post('/telemetry/backfill', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const { scope, dryRun } = req.body || {};
    const scopes = Array.isArray(scope) && scope.length ? scope : ['analyzeRunLogs', 'alerts', 'twelveLabsUsage'];
    const result = await backfillTelemetry({ scope: scopes, dryRun: Boolean(dryRun) });
    // Response shape: { dryRun, scope, results: { analyzeRunLogs: { created/wouldCreate, skipped..., errors }, ... } }
    return ok(res, result);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/insights', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const cacheKey = 'admin-insights';
    const cached = cache.get(cacheKey);
    if (cached) return ok(res, cached);

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const tenants = await req.repos.tenants.list();
    const tenantMap = new Map(tenants.map((t) => [t.id, t]));

    const alerts = req.repos.notificationLogs?.listAll
      ? await req.repos.notificationLogs.listAll({ since: sevenDaysAgo.toISOString(), limit: 10000 })
      : [];
    const incidents = req.repos.aiAnalysisItems?.listAll ? await req.repos.aiAnalysisItems.listAll() : [];
    const runLogsResult = await listAnalyzeRunLogs({}, { page: 1, limit: 1000 });
    const runLogs = runLogsResult.items || [];
    const usageLogsResult = await listTwelveLabsUsageLogs({}, { page: 1, limit: 1000 });
    const usageLogs = usageLogsResult.items || [];
    const metrics = req.repos.metrics?.getAll ? await req.repos.metrics.getAll() : { clipProcessing: [] };

    // Top tenants by alert volume
    const alertCounts = {};
    alerts.forEach((a) => {
      alertCounts[a.tenantId] = (alertCounts[a.tenantId] || 0) + 1;
    });
    const topTenants = Object.entries(alertCounts)
      .map(([tenantId, count]) => ({
        tenantId,
        tenantName: tenantMap.get(tenantId)?.name || tenantId,
        alerts: count,
      }))
      .sort((a, b) => b.alerts - a.alerts)
      .slice(0, 5);

    // Top alert types (severity)
    const sevCounts = {};
    alerts.forEach((a) => {
      const sev = (a.severity || 'unknown').toLowerCase();
      sevCounts[sev] = (sevCounts[sev] || 0) + 1;
    });
    const topAlertTypes = Object.entries(sevCounts)
      .map(([severity, count]) => ({ severity, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Noisy cameras
    const camCounts = {};
    incidents.forEach((i) => {
      if (!i.cameraId) return;
      camCounts[i.cameraId] = (camCounts[i.cameraId] || 0) + 1;
    });
    const noisyCameras = Object.entries(camCounts)
      .map(([cameraId, count]) => ({ cameraId, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Analyze stats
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

    // TwelveLabs stats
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

    const correlations = computeCorrelations({
      alerts,
      usageLogs,
      runLogs,
      metrics,
      incidents,
      lookbackDays: 7,
    }).slice(0, 5);

    const response = {
      version: TELEMETRY_VERSION,
      topTenants,
      topAlertTypes,
      noisyCameras,
      analyzeStats,
      twelveLabsStats,
      correlations,
    };
    cache.set(cacheKey, response, 20000);
    return ok(res, response);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/predictive-signals', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const cacheKey = 'predictive-signals';
    const cached = cache.get(cacheKey);
    if (cached) return ok(res, cached);
    const response = await computePredictiveSignals({ repos: req.repos });
    cache.set(cacheKey, response, 20000);
    return ok(res, response);
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/predictive', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const signals = await computePredictiveSignals({ repos: req.repos });
    const result = await sendPredictiveNotifications(signals, { repos: req.repos });
    return ok(res, {
      totalSignalsProcessed: (signals.spikes || []).length + (signals.degradation || []).length + (signals.droughts || []).length + (signals.abnormalPatterns || []).length,
      totalNotificationsCreated: result.totalNotificationsCreated,
      messages: result.messages,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/tenant-usage', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenants = await req.repos.tenants.list();
    const { start, end } = (() => {
      const now = new Date();
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      const e = new Date(s);
      e.setMonth(e.getMonth() + 1);
      e.setMilliseconds(e.getMilliseconds() - 1);
      return { start: s, end: e };
    })();
    const runLogs = await listAnalyzeRunLogs({ dateFrom: start.toISOString(), dateTo: end.toISOString() }, { page: 1, limit: 20000 });
    const usageLogs = await listTwelveLabsUsageLogs({ dateFrom: start.toISOString(), dateTo: end.toISOString() }, { page: 1, limit: 20000 });
    const alerts = req.repos.notificationLogs?.listAll ? await req.repos.notificationLogs.listAll({ since: start.toISOString(), until: end.toISOString(), limit: 20000 }) : [];
    const byTenant = await Promise.all(tenants.map(async (t) => {
      const plan = t.planId && req.repos.plans?.getById ? await req.repos.plans.getById(t.planId) : null;
      const caps = getPlanCapabilities(plan);
      const runs = (runLogs.items || []).filter((r) => r.tenantId === t.id).length;
      const tl = (usageLogs.items || []).filter((u) => u.tenantId === t.id).length;
      const al = (alerts || []).filter((a) => a.tenantId === t.id).length;
      return {
        tenantId: t.id,
        tenantName: t.name,
        planId: t.planId,
        usage: {
          analyzeRunsThisMonth: runs,
          twelveLabsQueriesThisMonth: tl,
          alertsThisMonth: al,
        },
        limits: {
          analyzeRunsPerMonth: caps.analyzeRunsPerMonth,
          twelveLabsQueriesPerMonth: caps.twelveLabsQueriesPerMonth,
          alertsPerMonth: caps.alertsPerMonth,
        },
      };
    }));
    return ok(res, { items: byTenant, total: byTenant.length });
  } catch (err) {
    next(err);
  }
});

router.get('/billing/tenants', requireAuth, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const tenants = await req.repos.tenants.list();
  const plans = await (req.repos.plans.listAll ? req.repos.plans.listAll() : req.repos.plans.list());
  const subs = await (req.repos.subscriptions.listAll ? req.repos.subscriptions.listAll() : []);
  const planMap = new Map(plans.map((p) => [p.id, p]));
  const items = await Promise.all(tenants.map(async (t) => {
    const sub = subs.find((s) => s.tenantId === t.id) || null;
    const plan = planMap.get(t.planId) || null;
    const caps = getPlanCapabilities(plan);
    return {
      tenantId: t.id,
      tenantName: t.name,
      planId: t.planId,
      billingMode: t.billingMode || 'manual',
      billingStatus: t.billingStatus || t.status || 'inactive',
      stripeCustomerId: Boolean(t.stripeCustomerId),
      stripeSubscriptionId: Boolean(t.stripeSubscriptionId),
      subscriptionStatus: sub?.status || null,
      limits: {
        analyzeRunsPerMonth: caps.analyzeRunsPerMonth,
        twelveLabsQueriesPerMonth: caps.twelveLabsQueriesPerMonth,
        alertsPerMonth: caps.alertsPerMonth,
      },
    };
  }));
  return ok(res, { items, total: items.length, stripeReady });
}));

router.get('/analyze-runs', requireAuth, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const { tenantId, dateFrom, dateTo } = req.query;
  const mode = (req.query.mode || '').toUpperCase() || undefined;
  const page = parseInt(req.query.page || '1', 10);
  const limit = parseInt(req.query.limit || '50', 10);
  const result = await listAnalyzeRunLogs(
    { tenantId: tenantId || undefined, dateFrom, dateTo, mode },
    { page, limit },
  );
  return ok(res, result);
}));

router.get('/twelve-labs-usage', requireAuth, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const { tenantId, dateFrom, dateTo } = req.query;
  const mode = (req.query.mode || '').toUpperCase() || undefined;
  const page = parseInt(req.query.page || '1', 10);
  const limit = parseInt(req.query.limit || '50', 10);
  const result = await listTwelveLabsUsageLogs(
    { tenantId: tenantId || undefined, dateFrom, dateTo, mode },
    { page, limit },
  );
  return ok(res, result);
}));

router.get('/analytics/docs-usage', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [usage, tenants] = await Promise.all([
      req.repos.toolUsage.listAll ? req.repos.toolUsage.listAll() : [],
      req.repos.tenants.list(),
    ]);
    const docKeys = ['docs_onboarding', 'docs_billing', 'docs_integration'];
    const perDoc = docKeys.map((k) => ({
      toolKey: k,
      count: usage.filter((u) => u.toolKey === k).reduce((sum, u) => sum + (u.count || 0), 0),
    }));
    const byTenant = {};
    usage
      .filter((u) => docKeys.includes(u.toolKey))
      .forEach((u) => {
        byTenant[u.tenantId] = (byTenant[u.tenantId] || 0) + (u.count || 0);
      });
    const topTenants = Object.entries(byTenant)
      .map(([tenantId, count]) => ({ tenantId, tenantName: tenants.find((t) => t.id === tenantId)?.name || tenantId, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    res.json({ perDoc, topTenants });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications/logs', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const logs = req.repos.notificationLogs.listAll ? await req.repos.notificationLogs.listAll() : [];
    const sorted = logs.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 200);
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.get('/notifications/overview', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const providersReady = getProvidersReady();
    const logs = req.repos.notificationLogs.listAll ? await req.repos.notificationLogs.listAll() : [];
    const byChannel = logs.reduce((acc, l) => {
      acc[l.channel] = (acc[l.channel] || 0) + 1;
      return acc;
    }, {});
    const bySeverity = logs.reduce((acc, l) => {
      acc[l.severity] = (acc[l.severity] || 0) + 1;
      return acc;
    }, {});
    const tenants = await req.repos.tenants.list();
    const whatsappAlertTenants = tenants.filter((t) => canUseWhatsAppAlerts(t.id)).length;
    res.json({ byChannel, bySeverity, providersReady, whatsappAlertTenants });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications/usage', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [logs, tenants, subscriptions, plans] = await Promise.all([
      req.repos.notificationLogs.listAll ? req.repos.notificationLogs.listAll() : [],
      req.repos.tenants.list(),
      req.repos.subscriptions.listAll ? req.repos.subscriptions.listAll() : [],
      listPlans(req.repos),
    ]);
    const byTenant = {};
    logs.forEach((l) => {
      byTenant[l.tenantId] = byTenant[l.tenantId] || { sent: 0, failed: 0, suppressed: 0 };
      if (l.result === 'sent' || l.result === 'queued' || l.result === 'queued-demo') byTenant[l.tenantId].sent += 1;
      if (l.result === 'failed') byTenant[l.tenantId].failed += 1;
      if (l.result === 'suppressed') byTenant[l.tenantId].suppressed += 1;
    });
    const rows = Object.entries(byTenant).map(([tenantId, data]) => {
      const tenant = tenants.find((t) => t.id === tenantId);
      const subscription = subscriptions.find((s) => s.tenantId === tenantId);
      const plan = subscription ? plans.find((p) => p.id === subscription.planId) : null;
      return {
        tenantId,
        tenantName: tenant?.name || tenantId,
        ...data,
        limit: plan?.limits?.notificationLimitPerDay || 100,
        whatsappAllowed: canUseWhatsAppAlerts(tenantId),
      };
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const { action, tenantId, limit = 100, offset = 0 } = req.query;
    const logs = await req.repos.auditLogs.listAll({
      action: action || undefined,
      tenantId: tenantId || undefined,
      limit: Number(limit),
      offset: Number(offset),
    });
    await logAccessAudit(req, {
      action: auditActions.AUDIT_LOGS_VIEWED,
      entityType: 'auditLog',
      metadata: { count: logs.length, tenantId: tenantId || null },
    });
    res.json({ total: logs.length, items: logs });
  } catch (err) {
    next(err);
  }
});

router.get('/tenants/:id/audit-logs', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenant = await req.repos.tenants.getById(req.params.id);
    if (!tenant) return res.status(404).json({ success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' } });
    const { limit = 50, offset = 0 } = req.query;
    const logs = await req.repos.auditLogs.listByTenantId(tenant.id, { limit: Number(limit), offset: Number(offset) });
    const sorted = logs.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    await logAccessAudit(req, {
      action: auditActions.AUDIT_LOGS_VIEWED,
      entityType: 'auditLog',
      metadata: { count: sorted.length, tenantId: tenant.id },
    });
    res.json({ total: sorted.length, items: sorted });
  } catch (err) {
    next(err);
  }
});

router.get('/export/audit-logs', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  const { format = 'csv', tenantId, action, from, to } = req.query;
  const { from: boundedFrom, to: boundedTo } = enforceDateRange(from, to, 365);
  const limit = Math.min(2000, Math.max(1, parseInt(req.query.limit, 10) || 1000));
  try {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_REQUESTED,
      entityType: 'auditLog',
      metadata: { format, tenantId: tenantId || null },
    });
    const logs = await req.repos.auditLogs.listAll({
      action: action || undefined,
      tenantId: tenantId || undefined,
      since: boundedFrom || undefined,
      until: boundedTo || undefined,
      limit,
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
        entityType: 'auditLog',
        metadata: { format, rows: rows.length, tenantId: tenantId || null },
      });
      return res.json(rows);
    }
    const csv = toCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.csv"');
    await logAccessAudit(req, {
      action: auditActions.EXPORT_COMPLETED,
      entityType: 'auditLog',
      metadata: { format: 'csv', rows: rows.length, tenantId: tenantId || null },
    });
    return res.send(csv);
  } catch (err) {
    await logAccessAudit(req, {
      action: auditActions.EXPORT_FAILED,
      entityType: 'auditLog',
      metadata: { error: err?.message?.slice(0, 200) || 'export failed' },
    });
    next(err);
  }
});

router.post('/maintenance/cleanup-logs', requireAuth, requireRole('super_admin'), requirePermission('canRunCleanup'), asyncHandler(async (req, res) => {
  const result = await runCleanup({ repos: req.repos, initiatedBy: req.user.id });
  res.json({
    success: true,
    deleted: result.summary,
  });
}));

router.get('/maintenance/cleanup-logs/status', requireAuth, requireRole('super_admin'), requirePermission('canRunCleanup'), asyncHandler(async (_req, res) => {
  const status = getCleanupStatus();
  res.json(status || { status: 'never_run' });
}));

router.get('/config-status', requireAuth, requireRole('super_admin'), (req, res) => {
  const providersReady = getProvidersReady();
  res.json({
    stripeReady,
    smsReady: providersReady.sms,
    emailReady: providersReady.email,
    whatsappReady: providersReady.whatsapp,
    digestScheduler: true,
    jwtSecretSet: Boolean(process.env.JWT_SECRET),
  });
});

router.get('/payments', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const payments = req.repos.paymentRecords.listAll ? await req.repos.paymentRecords.listAll() : [];
    const sorted = payments.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.get('/invoices', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const invoices = await safeListInvoices(req.repos);
    const sorted = invoices.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/ai-usage', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const [usage, tenants] = await Promise.all([
      req.repos.toolUsage.listAll ? req.repos.toolUsage.listAll() : [],
      req.repos.tenants.list(),
    ]);
    const aiKeys = ['ai_clip_annotations', 'ai_summaries'];
    const perTenant = {};
    usage
      .filter((u) => aiKeys.includes(u.toolKey))
      .forEach((u) => {
        perTenant[u.tenantId] = perTenant[u.tenantId] || { tenantId: u.tenantId, clipAnnotations: 0, summaries: 0 };
        if (u.toolKey === 'ai_clip_annotations') perTenant[u.tenantId].clipAnnotations += u.count || 0;
        if (u.toolKey === 'ai_summaries') perTenant[u.tenantId].summaries += u.count || 0;
      });
    const rows = Object.values(perTenant).map((row) => ({
      ...row,
      tenantName: tenants.find((t) => t.id === row.tenantId)?.name || row.tenantId,
    }));
    res.json({ tenants: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/suspicious-pos', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenants = await req.repos.tenants.list();
    const suspicious = await req.repos.suspiciousEvents.listAll();
    const cameras = req.repos.cameras.listAll ? await req.repos.cameras.listAll() : [];
    const mappings = req.repos.cameraMappings.listAll ? await req.repos.cameraMappings.listAll() : [];
    const [registers, posIntegrations, locations] = await Promise.all([
      req.repos.registers.listAll(),
      typeof req.repos.posIntegrations.listAll === 'function'
        ? req.repos.posIntegrations.listAll()
        : Promise.all(tenants.map((t) => req.repos.posIntegrations.getByTenantId(t.id))),
      req.repos.locations.listAll ? req.repos.locations.listAll() : [],
    ]);
    const locList = Array.isArray(locations) ? locations : [];
    const posIntegrationMap = Array.isArray(posIntegrations)
      ? posIntegrations.reduce((acc, integ) => {
        if (integ?.tenantId) acc[integ.tenantId] = integ;
        return acc;
      }, {})
      : {};
    const rows = tenants.map((t) => {
      const tenantSuspicious = suspicious.filter((e) => e.tenantId === t.id);
      const linked = tenantSuspicious.filter((e) => e.posEventId || e.posTransactionId || e.posMetadata?.posEventId).length;
      const tenantCams = cameras.filter((c) => c.tenantId === t.id);
      const tenantMappings = mappings.filter((m) => m.tenantId === t.id);
      const tenantRegs = registers.filter((r) => r.tenantId === t.id || locList.find((l) => l.id === r.locationId)?.tenantId === t.id);
      const integration = posIntegrationMap[t.id] || null;
      const mappingComplete = tenantCams.length && tenantRegs.length ? tenantMappings.length >= Math.min(tenantCams.length, tenantRegs.length) : false;
      return {
        tenantId: t.id,
        tenantName: t.name,
        suspiciousCount: tenantSuspicious.length,
        linkedPosCount: linked,
        linkedPosPct: tenantSuspicious.length ? Math.round((linked / tenantSuspicious.length) * 100) : 0,
        camerasOnline: tenantCams.filter((c) => c.status === 'online').length,
        camerasTotal: tenantCams.length,
        mappingComplete,
        posIntegrationStatus: integration?.status || 'NOT_CONNECTED',
        posProvider: integration?.provider || null,
      };
    }).sort((a, b) => b.suspiciousCount - a.suspiciousCount);
    res.json({ tenants: rows, totalSuspicious: suspicious.length });
  } catch (err) {
    next(err);
  }
});

router.get('/security-protocols', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const { tenantId, category, severity, official } = req.query;
    const tenants = await req.repos.tenants.list();
    let docs = [];
    if (req.repos.knowledge.listAllDocs) {
      docs = await req.repos.knowledge.listAllDocs();
    } else {
      const perTenant = await Promise.all(tenants.map((t) => req.repos.knowledge.listDocs(t.id)));
      docs = perTenant.flat();
    }
    const filtered = docs
      .filter((d) => (tenantId ? d.tenantId === tenantId : true))
      .filter((d) => (category ? String(d.protocolCategory || '').toLowerCase() === String(category).toLowerCase() : true))
      .filter((d) => (severity ? String(d.severityLevel || '').toLowerCase() === String(severity).toLowerCase() : true))
      .filter((d) => (official !== undefined && official !== null
        ? String(Boolean(d.isOfficialPolicy)) === String(official === 'true' || official === true)
        : true))
      .map((d) => ({
        ...d,
        tenantName: tenants.find((t) => t.id === d.tenantId)?.name || d.tenantId,
      }));

    const summaryByTenant = filtered.reduce((acc, doc) => {
      acc[doc.tenantId] = acc[doc.tenantId] || {
        tenantId: doc.tenantId,
        tenantName: doc.tenantName,
        total: 0,
        officialCount: 0,
        lastUpdated: doc.updatedAt || doc.createdAt,
      };
      acc[doc.tenantId].total += 1;
      if (doc.isOfficialPolicy) acc[doc.tenantId].officialCount += 1;
      const prev = acc[doc.tenantId].lastUpdated;
      if (prev && doc.updatedAt && new Date(doc.updatedAt) > new Date(prev)) {
        acc[doc.tenantId].lastUpdated = doc.updatedAt;
      }
      return acc;
    }, {});

    res.json({ docs: filtered, summary: Object.values(summaryByTenant) });
  } catch (err) {
    next(err);
  }
});

// Reset demo analyses for re-running AI on demo clips (super admin only)
router.post('/demo/reset-analysis', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const tenants = await req.repos.tenants.list();
    const demoTenant = tenants.find((t) => (t.contactEmail || '').includes('demomart') || (t.name || '').toLowerCase().includes('demo'));
    if (!demoTenant) return res.status(404).json({ message: 'Demo tenant not found' });
    const { eventId } = req.body || {};
    const targetEvents = (await req.repos.suspiciousEvents.listByTenantId(demoTenant.id))
      .filter((e) => !eventId || e.id === eventId);
    if (!targetEvents.length) return res.status(404).json({ message: 'No matching suspicious events for demo tenant' });
    const ids = targetEvents.map((e) => e.id);
    if (req.repos.aiAnalyses.deleteBySuspiciousEventIds) {
      await req.repos.aiAnalyses.deleteBySuspiciousEventIds(ids);
    }
    if (req.repos.aiAnalysisItems.deleteBySuspiciousEventIds) {
      await req.repos.aiAnalysisItems.deleteBySuspiciousEventIds(ids);
    }
    logAudit('demo.analysis.reset', { tenantId: demoTenant.id, meta: { eventIds: ids } });
    return ok(res, { reset: ids.length });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
