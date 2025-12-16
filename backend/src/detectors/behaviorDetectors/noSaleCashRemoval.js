const { defaultWindowAround, windowsOverlap } = require('../utils');

const DEFAULT_NO_SALE_WINDOW_SECONDS = 20;
const DEFAULT_SALE_BUFFER_SECONDS = 30;

function detectNoSaleCashRemoval({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const noSaleWindow = Number.isFinite(Number(config.noSaleCashWindowSeconds))
    ? Number(config.noSaleCashWindowSeconds)
    : DEFAULT_NO_SALE_WINDOW_SECONDS;
  const saleBufferSeconds = Number.isFinite(Number(config.noSaleSaleBufferSeconds))
    ? Number(config.noSaleSaleBufferSeconds)
    : DEFAULT_SALE_BUFFER_SECONDS;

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
  const saleEvents = normalized.filter((p) => p.eventType === 'sale');
  const noSaleEvents = normalized.filter((p) => p.eventType.includes('no_sale') || p.eventType.includes('nosale') || p.eventType.includes('drawer'));

  const detections = [];
  const matchedTlIds = new Set();

  cashEvents.forEach((evt) => {
    const ts = evt.timestamp || clip?.timestamp;
    const hasSaleNearby = saleEvents.some((sale) => (
      Math.abs(new Date(sale.timestamp) - new Date(evt.timestamp)) <= saleBufferSeconds * 1000
    ));
    const nearNoSale = noSaleEvents.some((ns) => (
      Math.abs(new Date(ns.timestamp) - new Date(evt.timestamp)) <= noSaleWindow * 1000
    ));
    if (hasSaleNearby && !nearNoSale) return;

    const bounds = defaultWindowAround(clip, ts, { preSeconds: 2, postSeconds: 8 });
    const detection = {
      behaviorType: 'NO_SALE_CASH_REMOVAL',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: nearNoSale ? 0.7 : 0.6,
      source: 'POS_RULE',
      evidence: {
        posEventId: evt.id || null,
        timestamp: ts || null,
        hasSaleNearby,
        nearNoSaleEvent: nearNoSale,
      },
    };

    const tlOverlap = (twelveLabs || []).find((tl) => tl.behaviorType === 'NO_SALE_CASH_REMOVAL' && windowsOverlap(
      { start: detection.incidentStartSeconds, end: detection.incidentEndSeconds },
      { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
    ));
    if (tlOverlap) {
      detection.source = 'HYBRID';
      detection.confidence = Math.max(0.85, tlOverlap.confidence || detection.confidence);
      detection.evidence.twelveLabsBehavior = tlOverlap.behaviorType;
      matchedTlIds.add(tlOverlap.evidence?.id || tlOverlap.id || JSON.stringify(tl));
    }

    detections.push(detection);
  });

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'NO_SALE_CASH_REMOVAL')
    .forEach((tl) => {
      const tlKey = tl.evidence?.id || tl.id || JSON.stringify(tl);
      if (matchedTlIds.has(tlKey)) return;
      const overlapsExisting = detections.some((det) => windowsOverlap(
        { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
        { start: tl.incidentStartSeconds, end: tl.incidentEndSeconds },
      ));
      if (overlapsExisting) return;
      detections.push({
        behaviorType: 'NO_SALE_CASH_REMOVAL',
        incidentStartSeconds: tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0,
        incidentEndSeconds: tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? (tl.incidentStartSeconds ?? 0) + 6,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || { twelveLabsBehavior: tl.behaviorType },
      });
    });

  return detections;
}

module.exports = detectNoSaleCashRemoval;
