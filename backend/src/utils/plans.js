// Plan helpers: normalize capabilities including security insights/signals/notifications + usage caps (0 = disabled/unlimited).
const { db, defaultPlans } = require('../data/store');

function getPlanById(planId) {
  if (!planId) return null;
  const plans = db.plans && db.plans.length ? db.plans : defaultPlans;
  return plans.find((p) => p.id === planId) || null;
}

function getPlanForTenant(tenantId) {
  if (!tenantId) return null;
  const subscription = (db.subscriptions || []).find((s) => s.tenantId === tenantId);
  const tenant = (db.tenants || []).find((t) => t.id === tenantId);
  const planId = subscription?.planId || tenant?.planId;
  return getPlanById(planId) || defaultPlans[0] || null;
}

function getPlanForLocation(locationId) {
  if (!locationId) return null;
  const location = db.locations.find((l) => l.id === locationId);
  if (!location) return null;
  const tenant = db.tenants.find((t) => t.id === location.tenantId);
  const subscription = (db.subscriptions || []).find((s) => s.tenantId === location.tenantId);
  const planId = subscription?.planId || location.planId || tenant?.planId;
  return getPlanById(planId) || defaultPlans[0] || null;
}

function resolvePlan({ tenantId = null, locationId = null } = {}) {
  if (locationId) {
    const plan = getPlanForLocation(locationId);
    if (plan) return plan;
  }
  return getPlanForTenant(tenantId);
}

function coerceNumber(value, fallback = null) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeFeatures(features) {
  if (Array.isArray(features)) return features;
  if (features && typeof features === 'string') {
    return String(features).split(',').map((f) => f.trim()).filter(Boolean);
  }
  return [];
}

function resolveCapabilities(plan) {
  const base = {
    canUseAnalyze: false,
    canUseTwelveLabs: false,
    canUseWhatsAppAlerts: false,
    canUseReports: false,
    canUseKnowledgeBase: false,
    canUseAiSummaries: false,
    maxLocations: 0,
    maxUsers: 0,
    maxRegistersPerLocation: 0,
    maxCamerasPerLocation: 0,
    monthlyAnalyzeLimit: 0,
    monthlyTwelveLabsMinutes: 0,
    planId: plan?.id || null,
    planName: plan?.name || null,
    features: [],
  };

  if (!plan) return base;

  const features = normalizeFeatures(plan.features);
  const caps = plan.capabilities || {};
  const pickBool = (key, featureFlag = null, fallback = false) => {
    if (plan[key] !== undefined && plan[key] !== null) return Boolean(plan[key]);
    if (caps[key] !== undefined) return Boolean(caps[key]);
    if (featureFlag) return features.includes(featureFlag);
    return fallback;
  };

  const pickNumber = (key, altKeys = [], defaultValue = 0) => {
    const value = [key, ...altKeys].map((k) => plan[k] ?? plan?.limits?.[k]).find((v) => v !== undefined && v !== null);
    const num = Number(value);
    return Number.isFinite(num) ? num : defaultValue;
  };

  return {
    ...base,
    features,
    canUseAnalyze: pickBool('canUseAnalyze'),
    canUseTwelveLabs: pickBool('canUseTwelveLabs', 'twelve-labs'),
    canUseWhatsAppAlerts: pickBool('canUseWhatsAppAlerts', 'whatsapp-alerts'),
    canUseReports: pickBool('canUseReports', 'reports'),
    canUseKnowledgeBase: pickBool('canUseKnowledgeBase', 'knowledge-base-ai'),
    canUseAiSummaries: pickBool('canUseAiSummaries', 'ai-summaries'),
    maxLocations: pickNumber('maxLocations'),
    maxUsers: pickNumber('maxUsers'),
    maxRegistersPerLocation: pickNumber('maxRegistersPerLocation', ['registers']),
    maxCamerasPerLocation: pickNumber('maxCamerasPerLocation', ['maxCameraPerLocation', 'cameras']),
    monthlyAnalyzeLimit: pickNumber('monthlyAnalyzeLimit'),
    monthlyTwelveLabsMinutes: pickNumber('monthlyTwelveLabsMinutes'),
  };
}

