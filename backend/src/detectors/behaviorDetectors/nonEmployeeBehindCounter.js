const { defaultWindowAround } = require('../utils');

// Non-employee behind counter. 12LABS primary.
function detectNonEmployeeBehindCounter({
  clip,
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'NON_EMPLOYEE_BEHIND_COUNTER')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 6;
      detections.push({
        behaviorType: 'NON_EMPLOYEE_BEHIND_COUNTER',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectNonEmployeeBehindCounter;
