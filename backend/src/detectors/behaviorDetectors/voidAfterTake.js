const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_WINDOW_SECONDS = 60;

// Void after take: void shortly after items handed/transaction completion. POS_RULE with HYBRID bump when 12Labs confirms handoff.
function detectVoidAfterTake({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const windowSeconds = Number.isFinite(Number(config.voidAfterTakeWindowSeconds))
    ? Number(config.voidAfterTakeWindowSeconds)
    : DEFAULT_WINDOW_SECONDS;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));

  const sales = normalized.filter((p) => p.eventType === 'sale');
  const voids = normalized.filter((p) => p.eventType.includes('void'));
  const detections = [];

  voids.forEach((voidEvt) => {
    const voidTs = new Date(voidEvt.timestamp || clip?.timestamp || Date.now()).getTime();
    const priorSale = sales.find((s) => {
      const saleTs = new Date(s.timestamp).getTime();
      const deltaSec = (voidTs - saleTs) / 1000;
      return deltaSec >= 0 && deltaSec <= windowSeconds;
    });
    if (!priorSale) return;

    const bounds = defaultWindowAround(clip, voidEvt.timestamp, { preSeconds: 1, postSeconds: 10 });
    const detection = {
      behaviorType: 'VOID_AFTER_TAKE',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.8,
      source: 'POS_RULE',
      evidence: {
        voidEventId: voidEvt.id || null,
        saleEventId: priorSale.id || null,
        deltaSeconds: parseFloat(((voidTs - new Date(priorSale.timestamp).getTime()) / 1000).toFixed(2)),
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      tl.behaviorType === 'VOID_AFTER_TAKE'
      && windowsOverlap(
        { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));
    if (tlOverlap) {
      detection.source = 'HYBRID';
      detection.confidence = 0.9;
      detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
    }

    detections.push(detection);
  });

  if (!detections.length) {
    (twelveLabs || [])
      .filter((tl) => tl.behaviorType === 'VOID_AFTER_TAKE')
      .forEach((tl) => detections.push({
        behaviorType: 'VOID_AFTER_TAKE',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || 0.75,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      }));
  }

  return detections;
}

module.exports = detectVoidAfterTake;
