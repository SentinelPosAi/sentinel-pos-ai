const { defaultWindowAround, windowsOverlap } = require('../utils');

// HYBRID: refund with no customer/items, lower bar than FALSE_REFUNDS.
function detectRefundFraud({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const refunds = normalized.filter((p) => p.eventType.includes('refund'));
  const detections = [];

  refunds.forEach((refund) => {
    const bounds = defaultWindowAround(clip, refund.timestamp, { preSeconds: 2, postSeconds: 10 });
    const detection = {
      behaviorType: 'REFUND_FRAUD',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.7,
      source: 'POS_RULE',
      evidence: {
        posEventId: refund.id || null,
        timestamp: refund.timestamp || null,
        note: refund.metadata?.reason || null,
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      (tl.behaviorType === 'REFUND_FRAUD' || tl.behaviorType === 'FALSE_REFUNDS')
      && windowsOverlap(
        { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));
    if (tlOverlap) {
      detection.source = 'HYBRID';
      detection.confidence = Math.max(0.85, tlOverlap.confidence || detection.confidence);
      detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
      detection.evidence.noCustomer = tlOverlap.evidence?.noCustomer || null;
    }

    detections.push(detection);
  });

  // 12LABS-only when no POS refund present
  (twelveLabs || []).filter((tl) => tl.behaviorType === 'REFUND_FRAUD').forEach((tl) => {
    detections.push({
      behaviorType: 'REFUND_FRAUD',
      incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
      incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
      confidence: tl.confidence || 0.65,
      source: tl.source || '12LABS',
      evidence: tl.evidence || {},
    });
  });

  return detections;
}

module.exports = detectRefundFraud;
