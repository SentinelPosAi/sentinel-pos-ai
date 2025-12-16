const { defaultWindowAround } = require('../utils');

// Customer reaches into the cash drawer/register area. 12LABS primary risk signal.
function detectCustomerReachingIntoDrawer({
  clip,
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'CUSTOMER_REACHING_INTO_DRAWER')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'CUSTOMER_REACHING_INTO_DRAWER',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.75,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectCustomerReachingIntoDrawer;
