const { v4: uuid } = require('uuid');
const { behaviorLabelFor, normalizeRiskCategory } = require('../config/behaviorTypes');
const { logger } = require('../utils/logger');

const riskRank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const severityRank = { low: 1, medium: 2, med: 2, high: 3, critical: 3, highrisk: 3, high_risk: 3 };

const behaviorRuleMap = {
  EXCESSIVE_REFUNDS: 'excessive_refunds',
  DRAWER_OPEN_NO_SALE: 'drawer_no_sale',
  UNUSUAL_DRAWER_OPEN_PATTERN: 'drawer_no_sale',
  SWEETHEARTING: 'unscanned_item',
  UNACCOUNTED_CASH_REMOVAL: 'drawer_no_sale',
  VOID_AFTER_CUSTOMER_LEAVES: 'unscanned_item',
  MANUAL_PRICE_OVERRIDE_ABUSE: 'unscanned_item',
  SUSPICIOUS_REFUND_PATTERN: 'excessive_refunds',
  SUSPICIOUS_ACTIVITY: 'drawer_no_sale',
};

function normalizeRuleType(type) {
  if (!type) return null;
  const key = String(type).trim().toLowerCase();
  return key.replace(/\s+/g, '_');
}

function mapBehaviorToRuleType(behaviorType) {
  if (!behaviorType) return null;
  const upper = String(behaviorType).toUpperCase();
  if (behaviorRuleMap[upper]) return behaviorRuleMap[upper];
  return normalizeRuleType(upper);
}

function normalizeRisk(value) {
  return normalizeRiskCategory(value || 'LOW');
}

function incidentMeetsRule(incident, rule, typeCounts = {}) {
  if (!rule || rule.isActive === false) return false;
  const ruleType = normalizeRuleType(rule.type);
  const incidentType = mapBehaviorToRuleType(incident.behaviorType);
  if (!ruleType || ruleType !== incidentType) return false;
  const incidentRisk = riskRank[normalizeRisk(incident.riskLevel || incident.riskCategory)] || 1;
  const minRisk = severityRank[normalizeRuleType(rule.severity) || 'medium'] || 2;
  if (incidentRisk < minRisk) return false;
  const count = typeCounts[incidentType] || 1;
  if (rule.threshold && Number(rule.threshold) > count) return false;
  return true;
}

