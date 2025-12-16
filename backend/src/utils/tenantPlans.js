const { getPrisma } = require('../repos/pg/prisma');
const { getPlanCapabilities } = require('./plans');

const ACTIVE_SUBSCRIPTION_STATUSES = ['trial', 'trialing', 'active', 'setup', 'past_due'];
const TRIAL_PLAN_IDS = ['plan-trial', 'plan-Trial'];

async function getPlanById(planId, { repos } = {}) {
  if (!planId) return null;
  if (repos?.plans?.getById) {
    return repos.plans.getById(planId);
  }
  const prisma = getPrisma();
  return prisma.plan.findUnique({ where: { id: planId } });
}

async function getActiveSubscriptionByTenantId(tenantId, { repos } = {}) {
  if (!tenantId) return null;
  if (repos?.subscriptions?.getActiveSubscriptionByTenantId) {
    return repos.subscriptions.getActiveSubscriptionByTenantId(tenantId);
  }
  if (repos?.subscriptions?.getByTenantId) {
    const sub = await repos.subscriptions.getByTenantId(tenantId);
    if (sub && ACTIVE_SUBSCRIPTION_STATUSES.includes(String(sub.status || '').toLowerCase())) {
      return sub;
    }
    return null;
  }
  const prisma = getPrisma();
  return prisma.subscription.findFirst({
    where: { tenantId, status: { in: ACTIVE_SUBSCRIPTION_STATUSES } },
    orderBy: { createdAt: 'desc' },
  });
}

async function getTenantById(tenantId, { repos } = {}) {
  if (!tenantId) return null;
  if (repos?.tenants?.getById) {
    return repos.tenants.getById(tenantId);
  }
  const prisma = getPrisma();
  return prisma.tenant.findUnique({ where: { id: tenantId } });
}

async function getPlanForTenant(tenantId, { repos } = {}) {
  if (!tenantId) {
    return {
      subscription: null,
      plan: null,
      capabilities: getPlanCapabilities(null),
      tenant: null,
    };
  }
  const subscription = await getActiveSubscriptionByTenantId(tenantId, { repos });
  const tenant = await getTenantById(tenantId, { repos });
  const planId = subscription?.planId || tenant?.planId || null;
  const plan = planId ? await getPlanById(planId, { repos }) : null;
  return {
    subscription,
    plan,
    capabilities: getPlanCapabilities(plan),
    tenant: tenant ? {
      ...tenant,
      billingMode: tenant.billingMode || 'manual',
      billingStatus: tenant.billingStatus || tenant.status || 'active',
    } : null,
  };
}

async function createTrialSubscriptionForTenant(tenantId, { repos } = {}) {
  if (!tenantId) throw new Error('TENANT_ID_REQUIRED');
  if (repos?.subscriptions?.createTrialSubscriptionForTenant) {
    return repos.subscriptions.createTrialSubscriptionForTenant(tenantId);
  }
  const existing = await getActiveSubscriptionByTenantId(tenantId, { repos });
  if (existing) return existing;
  const prisma = getPrisma();
  const plan = await prisma.plan.findFirst({ where: { id: { in: TRIAL_PLAN_IDS } }, orderBy: { id: 'asc' } });
  if (!plan) {
    const err = new Error('TRIAL_PLAN_NOT_FOUND');
    err.code = 'TRIAL_PLAN_NOT_FOUND';
    throw err;
  }
  const now = new Date();
  return prisma.subscription.create({
    data: {
      tenantId,
      planId: plan.id,
      status: 'trialing',
      startsAt: now,
      createdAt: now,
      updatedAt: now,
      billingMethod: 'stripe',
      billingCycleDays: 30,
    },
  });
}

async function getCapabilitiesForTenant(tenantId, { repos } = {}) {
  const { capabilities } = await getPlanForTenant(tenantId, { repos });
  return capabilities;
}

module.exports = {
  ACTIVE_SUBSCRIPTION_STATUSES,
  TRIAL_PLAN_IDS,
  getPlanById,
  getActiveSubscriptionByTenantId,
  getPlanForTenant,
  getCapabilitiesForTenant,
  createTrialSubscriptionForTenant,
};
