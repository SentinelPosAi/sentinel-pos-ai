const { defaultWindowAround, windowsOverlap } = require('../utils');

// Employee conceals an item (non-cash). 12LABS primary with optional HYBRID bump if POS hints exist.
function detectItemConcealmentEmployee({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'ITEM_CONCEALMENT_EMPLOYEE')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'ITEM_CONCEALMENT_EMPLOYEE',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.8,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  // HYBRID: weak POS hint (e.g., void/override nearby)
  const posHints = (posEvents || []).filter((p) => {
    const t = String(p.eventType || '').toLowerCase();
    return t.includes('void') || t.includes('override');
  });
  const hybrid = detections.map((det) => {
    const hint = posHints.find((p) => windowsOverlap(
      { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
      defaultWindowAround(clip, p.timestamp || clip?.timestamp || null, { preSeconds: 1, postSeconds: 6 }),
    ));
    if (hint) {
      return {
        ...det,
        source: 'HYBRID',
        confidence: Math.min(0.95, (det.confidence || 0.8) + 0.1),
        evidence: { ...(det.evidence || {}), posEventId: hint.id || null },
      };
    }
    return det;
  });

  return hybrid;
}

module.exports = detectItemConcealmentEmployee;
