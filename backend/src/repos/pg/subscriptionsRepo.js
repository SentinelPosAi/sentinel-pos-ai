const { getPrisma } = require('./prisma');

const ALLOWED_FIELDS = new Set([
  'id',
  'tenantId',
  'planId',
  'status',
  'billingMethod',
  'billingCycleDays',
  'notes',
  'trialEndDate',
  'startsAt',
  'endsAt',
  'nextBillingDate',
  'createdAt',
  'updatedAt',
]);

const ACTIVE_STATUSES = ['trial', 'trialing', 'active', 'setup', 'past_due'];
const TRIAL_PLAN_IDS = ['plan-trial', 'plan-Trial'];

function sanitizeSubscriptionData(data = {}, tenantId = null) {
  const output = {};
  [...ALLOWED_FIELDS].forEach((key) => {
    if (data[key] !== undefined) {
      output[key] = data[key];
    }
  });
  if (tenantId) {
    output.tenantId = tenantId;
  }
  return output;
}

module.exports = {
  async getByTenantId(tenantId) {
    return getPrisma().subscription.findFirst({ where: { tenantId } });
  },
  async getActiveSubscriptionByTenantId(tenantId) {
    return getPrisma().subscription.findFirst({
      where: { tenantId, status: { in: ACTIVE_STATUSES } },
      orderBy: { createdAt: 'desc' },
    });
  },
  async create(tenantId, data) {
    const payload = sanitizeSubscriptionData(data, tenantId);
    return getPrisma().subscription.create({ data: payload });
  },
  async createTrialSubscriptionForTenant(tenantId) {
    if (!tenantId) throw new Error('TENANT_ID_REQUIRED');
    const existing = await this.getActiveSubscriptionByTenantId(tenantId);
    if (existing) return existing;

    const prisma = getPrisma();
    const plan = await prisma.plan.findFirst({
      where: { id: { in: TRIAL_PLAN_IDS } },
    });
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
  },
  async upsert(tenantId, data) {
    const existing = await getPrisma().subscription.findFirst({ where: { tenantId } });
    const payload = sanitizeSubscriptionData(data, tenantId);
    if (existing) {
      return getPrisma().subscription.update({ where: { id: existing.id }, data: payload });
    }
    return getPrisma().subscription.create({ data: payload });
  },
  async update(id, data) {
    const payload = sanitizeSubscriptionData(data);
    return getPrisma().subscription.update({ where: { id }, data: payload });
  },
  async cancel(id, { cancelledAt = new Date().toISOString(), status = 'cancelled' } = {}) {
    return getPrisma().subscription.update({ where: { id }, data: { status } });
  },
  async listByTenant(tenantId) {
    return getPrisma().subscription.findMany({ where: { tenantId } });
  },
  async listAll() {
    return getPrisma().subscription.findMany();
  },
};
