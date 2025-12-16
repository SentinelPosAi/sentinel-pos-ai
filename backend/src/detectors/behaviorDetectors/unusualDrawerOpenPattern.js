const { defaultWindowAround } = require('../utils');

// Unusual drawer open pattern (POS_RULE primary). Uses clustered opens.
function detectUnusualDrawerOpenPattern({
  clip,
  posEvents = [],
  twelveLabs = [], // eslint-disable-line no-unused-vars
  config = {},
}) {
  const windowSeconds = Number.isFinite(Number(config.drawerPatternWindowSeconds))
    ? Number(config.drawerPatternWindowSeconds)
    : 120;
  const minCount = Number.isFinite(Number(config.drawerPatternMinCount))
    ? Number(config.drawerPatternMinCount)
    : 3;

  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));

  const drawers = normalized
    .filter((p) => p.eventType.includes('drawer'))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  if (drawers.length < minCount) return [];

  const detections = [];
  let startIdx = 0;
  for (let i = 0; i < drawers.length; i += 1) {
    const startTs = new Date(drawers[i].timestamp).getTime();
    while (startIdx < drawers.length && new Date(drawers[startIdx].timestamp).getTime() < startTs - windowSeconds * 1000) {
      startIdx += 1;
    }
    const slice = drawers.slice(startIdx, i + 1);
    if (slice.length >= minCount) {
      const first = slice[0];
      const last = slice[slice.length - 1];
      const startBounds = defaultWindowAround(clip, first.timestamp, { preSeconds: 2, postSeconds: 0 });
      const endBounds = defaultWindowAround(clip, last.timestamp, { preSeconds: 0, postSeconds: 8 });
      detections.push({
        behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN',
        incidentStartSeconds: startBounds.startSeconds,
        incidentEndSeconds: endBounds.endSeconds,
        confidence: 0.75,
        source: 'POS_RULE',
        evidence: {
          drawerEventIds: slice.map((d) => d.id).filter(Boolean),
          count: slice.length,
          windowSeconds,
          matchedCues: ['drawer_pattern'],
        },
      });
      startIdx = i + 1;
    }
  }

  return detections;
}

module.exports = detectUnusualDrawerOpenPattern;