async function processIncidentsForAlerts({
  tenantId,
  incidents = [],
  suspiciousEvent = null,
  analysis = null,
  repos = null,
} = {}) {
  if (!tenantId || !repos?.alertRules || !repos?.notificationLogs) return [];
  if (!Array.isArray(incidents) || incidents.length === 0) return [];
  const rules = await repos.alertRules.listByTenantId(tenantId);
  if (!rules?.length) return [];

  const typeCounts = incidents.reduce((acc, incident) => {
    const mapped = mapBehaviorToRuleType(incident.behaviorType);
    if (mapped) acc[mapped] = (acc[mapped] || 0) + 1;
    return acc;
  }, {});

  const alerts = [];
  for (const incident of incidents) {
    const matchedRules = rules.filter((rule) => incidentMeetsRule(incident, rule, typeCounts));
    if (!matchedRules.length) continue;
    const behaviorLabel = behaviorLabelFor(incident.behaviorType);
    const risk = normalizeRisk(incident.riskLevel || incident.riskCategory);
    const baseMeta = {
      incidentId: incident.id,
      aiAnalysisId: incident.aiAnalysisId || null,
      suspiciousEventId: incident.suspiciousEventId || null,
      behaviorType: incident.behaviorType,
      behaviorLabel,
      riskLevel: risk,
      riskCategory: risk,
      registerId: incident.registerId || null,
      cameraId: incident.cameraId || null,
      locationId: suspiciousEvent?.locationId || incident.locationId || null,
      eventTimestamp: incident.eventTimestamp || suspiciousEvent?.timestamp || new Date().toISOString(),
      ruleMatches: matchedRules.map((r) => r.id),
      status: 'OPEN',
    };
    for (const rule of matchedRules) {
      const subject = `Alert: ${behaviorLabel} (${risk})`;
      const body = JSON.stringify({ ...baseMeta, ruleId: rule.id, ruleType: rule.type });
      const createdAt = new Date().toISOString();
      const channels = Array.isArray(rule.channels)
        ? rule.channels
        : String(rule.channels || '').split(',').map((c) => c.trim()).filter(Boolean);
      const uniqueChannels = Array.from(new Set(['web', ...channels]));
      for (const channel of uniqueChannels) {
        try {
          const entry = await repos.notificationLogs.create({
            id: uuid(),
            tenantId,
            channel: channel || 'web',
            severity: risk,
            subject,
            body,
            providerReady: true,
            result: 'queued',
            createdAt,
          });
          alerts.push({
            id: entry.id,
            channel: entry.channel,
            createdAt: entry.createdAt,
            subject: entry.subject,
            ...baseMeta,
            ruleId: rule.id,
          });
          logger.info('[ALERT_CREATED]', {
            tenantId,
            incidentId: incident.id,
            alertId: entry.id,
            risk,
            behavior: incident.behaviorType,
            channel: entry.channel,
          });
          if (entry.channel && entry.channel !== 'web') {
            logger.info('[NOTIFICATION_SENT]', {
              tenantId,
              alertId: entry.id,
              channel: entry.channel,
              risk,
              behavior: incident.behaviorType,
            });
          }
        } catch (err) {
          logger.warn('[ALERT_CREATE_FAILED]', {
            tenantId,
            incidentId: incident.id,
            error: err.message,
          });
        }
      }
    }
  }

  return alerts;
}

async function listAlertsForTenant({ tenantId, repos, limit = 100, offset = 0 } = {}) {
  if (!tenantId || !repos?.notificationLogs) return [];
  const logs = await repos.notificationLogs.listByTenantId(tenantId, {
    channel: 'web',
    limit,
    offset,
  });

  const [registers, locations, cameras] = await Promise.all([
    repos.registers?.listByTenantId ? repos.registers.listByTenantId(tenantId) : [],
    repos.locations?.listByTenantId ? repos.locations.listByTenantId(tenantId) : [],
    repos.cameras?.listByTenantId ? repos.cameras.listByTenantId(tenantId) : [],
  ]);

  return (logs || []).map((log) => {
    let meta = {};
    try {
      meta = JSON.parse(log.body || '{}');
    } catch (err) {
      meta = {};
    }
    const register = meta.registerId ? registers.find((r) => r.id === meta.registerId) : null;
    const location = meta.locationId
      ? locations.find((l) => l.id === meta.locationId)
      : (register ? locations.find((l) => l.id === register.locationId) : null);
    const camera = meta.cameraId ? cameras.find((c) => c.id === meta.cameraId) : null;
    return {
      id: log.id,
      tenantId,
      subject: log.subject,
      createdAt: log.createdAt,
      channel: log.channel,
      severity: log.severity,
      result: log.result,
      behaviorType: meta.behaviorType || null,
      behaviorLabel: meta.behaviorLabel || meta.behaviorType || 'Alert',
      riskLevel: meta.riskLevel || log.severity || 'LOW',
      incidentId: meta.incidentId || null,
      aiAnalysisId: meta.aiAnalysisId || null,
      suspiciousEventId: meta.suspiciousEventId || null,
      registerId: meta.registerId || register?.id || null,
      registerName: register?.name || null,
      locationId: meta.locationId || location?.id || null,
      locationName: location?.name || null,
      cameraId: meta.cameraId || camera?.id || null,
      cameraName: camera?.name || null,
      eventTimestamp: meta.eventTimestamp || null,
      status: meta.status || 'OPEN',
    };
  });
}

module.exports = {
  processIncidentsForAlerts,
  listAlertsForTenant,
  mapBehaviorToRuleType,
};