function getPlanCapabilities(plan) {
  const base = {
    planId: plan?.id || null,
    planName: plan?.name || null,
    features: [],
    hasVisionFull: false,
    canUseWhatsAppAlerts: false,
    canLinkCameras: false,
    canUsePosIntegration: false,
    canViewRealPosKeys: false,
    canUseKnowledgeBase: false,
    canUseReports: false,
    canUseAiSummaries: false,
    canUseAnalyze: false,
    canUseTwelveLabs: false,
    canUseSecurityInsights: false,
    canUseSecuritySignals: false,
    canUseTenantNotifications: false,
    maxRegistersPerLocation: 0,
    maxCamerasPerLocation: 0,
    maxLocations: 0,
    maxUsers: 0,
    monthlyAnalyzeLimit: 0,
    monthlyTwelveLabsMinutes: 0,
    analyzeRunsPerMonth: 0,
    twelveLabsQueriesPerMonth: 0,
    alertsPerMonth: 0,
  };

  if (!plan) {
    return base;
  }

  const features = normalizeFeatures(plan.features);
  const capFlags = plan.capabilities || {};
  const pickBool = (key, featureFlag = null, defaultValue = false) => {
    if (plan[key] !== undefined && plan[key] !== null) return Boolean(plan[key]);
    if (capFlags[key] !== undefined) return Boolean(capFlags[key]);
    if (featureFlag) return features.includes(featureFlag);
    return defaultValue;
  };

  const hasVisionFull = pickBool('hasVisionFull', 'vision-full');
  const canUseWhatsAppAlerts = pickBool('canUseWhatsAppAlerts', 'whatsapp-alerts');
  const canUseKnowledgeBase = pickBool('canUseKnowledgeBase', 'knowledge-base-ai');
  const canUseReports = pickBool('canUseReports', 'reports');
  const canUseAiSummaries = pickBool('canUseAiSummaries', 'ai-summaries');
  const canUseAnalyze = pickBool('canUseAnalyze', null, false);
  const canUseTwelveLabs = pickBool('canUseTwelveLabs', 'twelve-labs');
  const canUseSecurityInsights = pickBool('canUseSecurityInsights', 'security-insights', false);
  const canUseSecuritySignals = pickBool('canUseSecuritySignals', 'security-signals', false);
  const canUseTenantNotifications = pickBool('canUseTenantNotifications', 'notifications', false);

  const canLinkCameras = pickBool('canLinkCameras', null, true);
  const canUsePosIntegration = pickBool('canUsePosIntegration', null, true);
  const canViewRealPosKeys = pickBool('canViewRealPosKeys', null, true);

  const maxRegistersPerLocation = coerceNumber(plan.maxRegistersPerLocation ?? plan.limits?.registers, 0);
  const maxCamerasPerLocation = coerceNumber(
    plan.maxCameraPerLocation ?? plan.maxCamerasPerLocation ?? plan.limits?.cameras,
    0,
  );
  const maxLocations = coerceNumber(plan.maxLocations ?? plan.limits?.locations, 0);
  const maxUsers = coerceNumber(plan.maxUsers ?? plan.limits?.users, 0);
  const monthlyAnalyzeLimit = coerceNumber(plan.monthlyAnalyzeLimit ?? plan.limits?.monthlyAnalyzeLimit, 0);
  const monthlyTwelveLabsMinutes = coerceNumber(
    plan.monthlyTwelveLabsMinutes ?? plan.limits?.monthlyTwelveLabsMinutes,
    0,
  );
  const analyzeRunsPerMonth = coerceNumber(plan.analyzeRunsPerMonth ?? plan.limits?.analyzeRunsPerMonth ?? monthlyAnalyzeLimit, 0);
  const twelveLabsQueriesPerMonth = coerceNumber(plan.twelveLabsQueriesPerMonth ?? plan.limits?.twelveLabsQueriesPerMonth, 0);
  const alertsPerMonth = coerceNumber(plan.alertsPerMonth ?? plan.limits?.alertsPerMonth, 0);

  return {
    ...base,
    planId: plan.id || null,
    planName: plan.name || null,
    features,
    hasVisionFull,
    canUseWhatsAppAlerts,
    canLinkCameras,
    canUsePosIntegration,
    canViewRealPosKeys,
    canUseKnowledgeBase,
    canUseReports,
    canUseAiSummaries,
    canUseAnalyze,
    canUseTwelveLabs,
    canUseSecurityInsights,
    canUseSecuritySignals,
    canUseTenantNotifications,
    maxRegistersPerLocation,
    maxCamerasPerLocation,
    maxLocations,
    maxUsers,
    monthlyAnalyzeLimit,
    monthlyTwelveLabsMinutes,
    analyzeRunsPerMonth,
    twelveLabsQueriesPerMonth,
    alertsPerMonth,
  };
}

function canUseWhatsAppAlerts(tenantId, locationId = null) {
  const plan = resolvePlan({ tenantId, locationId });
  return getPlanCapabilities(plan).canUseWhatsAppAlerts;
}

function getCapabilitiesForContext({ tenantId = null, locationId = null } = {}) {
  const plan = resolvePlan({ tenantId, locationId });
  return getPlanCapabilities(plan);
}

function getCapabilitiesForTenant(tenantId) {
  return getCapabilitiesForContext({ tenantId });
}

function isTrialTenant(tenantId) {
  if (!tenantId) return false;
  const tenant = (db.tenants || []).find((t) => t.id === tenantId);
  const subscription = (db.subscriptions || []).find((s) => s.tenantId === tenantId);
  const planId = subscription?.planId || tenant?.planId || null;
  if (planId === 'plan-trial') return true;
  if (!planId && tenant?.status === 'trial') return true;
  return false;
}

module.exports = {
  getPlanById,
  getPlanForTenant,
  getPlanForLocation,
  resolvePlan,
  getPlanCapabilities,
  resolveCapabilities,
  normalizeFeatures,
  canUseWhatsAppAlerts,
  getCapabilitiesForContext,
  getCapabilitiesForTenant,
  isTrialTenant,
};
