const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_SALE_WINDOW_SECONDS = 10;

function detectDrawerOpenNoSale({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const windowSeconds = Number.isFinite(Number(config.drawerNoSaleWindowSeconds))
    ? Number(config.drawerNoSaleWindowSeconds)
    : DEFAULT_SALE_WINDOW_SECONDS;

  const normalizedPos = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));

  const drawerEvents = normalizedPos.filter((p) => p.eventType.includes('drawer'));
  if (!drawerEvents.length) return [];
  const saleEvents = normalizedPos.filter((p) => p.eventType === 'sale');

  const detections = [];

  drawerEvents.forEach((evt) => {
    const ts = evt.timestamp || clip?.timestamp;
    const hasNearbySale = saleEvents.some((sale) => (
      Math.abs(new Date(sale.timestamp) - new Date(evt.timestamp)) <= windowSeconds * 1000
    ));
    if (hasNearbySale) return;

    const bounds = defaultWindowAround(clip, ts, { preSeconds: 2, postSeconds: 8 });
    const baseDetection = {
      behaviorType: 'DRAWER_OPEN_NO_SALE',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.7,
      source: 'POS_RULE',
      evidence: {
        posEventId: evt.id || null,
        timestamp: ts || null,
        salesWithinWindow: hasNearbySale,
        drawerReason: evt.metadata?.reason || null,
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      tl.behaviorType === 'DRAWER_OPEN_NO_SALE'
        || tl.behaviorType === 'MULTIPLE_DRAWER_OPEN'
        || (tl.evidence && tl.evidence.drawerOpen === true)
    ) && windowsOverlap(
      { start: baseDetection.incidentStartSeconds, end: baseDetection.incidentEndSeconds },
      { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
    ));

    if (tlOverlap) {
      baseDetection.source = 'HYBRID';
      const boost = tlOverlap.confidence ? Math.max(baseDetection.confidence, tlOverlap.confidence + 0.05) : baseDetection.confidence + 0.05;
      baseDetection.confidence = Math.min(0.9, boost);
      baseDetection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
    }

    detections.push(baseDetection);
  });

  return detections;
}

module.exports = detectDrawerOpenNoSale;
