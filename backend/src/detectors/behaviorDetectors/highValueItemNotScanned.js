const { defaultWindowAround } = require('../utils');

const POS_CONFIDENCE = 0.75;
const HYBRID_CONFIDENCE = 0.85;

// High-value item handled without scan. HYBRID preferred when 12Labs cues and POS high-value flags disagree.
function detectHighValueItemNotScanned({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const detections = [];
  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));

  // POS: look for high-value flag without matching scan
  normalized.forEach((evt) => {
    const isHighValue = evt.metadata?.highValue === true || evt.metadata?.skuValue >= 100 || evt.metadata?.department === 'electronics';
    const isScan = evt.eventType.includes('scan');
    if (!isHighValue || isScan) return;
    const bounds = defaultWindowAround(clip, evt.timestamp, { preSeconds: 1, postSeconds: 10 });
    detections.push({
      behaviorType: 'HIGH_VALUE_ITEM_NOT_SCANNED',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: POS_CONFIDENCE,
      source: 'POS_RULE',
      evidence: {
        posEventId: evt.id || null,
        skuValue: evt.metadata?.skuValue || null,
        department: evt.metadata?.department || null,
      },
    });
  });

  // 12LABS detections
  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'HIGH_VALUE_ITEM_NOT_SCANNED')
    .forEach((tl) => detections.push({
      behaviorType: 'HIGH_VALUE_ITEM_NOT_SCANNED',
      incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
      incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
      confidence: tl.confidence || 0.6,
      source: tl.source || '12LABS',
      evidence: tl.evidence || {},
    }));

  // HYBRID bump when both present
  const hybrid = detections.map((det) => {
    if (det.source === 'POS_RULE') {
      const tl = (twelveLabs || []).find((t) => t.behaviorType === 'HIGH_VALUE_ITEM_NOT_SCANNED');
      if (tl) {
        return {
          ...det,
          source: 'HYBRID',
          confidence: HYBRID_CONFIDENCE,
          evidence: { ...(det.evidence || {}), twelveLabsBehavior: tl.behaviorType },
        };
      }
    }
    return det;
  });

  return hybrid;
}

module.exports = detectHighValueItemNotScanned;
