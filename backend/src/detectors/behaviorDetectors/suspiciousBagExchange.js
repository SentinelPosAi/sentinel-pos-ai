// Suspicious bag exchange. 12LABS primary; POS corroboration skipped unless strong signals emerge.
function detectSuspiciousBagExchange({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SUSPICIOUS_BAG_EXCHANGE')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'SUSPICIOUS_BAG_EXCHANGE',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectSuspiciousBagExchange;
