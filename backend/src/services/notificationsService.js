// Security notifications service: creates in-app notifications for high-risk incidents.
const { getPlanForTenant } = require('../utils/tenantPlans');
const { decideNotification } = require('./notificationPolicy');

function buildNotificationPayload(incident) {
  const riskScore = Number.isFinite(Number(incident.riskScore)) ? Number(incident.riskScore) : null;
  const level = riskScore >= 90 ? 'CRITICAL' : riskScore >= 70 ? 'HIGH' : 'WARNING';
  const title = incident.summary || incident.behaviorLabel || 'High-risk incident detected';
  const message = `Incident at ${incident.locationName || 'location'} - ${incident.cameraName || incident.cameraId || 'camera'} (${incident.riskLevel || incident.riskCategory || 'risk'})`;
  return {
    tenantId: incident.tenantId,
    incidentId: incident.id,
    title,
    message,
    riskScore,
    level,
  };
}

async function createIncidentNotification(incident, { repos } = {}) {
  if (!incident || !repos?.securityNotifications) return null;
  const planContext = await getPlanForTenant(incident.tenantId, { repos }).catch(() => null);
  const decision = decideNotification({ incident, plan: planContext });
  if (!decision.shouldNotify) return null;
  const payload = buildNotificationPayload(incident);
  return repos.securityNotifications.create(payload);
}

module.exports = {
  createIncidentNotification,
};
