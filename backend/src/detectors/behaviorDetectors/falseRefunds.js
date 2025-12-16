const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_LOOKBACK_MINUTES = 30;

// HYBRID preferred: POS refund with no matching sale/items + 12Labs "no customer" cues.
function detectFalseRefunds({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const lookbackMinutes = Number.isFinite(Number(config.falseRefundLookbackMinutes))
    ? Number(config.falseRefundLookbackMinutes)
    : DEFAULT_LOOKBACK_MINUTES;
  const lookbackMs = lookbackMinutes * 60 * 1000;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const refunds = normalized.filter((p) => p.eventType.includes('refund'));
  if (!refunds.length) return [];
  const sales = normalized.filter((p) => p.eventType === 'sale');

  const detections = [];

  refunds.forEach((refund) => {
    const refundTs = new Date(refund.timestamp || clip?.timestamp || Date.now()).getTime();
    const hasSaleInWindow = sales.some((sale) => {
      const saleTs = new Date(sale.timestamp).getTime();
      return saleTs <= refundTs && refundTs - saleTs <= lookbackMs;
    });
    const noItems = Array.isArray(refund.metadata?.items) && refund.metadata.items.length === 0;
    if (hasSaleInWindow && !noItems) return;

    const bounds = defaultWindowAround(clip, refund.timestamp, { preSeconds: 2, postSeconds: 10 });
    const baseDetection = {
      behaviorType: 'FALSE_REFUNDS',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.7,
      source: 'POS_RULE',
      evidence: {
        posEventId: refund.id || null,
        timestamp: refund.timestamp || null,
        hasSaleInWindow,
        noItems,
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      (tl.behaviorType === 'FALSE_REFUNDS' || tl.behaviorType === 'REFUND_FRAUD')
      && windowsOverlap(
        { start: baseDetection.incidentStartSeconds, end: baseDetection.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));

    if (tlOverlap) {
      baseDetection.source = 'HYBRID';
      baseDetection.confidence = 0.9;
      baseDetection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
      baseDetection.evidence.noCustomer = tlOverlap.evidence?.noCustomer || null;
    }

    detections.push(baseDetection);
  });

  // 12LABS-only refund fraud when no POS refunds exist
  if (!refunds.length && Array.isArray(twelveLabs)) {
    twelveLabs
      .filter((tl) => tl.behaviorType === 'FALSE_REFUNDS')
      .forEach((tl) => detections.push({
        behaviorType: 'FALSE_REFUNDS',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || 0.6,
        source: '12LABS',
        evidence: tl.evidence || {},
      }));
  }

  return detections;
}

module.exports = detectFalseRefunds;
