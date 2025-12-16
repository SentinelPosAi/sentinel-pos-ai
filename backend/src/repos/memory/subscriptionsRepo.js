const { db, save, ensureId, clone } = require('./base');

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
const TRIAL_PLAN_IDS = ['plan-Trial', 'plan-trial'];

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
    return clone((db.subscriptions || []).find((s) => s.tenantId === tenantId) || null);
  },
  async getActiveSubscriptionByTenantId(tenantId) {
    const subs = (db.subscriptions || []).filter((s) => s.tenantId === tenantId);
    const statusMatch = subs.find((s) => ACTIVE_STATUSES.includes(String(s.status || '').toLowerCase()));
    return clone(statusMatch || null);
  },
  async create(tenantId, data) {
    const now = new Date().toISOString();
    const payload = sanitizeSubscriptionData(data, tenantId);
    const subscription = {
      id: ensureId(payload),
      tenantId,
      createdAt: payload.createdAt || now,
      updatedAt: payload.updatedAt || now,
      ...payload,
    };
    db.subscriptions = db.subscriptions || [];
    db.subscriptions.push(subscription);
    save();
    return clone(subscription);
  },
  async upsert(tenantId, data) {
    const payload = sanitizeSubscriptionData(data, tenantId);
    db.subscriptions = db.subscriptions || [];
    let sub = db.subscriptions.find((s) => s.tenantId === tenantId);
    if (!sub) {
      sub = {
      id: ensureId(payload),
      tenantId,
      createdAt: payload.createdAt || new Date().toISOString(),
    };
    db.subscriptions.push(sub);
    }
    Object.assign(sub, payload, { tenantId, updatedAt: new Date().toISOString() });
    save();
    return clone(sub);
  },
  async update(id, updates) {
    const sub = (db.subscriptions || []).find((s) => s.id === id);
    if (!sub) return null;
    const payload = sanitizeSubscriptionData(updates);
    Object.assign(sub, payload, { updatedAt: new Date().toISOString() });
    save();
    return clone(sub);
  },
  async cancel(id, { cancelledAt = new Date().toISOString(), status = 'cancelled' } = {}) {
    return this.update(id, { status, cancelledAt });
  },
  async createTrialSubscriptionForTenant(tenantId) {
    if (!tenantId) throw new Error('TENANT_ID_REQUIRED');
    const existing = await this.getActiveSubscriptionByTenantId(tenantId);
    if (existing) return existing;
    const now = new Date().toISOString();
    const plan = (db.plans || []).find((p) => TRIAL_PLAN_IDS.includes(p.id));
    if (!plan) {
      const err = new Error('TRIAL_PLAN_NOT_FOUND');
      err.code = 'TRIAL_PLAN_NOT_FOUND';
      throw err;
    }
    const subscription = {
      id: ensureId({}),
      tenantId,
      planId: plan.id,
      status: 'trialing',
      billingMethod: 'stripe',
      billingCycleDays: 30,
      startsAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.subscriptions = db.subscriptions || [];
    db.subscriptions.push(subscription);
    save();
    return clone(subscription);
  },
  async listByTenant(tenantId) {
    return clone((db.subscriptions || []).filter((s) => s.tenantId === tenantId));
  },
  async listAll() {
    return clone(db.subscriptions || []);
  },
};
