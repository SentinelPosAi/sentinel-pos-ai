// Oversized bag near POS; 12LABS primary risk signal.
function detectSuspiciousBagSizeNearPos({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SUSPICIOUS_BAG_SIZE_NEAR_POS')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 6;
      detections.push({
        behaviorType: 'SUSPICIOUS_BAG_SIZE_NEAR_POS',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.6,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectSuspiciousBagSizeNearPos;
