const { defaultWindowAround } = require('../utils');

// Customer conceals item (non-scan concealment). 12LABS primary.
function detectItemConcealmentCustomer({
  clip,
  posEvents = [], // unused but kept for interface parity
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'ITEM_CONCEALMENT_CUSTOMER')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'ITEM_CONCEALMENT_CUSTOMER',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.78,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  // If no TL, fallback to nothing (POS not reliable for concealment).
  if (!detections.length && posEvents && posEvents.length) {
    // No POS_RULE implementation; concealment is vision-first. Degrade gracefully.
  }

  return detections;
}

module.exports = detectItemConcealmentCustomer;
