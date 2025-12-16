const { defaultWindowAround } = require('../utils');

const BASE_CONFIDENCE = 0.72;
const HYBRID_BONUS = 0.1;

// Sweethearting: freebies/non-scans for a familiar customer. 12LABS primary; POS can corroborate low totals.
function detectSweethearting({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const normalized = (posEvents || []).map((p) => ({
    ...p,
    eventType: String(p.eventType || '').toLowerCase(),
  }));
  const sales = normalized.filter((p) => p.eventType === 'sale');

  const detections = [];

  // 12LABS detections
  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SWEETHEARTING')
    .forEach((tl) => {
      detections.push({
        behaviorType: 'SWEETHEARTING',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || BASE_CONFIDENCE,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  // POS corroboration: unusually low total vs item count (if data present)
  sales.forEach((sale) => {
    const itemCount = Array.isArray(sale.metadata?.items) ? sale.metadata.items.length : Number(sale.metadata?.itemCount);
    const total = Number(sale.amount);
    if (!Number.isFinite(itemCount) || !Number.isFinite(total) || itemCount <= 0) return;
    if (total <= 0 && itemCount >= 1) {
      const bounds = defaultWindowAround(clip, sale.timestamp, { preSeconds: 1, postSeconds: 10 });
      detections.push({
        behaviorType: 'SWEETHEARTING',
        incidentStartSeconds: bounds.startSeconds,
        incidentEndSeconds: bounds.endSeconds,
        confidence: BASE_CONFIDENCE - 0.05,
        source: 'POS_RULE',
        evidence: {
          saleEventId: sale.id || null,
          itemCount,
          total,
        },
      });
    }
  });

  // HYBRID boost when both present
  const hybrid = detections.map((det) => {
    const posMatch = sales.find((s) => det.evidence?.saleEventId && s.id === det.evidence.saleEventId);
    if (det.source === '12LABS' && posMatch) {
      return {
        ...det,
        source: 'HYBRID',
        confidence: Math.min(0.95, (det.confidence || BASE_CONFIDENCE) + HYBRID_BONUS),
        evidence: { ...(det.evidence || {}), saleEventId: posMatch.id },
      };
    }
    return det;
  });

  return hybrid;
}

module.exports = detectSweethearting;
