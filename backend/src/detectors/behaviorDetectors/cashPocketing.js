const { defaultWindowAround } = require('../utils');

function detectCashPocketing({
  clip,
  posEvents = [], // unused but kept for consistent signature
  twelveLabs = [],
}) {
  const detections = [];
  const tlCandidates = (twelveLabs || []).filter((tl) => tl.behaviorType === 'CASH_POCKETING');
  tlCandidates.forEach((tl) => {
    const bounds = {
      startSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
      endSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? null,
    };
    if (bounds.endSeconds === null) {
      const fallback = defaultWindowAround(clip, clip?.timestamp, { preSeconds: 1, postSeconds: 7 });
      bounds.startSeconds = fallback.startSeconds;
      bounds.endSeconds = fallback.endSeconds;
    }
    const detection = {
      behaviorType: 'CASH_POCKETING',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: tl.confidence || 0.72,
      source: tl.source || '12LABS',
      evidence: {
        ...tl.evidence,
        twelveLabsBehavior: tl.behaviorType,
      },
    };
    if (detection.evidence?.noCustomer === true) {
      detection.confidence = Math.max(detection.confidence, 0.85);
    } else if (detection.evidence?.noCustomer === false) {
      detection.confidence = Math.max(detection.confidence, 0.7);
    }
    detections.push(detection);
  });

  return detections;
}

module.exports = detectCashPocketing;
