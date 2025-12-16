const { getSubscriptionForTenantWithRepos, getSubscriptionForTenant } = require('../utils/subscriptions');
const { authError, AUTH_ERRORS } = require('./auth');

async function requireActiveSubscription(req, res, next) {
  try {
    if (!req.user || !req.user.tenantId) {
      return authError(res, {
        code: AUTH_ERRORS.FORBIDDEN,
        message: 'Tenant context required',
        status: 403,
      });
    }
    const subscription = await getSubscriptionForTenantWithRepos(req.user.tenantId, { repos: req.repos });
    const tenant = subscription?.tenant || (req.repos?.tenants?.getById ? await req.repos.tenants.getById(req.user.tenantId) : null);
    req.subscription = subscription || null;
    const billingMode = tenant?.billingMode || 'manual';
    const status = subscription?.status ? String(subscription.status).toLowerCase() : (tenant?.billingStatus || 'unknown');
    if (billingMode === 'stripe' && !['active', 'trial', 'trialing', 'setup', 'grace'].includes(status)) {
      return res.status(402).json({
        success: false,
        error: {
          code: 'BILLING_STATUS_BLOCK',
          message: 'Your subscription is past due or inactive. Please update your payment method.',
          status: status || 'unknown',
        },
      });
    }
    if (['active', 'trial', 'trialing', 'setup'].includes(status)) {
      return next();
    }
    return res.status(402).json({
      success: false,
      error: {
        code: 'PLAN_INACTIVE',
        message: 'Your subscription is not active. Please update your plan or contact support.',
        status: status || 'unknown',
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireActiveSubscription };
