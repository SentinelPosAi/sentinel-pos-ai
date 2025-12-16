// Feature gate middleware: checks tenant plan capabilities (repo-aware) and billing status before allowing access.
const { getPlanCapabilities, getPlanForTenant: getPlanFromMemory } = require('../utils/plans');
const { getPlanForTenant: getPlanForTenantWithRepos } = require('../utils/tenantPlans');
const { isBillingActive, normalizeBillingStatus } = require('../services/stripeService');

function requireFeature(featureKey) {
  return async function featureGuard(req, res, next) {
    try {
      const tenantId = req.user?.tenantId || req.tenant?.id || null;
      if (!tenantId) return res.status(403).json({ error: 'FEATURE_NOT_AVAILABLE', feature: featureKey, message: 'Tenant context required.' });
      const planContext = await getPlanForTenantWithRepos(tenantId, { repos: req.repos }).catch(() => null);
      const caps = planContext?.capabilities || getPlanCapabilities(planContext?.plan || getPlanFromMemory(tenantId));
      const tenant = planContext?.tenant || (req.repos?.tenants?.getById ? await req.repos.tenants.getById(tenantId) : null);
      const billingStatus = normalizeBillingStatus(tenant?.billingStatus || tenant?.status || 'active');
      if (tenant && tenant.billingMode === 'stripe' && !isBillingActive({ billingMode: tenant.billingMode, billingStatus })) {
        return res.status(402).json({
          error: 'BILLING_STATUS_BLOCK',
          status: billingStatus,
          message: 'Your subscription is past due or inactive. Please update your payment method.',
        });
      }
      if (!caps) {
        if (process.env.NODE_ENV === 'development') {
          // eslint-disable-next-line no-console
          console.warn('[feature-guard] missing capabilities', { tenantId, featureKey });
        }
        return res.status(403).json({
          error: 'FEATURE_NOT_AVAILABLE',
          feature: featureKey,
          message: 'Feature not available on current plan.',
        });
      }
      const allowed = caps[`canUse${featureKey.charAt(0).toUpperCase()}${featureKey.slice(1)}`] || caps[featureKey] || caps.features?.includes(featureKey);
      if (!allowed) {
        return res.status(403).json({
          error: 'FEATURE_NOT_AVAILABLE',
          feature: featureKey,
          message: `Your current plan does not include ${featureKey}. Please upgrade to access this feature.`,
        });
      }
      return next();
    } catch (err) {
      return res.status(403).json({ error: 'FEATURE_NOT_AVAILABLE', feature: featureKey, message: 'Feature not available on current plan.' });
    }
  };
}

module.exports = { requireFeature };
