const { v4: uuid } = require('uuid');
const { DEFAULT_POLICY } = require('../config/signalQualityPolicy');

function clamp(val, min = 1, max = 100) {
  return Math.max(min, Math.min(max, val));
}

function overlaps(a, b) {
  if (!a || !b) return false;
  const aStart = Number(a.incidentStartSeconds ?? a.startOffsetSeconds ?? a.start ?? 0);
  const aEnd = Number(a.incidentEndSeconds ?? a.endOffsetSeconds ?? a.end ?? aStart);
  const bStart = Number(b.incidentStartSeconds ?? b.startOffsetSeconds ?? b.start ?? 0);
  const bEnd = Number(b.incidentEndSeconds ?? b.endOffsetSeconds ?? b.end ?? bStart);
  if (!Number.isFinite(aStart) || !Number.isFinite(aEnd) || !Number.isFinite(bStart) || !Number.isFinite(bEnd)) return false;
  return aStart < bEnd && bStart < aEnd;
}

function tierFor({ behaviorType, riskScore, confidence, policy, planCode }) {
  const thresholds = policy.planOverrides?.[planCode] || policy.thresholds;
  const noiseMax = thresholds?.noiseMax ?? policy.thresholds.noiseMax;
  const reviewMax = thresholds?.reviewMax ?? policy.thresholds.reviewMax;
  if (policy.alwaysNoise?.has?.(behaviorType)) return 'NOISE';
  let tier = 'CRITICAL';
  if (riskScore <= noiseMax) tier = 'NOISE';
  else if (riskScore <= reviewMax) tier = 'REVIEW';
  if (policy.minReview?.has?.(behaviorType) && tier === 'NOISE') tier = 'REVIEW';
  const criticalConf = policy.criticalIfConfidenceGte?.[behaviorType];
  if (criticalConf !== undefined && Number(confidence) >= criticalConf) {
    tier = 'CRITICAL';
  }
  return tier;
}

function applyConfidenceDecay({ incident, repeatCount, policy }) {
  const base = Number(incident.confidence || 0);
  const decay = policy.dedupe?.decayPerRepeat ?? 0;
  const floor = policy.dedupe?.minConfidenceFloor ?? 0;
  const effective = Math.max(floor, base * ((1 - decay) ** repeatCount));
  return effective;
}

