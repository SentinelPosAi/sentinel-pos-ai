const { getPlanForTenant } = require('../utils/tenantPlans');

function requireCapability(capabilityKey) {
  return async (req, res, next) => {
    try {
      const tenantId = req.user?.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'TENANT_CONTEXT_REQUIRED', message: 'Tenant context required' });
      }
      const { capabilities, plan } = await getPlanForTenant(tenantId, { repos: req.repos });
      if (!capabilities || !capabilities[capabilityKey]) {
        return res.status(403).json({
          error: 'PLAN_CAPABILITY_REQUIRED',
          message: 'Plan does not allow this feature',
          planId: plan?.id || null,
          capability: capabilityKey,
        });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { requireCapability };
