const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_WINDOW_MINUTES = 5;
const DEFAULT_MIN_COUNT = 2;

function detectMultipleDrawerOpen({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const windowMinutes = Number.isFinite(Number(config.multipleDrawerWindowMinutes))
    ? Number(config.multipleDrawerWindowMinutes)
    : DEFAULT_WINDOW_MINUTES;
  const minCount = Number.isFinite(Number(config.multipleDrawerOpenMinCount))
    ? Number(config.multipleDrawerOpenMinCount)
    : DEFAULT_MIN_COUNT;
  const windowMs = windowMinutes * 60 * 1000;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const drawerEvents = normalized
    .filter((p) => p.eventType.includes('drawer'))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  if (drawerEvents.length < minCount) return [];

  const saleEvents = normalized.filter((p) => p.eventType === 'sale');
  const usedIds = new Set();
  const detections = [];

  for (let i = 0; i < drawerEvents.length; i += 1) {
    const startEvt = drawerEvents[i];
    if (usedIds.has(startEvt.id)) continue;
    const startTs = new Date(startEvt.timestamp).getTime();
    const windowEnd = startTs + windowMs;
    const group = drawerEvents.filter((evt) => {
      const ts = new Date(evt.timestamp).getTime();
      return ts >= startTs && ts <= windowEnd;
    });
    if (group.length < minCount) continue;

    const lastEvt = group[group.length - 1];
    const hasSale = saleEvents.some((sale) => {
      const saleTs = new Date(sale.timestamp).getTime();
      return saleTs >= startTs && saleTs <= windowEnd;
    });
    if (hasSale) continue;

    group.forEach((evt) => usedIds.add(evt.id));
    const boundsStart = defaultWindowAround(clip, startEvt.timestamp, { preSeconds: 2, postSeconds: 0 });
    const boundsEnd = defaultWindowAround(clip, lastEvt.timestamp, { preSeconds: 0, postSeconds: 8 });

    const detection = {
      behaviorType: 'MULTIPLE_DRAWER_OPEN',
      incidentStartSeconds: boundsStart.startSeconds,
      incidentEndSeconds: boundsEnd.endSeconds,
      confidence: 0.75,
      source: 'POS_RULE',
      evidence: {
        drawerEventIds: group.map((g) => g.id).filter(Boolean),
        count: group.length,
        windowMinutes,
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => (
      tl.behaviorType === 'MULTIPLE_DRAWER_OPEN' || tl.behaviorType === 'DRAWER_OPEN_NO_SALE'
    ) && windowsOverlap(
      { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
      { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
    ));
    if (tlOverlap) {
      detection.source = 'HYBRID';
      detection.confidence = Math.min(0.9, Math.max(detection.confidence, (tlOverlap.confidence || 0.7) + 0.1));
      detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
    }

    detections.push(detection);
  }

  return detections;
}

module.exports = detectMultipleDrawerOpen;