function correlateIncidents({ incidents, policy }) {
  const cfg = policy.correlation || {};
  const windowSeconds = Number(cfg.windowSeconds || 0);
  if (!windowSeconds || !Array.isArray(incidents) || !incidents.length) return incidents;

  const eligible = incidents.filter((i) => {
    const quality = i.evidence?.quality;
    if (!quality) return false;
    if (quality.suppressed) return false;
    if (!cfg.eligibleTiers?.includes?.(quality.tier)) return false;
    if (quality.correlated) return false;
    if (quality.tier === 'CRITICAL') return false;
    if (i.behaviorType === 'SUSPICIOUS_ACTIVITY') return false;
    return true;
  });

  eligible.sort((a, b) => (a.incidentStartSeconds ?? 0) - (b.incidentStartSeconds ?? 0));

  const correlated = [];
  const used = new Set();

  for (let i = 0; i < eligible.length; i += 1) {
    if (used.has(eligible[i].id)) continue;
    const group = [eligible[i]];
    const anchor = Number(eligible[i].incidentStartSeconds || 0);
    for (let j = i + 1; j < eligible.length; j += 1) {
      if (used.has(eligible[j].id)) continue;
      const start = Number(eligible[j].incidentStartSeconds || 0);
      if (start - anchor <= windowSeconds) {
        group.push(eligible[j]);
      }
    }
    if (group.length < (cfg.minIncidents || 2)) continue;
    const behaviors = Array.from(new Set(group.map((g) => g.behaviorType).filter(Boolean)));
    if (cfg.requireDifferentBehaviorTypes && behaviors.length < 2) continue;
    if (group.some((g) => g.evidence?.quality?.suppressed)) continue;
    if (group.some((g) => g.evidence?.quality?.tier === 'CRITICAL')) continue;

    const groupId = uuid();
    const weightFor = (bt) => cfg.behaviorWeights?.[bt] || 1;
    const totalWeight = group.reduce((sum, g) => sum + weightFor(g.behaviorType), 0) || 1;
    const weightedConf = group.reduce((sum, g) => sum + (g.evidence?.quality?.effectiveConfidence || g.confidence || 0) * weightFor(g.behaviorType), 0) / totalWeight;
    const avgEffective = group.reduce((sum, g) => sum + (g.evidence?.quality?.effectiveConfidence || g.confidence || 0), 0) / group.length;

    const startSeconds = Math.min(...group.map((g) => Number(g.incidentStartSeconds || 0)));
    const endSeconds = Math.max(...group.map((g) => Number(g.incidentEndSeconds || 0)));
    const maxRisk = Math.max(...group.map((g) => Number(g.riskScore || 0)));

    const behaviorsDetail = group.map((g) => ({
      id: g.id,
      behaviorType: g.behaviorType,
      tier: g.evidence?.quality?.tier || null,
      effectiveConfidence: g.evidence?.quality?.effectiveConfidence || g.confidence || null,
      effectiveRiskScore: g.evidence?.quality?.effectiveRiskScore || g.riskScore || null,
      start: Number(g.incidentStartSeconds || 0),
      end: Number(g.incidentEndSeconds || 0),
    }));

    const correlatedIncident = {
      ...group[0],
      id: uuid(),
      behaviorType: 'CORRELATED_RISK',
      source: 'HYBRID',
      incidentStartSeconds: startSeconds,
      incidentEndSeconds: endSeconds,
      confidence: parseFloat(weightedConf.toFixed(3)),
      riskScore: Math.min(100, maxRisk + 10),
      evidence: {
        ...(group[0].evidence || {}),
        correlation: {
          correlatedIncidentIds: group.map((g) => g.id).filter(Boolean),
          behaviors: behaviorsDetail,
          rule: 'multi_signal_escalation',
          correlationGroupId: groupId,
        },
      },
    };

    const correlatedQuality = {
      tier: cfg.escalateTo || 'CRITICAL',
      effectiveConfidence: parseFloat(Math.min(1, avgEffective + 0.15).toFixed(3)),
      effectiveRiskScore: Math.min(100, Math.round((maxRisk + 10) * (Math.min(1, avgEffective + 0.15) / Math.max(correlatedIncident.confidence || 0.0001, 0.0001)))),
      suppressed: false,
      repeatCount: 0,
      dedupeKey: `${group[0].tenantId || 'tenant'}:${group[0].cameraId || 'unknown'}:CORRELATED_RISK`,
      correlated: true,
      correlationGroupId: groupId,
      mutedByCorrelation: false,
    };
    correlatedIncident.evidence.quality = correlatedQuality;

    group.forEach((g) => {
      used.add(g.id);
      const q = g.evidence?.quality || {};
      q.correlated = true;
      q.correlationGroupId = groupId;
      q.suppressed = true;
      q.suppressionReason = 'correlated_group';
      q.mutedByCorrelation = true;
      g.evidence = { ...(g.evidence || {}), quality: q };
    });

    correlated.push(correlatedIncident);
  }

  const enrichedIds = new Set(correlated.flatMap((c) => c.evidence?.correlation?.correlatedIncidentIds || []));
  const passthrough = incidents.map((i) => (enrichedIds.has(i.id) ? i : i));
  return passthrough.concat(correlated);
}

function evaluateSignalQuality({
  tenantId,
  planCode,
  clipId = null,
  cameraId = null,
  incidents = [],
  recentIncidents = [],
  policy = DEFAULT_POLICY,
}) {
  const dedupeWindow = Number(policy.dedupe?.windowSeconds || 0);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const sinceSeconds = dedupeWindow > 0 ? nowSeconds - dedupeWindow : null;

  const dedupeKeyFor = (incident) => {
    const cam = incident.cameraId || cameraId || 'unknown';
    return `${tenantId || 'tenant'}:${cam}:${incident.behaviorType || 'unknown'}`;
  };

  const getRepeatCount = (incident) => {
    const key = dedupeKeyFor(incident);
    const matches = (recentIncidents || []).filter((ri) => {
      if (ri.behaviorType !== incident.behaviorType) return false;
      if (tenantId && ri.tenantId && ri.tenantId !== tenantId) return false;
      const camMatch = (ri.cameraId || 'unknown') === (incident.cameraId || cameraId || 'unknown');
      if (!camMatch) return false;
      if (sinceSeconds !== null) {
        const ts = Math.floor(new Date(ri.eventTimestamp || ri.createdAt || 0).getTime() / 1000);
        if (Number.isFinite(ts) && ts < sinceSeconds) return false;
      }
      return true;
    });
    return matches.length;
  };

  const enriched = incidents.map((incident) => {
    const baseRisk = Number.isFinite(Number(incident.riskScore)) ? Number(incident.riskScore) : 0;
    const repeatCount = getRepeatCount(incident);
    const effectiveConfidence = applyConfidenceDecay({ incident, repeatCount, policy });
    const existingQuality = incident.evidence?.quality || {};
    let tier = tierFor({
      behaviorType: incident.behaviorType,
      riskScore: baseRisk,
      confidence: incident.confidence,
      policy,
      planCode,
    });

    const effectiveRiskScore = clamp(
      Math.round(baseRisk * (effectiveConfidence / Math.max(Number(incident.confidence || 0.0001), 0.0001))),
    );

    if (tier === 'CRITICAL' && effectiveConfidence < 0.6) tier = 'REVIEW';
    if (tier === 'REVIEW' && effectiveConfidence < 0.5) tier = 'NOISE';

    // Re-apply constraints after downgrades
    if (policy.alwaysNoise?.has?.(incident.behaviorType)) tier = 'NOISE';
    if (policy.minReview?.has?.(incident.behaviorType) && tier === 'NOISE') tier = 'REVIEW';
    const criticalConf = policy.criticalIfConfidenceGte?.[incident.behaviorType];
    if (criticalConf !== undefined && effectiveConfidence >= criticalConf) tier = 'CRITICAL';

    const quality = {
      ...existingQuality,
      tier,
      effectiveConfidence: parseFloat(effectiveConfidence.toFixed(3)),
      effectiveRiskScore,
      suppressed: existingQuality.suppressed || false,
      suppressionReason: existingQuality.suppressed ? existingQuality.suppressionReason : undefined,
      repeatCount,
      dedupeKey: dedupeKeyFor(incident),
    };

    const mergedEvidence = { ...(incident.evidence || {}) };
    mergedEvidence.quality = quality;

    return { ...incident, evidence: mergedEvidence };
  });

  // Fallback suppression for SUSPICIOUS_ACTIVITY and duplicate floor suppression
  enriched.forEach((incident, idx) => {
    const quality = incident.evidence?.quality;
    if (!quality) return;
    if (incident.behaviorType === 'SUSPICIOUS_ACTIVITY') {
      const suppressOverlap = policy.fallback?.suppressIfAnyOtherIncidentOverlaps;
      const suppressNoise = policy.fallback?.suppressIfTierWouldBeNoise;
      const hasOverlap = suppressOverlap
        ? enriched.some((other, j) => (
          j !== idx
          && other.behaviorType !== 'SUSPICIOUS_ACTIVITY'
          && overlaps(incident, other)
        ))
        : false;
      if (hasOverlap) {
        quality.suppressed = true;
        quality.suppressionReason = 'overlaps_higher_priority';
      } else if (suppressNoise && quality.tier === 'NOISE') {
        quality.suppressed = true;
        quality.suppressionReason = 'noise_fallback_suppressed';
      }
    }
    if (!quality.suppressed && quality.repeatCount >= 3 && quality.effectiveConfidence <= (policy.dedupe?.minConfidenceFloor ?? 0.45)) {
      quality.suppressed = true;
      quality.suppressionReason = 'duplicate_confidence_floor';
    }
    incident.evidence.quality = quality;
  });

  const withCorrelation = correlateIncidents({ incidents: enriched, policy });

  return { incidents: withCorrelation, summary: { count: withCorrelation.length } };
}

module.exports = { evaluateSignalQuality };
