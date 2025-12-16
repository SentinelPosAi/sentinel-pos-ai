const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_GAP_SECONDS = 20;
const DEFAULT_TAKE_WINDOW_SECONDS = 60;

// POS_RULE primary: void after sale completion; fallback VOID_AFTER_TAKE when timing suggests handoff.
function detectVoidAfterCustomerLeaves({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const gapSeconds = Number.isFinite(Number(config.voidGapSeconds))
    ? Number(config.voidGapSeconds)
    : DEFAULT_GAP_SECONDS;
  const takeWindowSeconds = Number.isFinite(Number(config.voidTakeWindowSeconds))
    ? Number(config.voidTakeWindowSeconds)
    : DEFAULT_TAKE_WINDOW_SECONDS;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));

  const sales = normalized.filter((p) => p.eventType === 'sale');
  const voids = normalized.filter((p) => p.eventType.includes('void'));

  const detections = [];

  voids.forEach((voidEvt) => {
    const voidTs = new Date(voidEvt.timestamp || clip?.timestamp || Date.now()).getTime();
    const priorSale = sales
      .filter((s) => new Date(s.timestamp).getTime() <= voidTs)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];

    if (!priorSale) return;

    const deltaSec = Math.abs(voidTs - new Date(priorSale.timestamp).getTime()) / 1000;
    const isAfterLeave = deltaSec >= gapSeconds;
    const behaviorType = isAfterLeave ? 'VOID_AFTER_CUSTOMER_LEAVES' : 'VOID_AFTER_TAKE';
    const confidence = isAfterLeave ? 0.8 : 0.75;

    if (!isAfterLeave && deltaSec > takeWindowSeconds) return;

    const bounds = defaultWindowAround(clip, voidEvt.timestamp, { preSeconds: 2, postSeconds: 10 });
    const detection = {
      behaviorType,
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence,
      source: 'POS_RULE',
      evidence: {
        voidEventId: voidEvt.id || null,
        saleEventId: priorSale.id || null,
        deltaSeconds: parseFloat(deltaSec.toFixed(2)),
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      (tl.behaviorType === 'VOID_AFTER_CUSTOMER_LEAVES' || tl.behaviorType === 'VOID_AFTER_TAKE')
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
  });

  return detections;
}

module.exports = detectVoidAfterCustomerLeaves;
