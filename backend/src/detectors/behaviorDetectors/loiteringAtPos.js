// Loitering at POS (pattern signal). 12LABS primary.
function detectLoiteringAtPos({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'LOITERING_AT_POS')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 12;
      detections.push({
        behaviorType: 'LOITERING_AT_POS',
        incidentStartSeconds: start,
        incidentEndSeconds: end > start ? end : start + 1,
        confidence: tl.confidence || 0.6,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectLoiteringAtPos;
