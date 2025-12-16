// Suspicious register activity (generic register anomaly). 12LABS primary, only when no higher-priority behavior matches.
function detectSuspiciousRegisterActivity({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];
  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SUSPICIOUS_REGISTER_ACTIVITY')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 6;
      detections.push({
        behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY',
        incidentStartSeconds: start,
        incidentEndSeconds: end > start ? end : start + 1,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });
  return detections;
}

module.exports = detectSuspiciousRegisterActivity;
