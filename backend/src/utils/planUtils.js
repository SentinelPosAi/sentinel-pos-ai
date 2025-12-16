const { getPlanCapabilities, normalizeFeatures } = require('./plans');

function getCapabilities(plan) {
  return getPlanCapabilities(plan);
}

function shapePlanWithCapabilities(plan) {
  if (!plan) {
    return {
      id: 'plan-trial',
      name: 'Trial',
      price: 0,
      features: [],
      capabilities: getPlanCapabilities(null),
    };
  }
  return {
    ...plan,
    features: normalizeFeatures(plan.features),
    capabilities: getPlanCapabilities(plan),
  };
}

module.exports = {
  getCapabilities,
  shapePlanWithCapabilities,
};
