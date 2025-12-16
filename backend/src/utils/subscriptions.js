const { db, save } = require('../data/store');

function getSubscriptionForTenant(tenantId, { refresh = true } = {}) {
  const subscription = (db.subscriptions || []).find((s) => s.tenantId === tenantId) || null;
  if (!subscription || !refresh) return subscription;

  const now = new Date();
  if (subscription.status === 'active' && subscription.nextBillingDate) {
    const next = new Date(subscription.nextBillingDate);
    if (next < now) {
      subscription.status = 'past_due';
      const tenant = db.tenants.find((t) => t.id === tenantId);
      if (tenant) {
        if (tenant.status === 'active') tenant.status = 'suspended';
        tenant.updatedAt = now.toISOString();
      }
      save();
    }
  }
  return subscription;
}

async function getSubscriptionForTenantWithRepos(tenantId, { refresh = true, repos } = {}) {
  if (!repos) return getSubscriptionForTenant(tenantId, { refresh });
  const getSub = repos.subscriptions.getActiveSubscriptionByTenantId
    ? repos.subscriptions.getActiveSubscriptionByTenantId.bind(repos.subscriptions)
    : repos.subscriptions.getByTenantId.bind(repos.subscriptions);
  const subscription = await getSub(tenantId);
  if (!subscription || !refresh) return subscription;

  const now = new Date();
  if (subscription.status === 'active' && subscription.nextBillingDate) {
    const next = new Date(subscription.nextBillingDate);
    if (next < now) {
      const updatedStatus = 'past_due';
      if (subscription.id) {
        await repos.subscriptions.update(subscription.id, { status: updatedStatus, updatedAt: now.toISOString() });
      }
      const tenant = await repos.tenants.getById(tenantId);
      if (tenant) {
        const nextStatus = tenant.status === 'active' ? 'suspended' : tenant.status;
        await repos.tenants.update(tenantId, { status: nextStatus, updatedAt: now.toISOString() });
      }
      return { ...subscription, status: updatedStatus };
    }
  }
  return subscription;
}

module.exports = {
  getSubscriptionForTenant,
  getSubscriptionForTenantWithRepos,
};
