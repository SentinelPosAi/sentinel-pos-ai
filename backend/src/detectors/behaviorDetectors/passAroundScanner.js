const { defaultWindowAround } = require('../utils');

const BASE_CONFIDENCE = 0.75;
const HYBRID_CONFIDENCE = 0.88;

// Pass-around scanner: item bypasses scanner. 12LABS primary; HYBRID if POS lacks scan near movement window.
function detectPassAroundScanner({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'PASS_AROUND_SCANNER')
    .forEach((tl) => detections.push({
      behaviorType: 'PASS_AROUND_SCANNER',
      incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
      incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
      confidence: tl.confidence || BASE_CONFIDENCE,
      source: tl.source || '12LABS',
      evidence: tl.evidence || {},
    }));

  // POS corroboration: if there are POS scan events, ensure none fall in TL window, then mark HYBRID
  const scanEvents = (posEvents || []).filter((p) => String(p.eventType || '').toLowerCase().includes('scan'));
  const hybrid = detections.map((det) => {
    if (!scanEvents.length) return det;
    const detStartMs = det.incidentStartSeconds * 1000;
    const detEndMs = det.incidentEndSeconds * 1000;
    const hasScanOverlap = scanEvents.some((s) => {
      const offset = defaultWindowAround(clip, s.timestamp || clip?.timestamp || null, { preSeconds: 0, postSeconds: 0 }).anchorSeconds * 1000;
      return offset >= detStartMs && offset <= detEndMs;
    });
    if (!hasScanOverlap) {
      return {
        ...det,
        source: 'HYBRID',
        confidence: HYBRID_CONFIDENCE,
        evidence: { ...(det.evidence || {}), scanMismatch: true },
      };
    }
    return det;
  });

  return hybrid;
}

module.exports = detectPassAroundScanner;
