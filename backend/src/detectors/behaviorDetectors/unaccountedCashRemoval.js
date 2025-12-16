const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_JUSTIFICATION_WINDOW_SECONDS = 90;

function detectUnaccountedCashRemoval({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const justifyWindow = Number.isFinite(Number(config.cashJustificationWindowSeconds))
    ? Number(config.cashJustificationWindowSeconds)
    : DEFAULT_JUSTIFICATION_WINDOW_SECONDS;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const cashEvents = normalized.filter((p) => (
    p.eventType.includes('cash')
    || p.eventType.includes('payout')
    || p.eventType.includes('drop')
    || p.eventType.includes('removal')
  ));
  const justificationEvents = normalized.filter((p) => (
    p.eventType === 'sale'
    || p.eventType.includes('refund')
    || p.eventType.includes('void')
  ));

  const detections = [];
  const matchedTl = new Set();

  cashEvents.forEach((evt) => {
    const ts = evt.timestamp || clip?.timestamp;
    const evtTime = new Date(ts).getTime();
    const hasJustification = justificationEvents.some((j) => (
      Math.abs(new Date(j.timestamp).getTime() - evtTime) <= justifyWindow * 1000
    ));
    if (hasJustification) return;

    const bounds = defaultWindowAround(clip, ts, { preSeconds: 2, postSeconds: 8 });
    const detection = {
      behaviorType: 'UNACCOUNTED_CASH_REMOVAL',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.7,
      source: 'POS_RULE',
      evidence: {
        posEventId: evt.id || null,
        timestamp: ts || null,
        justificationEvents: [],
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      (tl.behaviorType === 'UNACCOUNTED_CASH_REMOVAL' || tl.behaviorType === 'NO_SALE_CASH_REMOVAL')
      && windowsOverlap(
        { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));

    if (tlOverlap) {
      detection.source = 'HYBRID';
      detection.confidence = Math.max(0.85, tlOverlap.confidence || detection.confidence);
      detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
      matchedTl.add(tlOverlap.evidence?.id || tlOverlap.id || JSON.stringify(tlOverlap));
    }

    detections.push(detection);
  });

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'UNACCOUNTED_CASH_REMOVAL')
    .forEach((tl) => {
      const key = tl.evidence?.id || tl.id || JSON.stringify(tl);
      if (matchedTl.has(key)) return;
      detections.push({
        behaviorType: 'UNACCOUNTED_CASH_REMOVAL',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || { twelveLabsBehavior: tl.behaviorType },
      });
    });

  return detections;
}

module.exports = detectUnaccountedCashRemoval;
