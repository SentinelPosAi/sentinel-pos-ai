const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_WINDOW_MINUTES = 30;
const DEFAULT_THRESHOLD = 3;

// POS_RULE: aggregate excessive refunds cluster; HYBRID when 12Labs refund segments overlap.
function detectExcessiveRefunds({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const windowMinutes = Number.isFinite(Number(config.refundWindowMinutes))
    ? Number(config.refundWindowMinutes)
    : DEFAULT_WINDOW_MINUTES;
  const threshold = Number.isFinite(Number(config.excessiveRefundThreshold))
    ? Number(config.excessiveRefundThreshold)
    : DEFAULT_THRESHOLD;
  const windowMs = windowMinutes * 60 * 1000;

  const refunds = (posEvents || [])
    .map((p) => ({ ...p, eventType: String(p.eventType || '').toLowerCase() }))
    .filter((p) => p.eventType.includes('refund'))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  if (refunds.length < threshold) return [];

  const detections = [];
  let startIdx = 0;
  for (let i = 0; i < refunds.length; i += 1) {
    const windowStart = new Date(refunds[i].timestamp).getTime();
    while (startIdx < refunds.length && new Date(refunds[startIdx].timestamp).getTime() < windowStart - windowMs) {
      startIdx += 1;
    }
    const slice = refunds.slice(startIdx, i + 1);
    if (slice.length >= threshold) {
      const first = slice[0];
      const last = slice[slice.length - 1];
      const startBounds = defaultWindowAround(clip, first.timestamp, { preSeconds: 2, postSeconds: 0 });
      const endBounds = defaultWindowAround(clip, last.timestamp, { preSeconds: 0, postSeconds: 10 });
      const detection = {
        behaviorType: 'EXCESSIVE_REFUNDS',
        incidentStartSeconds: startBounds.startSeconds,
        incidentEndSeconds: endBounds.endSeconds,
        confidence: 0.8,
        source: 'POS_RULE',
        evidence: {
          refundEventIds: slice.map((s) => s.id).filter(Boolean),
          count: slice.length,
          windowMinutes,
        },
      };

      const tlOverlap = (twelveLabs || []).find((tl) => (
        (tl.behaviorType || '').includes('REFUND')
        && windowsOverlap(
          { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
          { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
        )
      ));
      if (tlOverlap) {
        detection.source = 'HYBRID';
        detection.confidence = Math.min(0.9, Math.max(detection.confidence, (tlOverlap.confidence || 0.8) + 0.05));
        detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
      }

      detections.push(detection);
      // move window past this cluster to avoid duplicates
      startIdx = i + 1;
    }
  }

  return detections;
}

module.exports = detectExcessiveRefunds;
