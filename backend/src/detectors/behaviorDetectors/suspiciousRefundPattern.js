const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_RAPID_SECONDS = 120;
const DEFAULT_REPEATED_AMOUNT_THRESHOLD = 2;

// POS_RULE: detect clustered refund anomalies (rapid sequence, repeated amount, no receipt flag, post-sale).
function detectSuspiciousRefundPattern({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const rapidSeconds = Number.isFinite(Number(config.rapidRefundSeconds))
    ? Number(config.rapidRefundSeconds)
    : DEFAULT_RAPID_SECONDS;
  const repeatedAmountThreshold = Number.isFinite(Number(config.repeatedAmountThreshold))
    ? Number(config.repeatedAmountThreshold)
    : DEFAULT_REPEATED_AMOUNT_THRESHOLD;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const refunds = normalized
    .filter((p) => p.eventType.includes('refund'))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  if (!refunds.length) return [];

  const sales = normalized.filter((p) => p.eventType === 'sale');
  const detections = [];

  // Repeated amount pattern
  const amountMap = refunds.reduce((acc, r) => {
    const amt = Number(r.amount);
    if (!Number.isFinite(amt)) return acc;
    acc[amt] = acc[amt] || [];
    acc[amt].push(r);
    return acc;
  }, {});

  Object.values(amountMap).forEach((group) => {
    if (group.length >= repeatedAmountThreshold) {
      const first = group[0];
      const last = group[group.length - 1];
      const startBounds = defaultWindowAround(clip, first.timestamp, { preSeconds: 2, postSeconds: 0 });
      const endBounds = defaultWindowAround(clip, last.timestamp, { preSeconds: 0, postSeconds: 10 });
      detections.push({
        behaviorType: 'SUSPICIOUS_REFUND_PATTERN',
        incidentStartSeconds: startBounds.startSeconds,
        incidentEndSeconds: endBounds.endSeconds,
        confidence: 0.75,
        source: 'POS_RULE',
        evidence: {
          patternType: 'REPEATED_AMOUNT',
          amount: Number(group[0].amount),
          refundEventIds: group.map((g) => g.id).filter(Boolean),
        },
      });
    }
  });

  // Rapid sequence pattern
  for (let i = 1; i < refunds.length; i += 1) {
    const prevTs = new Date(refunds[i - 1].timestamp).getTime();
    const currTs = new Date(refunds[i].timestamp).getTime();
    if (currTs - prevTs <= rapidSeconds * 1000) {
      const startBounds = defaultWindowAround(clip, refunds[i - 1].timestamp, { preSeconds: 2, postSeconds: 0 });
      const endBounds = defaultWindowAround(clip, refunds[i].timestamp, { preSeconds: 0, postSeconds: 10 });
      detections.push({
        behaviorType: 'SUSPICIOUS_REFUND_PATTERN',
        incidentStartSeconds: startBounds.startSeconds,
        incidentEndSeconds: endBounds.endSeconds,
        confidence: 0.75,
        source: 'POS_RULE',
        evidence: {
          patternType: 'RAPID_SEQUENCE',
          refundEventIds: [refunds[i - 1].id, refunds[i].id].filter(Boolean),
          deltaSeconds: parseFloat(((currTs - prevTs) / 1000).toFixed(2)),
        },
      });
    }
  }

  // No receipt cluster
  const noReceipt = refunds.filter((r) => r.metadata?.noReceipt === true);
  if (noReceipt.length >= 2) {
    const first = noReceipt[0];
    const last = noReceipt[noReceipt.length - 1];
    const startBounds = defaultWindowAround(clip, first.timestamp, { preSeconds: 2, postSeconds: 0 });
    const endBounds = defaultWindowAround(clip, last.timestamp, { preSeconds: 0, postSeconds: 10 });
    detections.push({
      behaviorType: 'SUSPICIOUS_REFUND_PATTERN',
      incidentStartSeconds: startBounds.startSeconds,
      incidentEndSeconds: endBounds.endSeconds,
      confidence: 0.75,
      source: 'POS_RULE',
      evidence: {
        patternType: 'NO_RECEIPT_CLUSTER',
        refundEventIds: noReceipt.map((r) => r.id).filter(Boolean),
      },
    });
  }

  // Post-sale refund (immediate refund after sale)
  refunds.forEach((refund) => {
    const refundTs = new Date(refund.timestamp).getTime();
    const sale = sales.find((s) => {
      const saleTs = new Date(s.timestamp).getTime();
      return saleTs <= refundTs && refundTs - saleTs <= 5 * 60 * 1000;
    });
    if (sale) {
      const bounds = defaultWindowAround(clip, refund.timestamp, { preSeconds: 2, postSeconds: 10 });
      detections.push({
        behaviorType: 'SUSPICIOUS_REFUND_PATTERN',
        incidentStartSeconds: bounds.startSeconds,
        incidentEndSeconds: bounds.endSeconds,
        confidence: 0.75,
        source: 'POS_RULE',
        evidence: {
          patternType: 'POST_SALE_REFUND',
          refundEventIds: [refund.id].filter(Boolean),
          saleEventId: sale.id || null,
        },
      });
    }
  });

  // HYBRID bump with TwelveLabs refund confirmations
  const withHybrid = detections.map((det) => {
    const tlOverlap = (twelveLabs || []).find((tl) => (
      (tl.behaviorType || '').includes('REFUND')
      && windowsOverlap(
        { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));
    if (tlOverlap) {
      return {
        ...det,
        source: 'HYBRID',
        confidence: Math.min(0.9, (det.confidence || 0.75) + 0.1),
        evidence: { ...(det.evidence || {}), twelveLabsBehavior: tlOverlap.behaviorType },
      };
    }
    return det;
  });

  return withHybrid;
}

module.exports = detectSuspiciousRefundPattern;
