const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_POS_CONFIDENCE = 0.7;
const DEFAULT_HYBRID_CONFIDENCE = 0.88;

// Under-ringing: fewer scans than items handled. POS_RULE uses item count heuristics; HYBRID bumps with 12Labs.
function detectUnderRinging({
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

  sales.forEach((sale) => {
    const itemCount = Array.isArray(sale.metadata?.items) ? sale.metadata.items.length : Number(sale.metadata?.itemCount);
    const scannedCount = Number(sale.metadata?.scannedCount || sale.metadata?.scanCount || 0);
    const hasUnderCount = Number.isFinite(itemCount) && itemCount > 0 && scannedCount >= 0 && scannedCount < itemCount;
    if (!hasUnderCount) return;
    const bounds = defaultWindowAround(clip, sale.timestamp, { preSeconds: 1, postSeconds: 10 });
    detections.push({
      behaviorType: 'UNDER_RINGING',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: DEFAULT_POS_CONFIDENCE,
      source: 'POS_RULE',
      evidence: {
        saleEventId: sale.id || null,
        itemCount,
        scannedCount,
      },
    });
  });

  // HYBRID: overlap with TwelveLabs missed-scan cues
  const withHybrid = detections.map((det) => {
    const tlOverlap = (twelveLabs || []).find((tl) => (
      tl.behaviorType === 'UNDER_RINGING'
      && windowsOverlap(
        { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      )
    ));
    if (!tlOverlap) return det;
    return {
      ...det,
      source: 'HYBRID',
      confidence: DEFAULT_HYBRID_CONFIDENCE,
      evidence: { ...(det.evidence || {}), twelveLabsBehavior: tlOverlap.behaviorType },
    };
  });

  // 12LABS-only when no POS signal
  if (!detections.length) {
    (twelveLabs || [])
      .filter((tl) => tl.behaviorType === 'UNDER_RINGING')
      .forEach((tl) => withHybrid.push({
        behaviorType: 'UNDER_RINGING',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || 0.6,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      }));
  }

  return withHybrid;
}

module.exports = detectUnderRinging;
