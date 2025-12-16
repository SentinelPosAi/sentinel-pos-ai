// Suspicious behavior at self-checkout. 12LABS primary.
function detectSuspiciousSelfCheckoutBehavior({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];
  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR',
        incidentStartSeconds: start,
        incidentEndSeconds: end > start ? end : start + 1,
        confidence: tl.confidence || 0.75,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });
  return detections;
}

module.exports = detectSuspiciousSelfCheckoutBehavior;
