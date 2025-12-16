// Notification policy: determines whether an incident should notify based on tier, suppression flags, and plan caps.
const { getPlanCapabilities } = require('../utils/plans');

function fallbackTierFromIncident(incident = {}) {
  if (incident.behaviorType === 'CORRELATED_RISK') return 'CRITICAL';
  const riskScore = Number(incident.riskScore);
  if (Number.isFinite(riskScore)) {
    if (riskScore >= 85) return 'CRITICAL';
    if (riskScore >= 65) return 'REVIEW';
    return 'NOISE';
  }
  const risk = String(incident.riskCategory || incident.riskLevel || '').toUpperCase();
  if (risk === 'HIGH') return 'CRITICAL';
  if (risk === 'MEDIUM') return 'REVIEW';
  return 'NOISE';
}

function decideNotification({ incident = {}, plan = null, tenantConfig = null } = {}) {
  const quality = incident?.evidence?.quality || incident?.quality || null;
  const suppressed = quality?.suppressed || incident.suppressed;
  const muted = quality?.mutedByCorrelation || incident.mutedByCorrelation;
  const tier = quality?.tier || fallbackTierFromIncident(incident);
  const behaviorType = incident.behaviorType;
  const caps = plan?.capabilities || getPlanCapabilities(plan?.plan || plan || null);
  const notificationsEnabled = caps?.canUseTenantNotifications !== false && Boolean(caps?.canUseTenantNotifications);
  const reviewNotificationsEnabled = Boolean(caps?.canUseReviewNotifications);
  const isCorrelatedSynthetic = behaviorType === 'CORRELATED_RISK' || quality?.correlated === true;

  // Base response
  const decision = {
    shouldNotify: false,
    urgency: 'NONE',
    reason: null,
    tierUsed: tier,
    isCorrelatedSynthetic,
  };

  if (suppressed) {
    decision.reason = 'suppressed';
    return decision;
  }
  if (muted) {
    decision.reason = 'muted_by_correlation';
    return decision;
  }

  if (!notificationsEnabled) {
    decision.reason = 'notifications_not_enabled_on_plan';
    return decision;
  }

  if (tier === 'NOISE') {
    decision.reason = 'noise_tier';
    return decision;
  }

  if (tier === 'REVIEW') {
    if (!reviewNotificationsEnabled) {
      decision.reason = 'review_notifications_disabled';
      return decision;
    }
    decision.shouldNotify = true;
    decision.urgency = 'DIGEST';
    decision.reason = 'review_with_plan_support';
    return decision;
  }

  // CRITICAL path (includes correlated synthetic)
  decision.urgency = 'IMMEDIATE';
  decision.reason = 'critical';
  decision.shouldNotify = true;
  return decision;
}

module.exports = {
  decideNotification,
};
