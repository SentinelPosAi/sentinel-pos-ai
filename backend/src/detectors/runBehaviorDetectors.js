const detectors = require('./behaviorDetectors');
const { windowsOverlap } = require('./utils');

/**
 * Behavior detector coordinator for Batch 1 cash behaviors.
 * - POS_RULE: deterministic rules using POS events/time windows.
 * - 12LABS: vision-only confirmation from TwelveLabs.
 * - HYBRID: POS rule trigger with overlapping 12LABS confirmation.
 */

function normalizeDetection(det = {}) {
  const start = Number.isFinite(det.incidentStartSeconds) ? Number(det.incidentStartSeconds) : 0;
  const end = Number.isFinite(det.incidentEndSeconds)
    ? Number(det.incidentEndSeconds)
    : Number.isFinite(det.endOffsetSeconds) ? Number(det.endOffsetSeconds) : start + 6;
  return {
    ...det,
    incidentStartSeconds: Math.max(0, start),
    incidentEndSeconds: end >= start ? end : start + 6,
  };
}

function preferredSource(a, b) {
  const priority = ['HYBRID', '12LABS', 'POS+VISION', 'POS_RULE', 'POS'];
  const first = priority.indexOf(String(a || '').toUpperCase());
  const second = priority.indexOf(String(b || '').toUpperCase());
  if (first === -1 && second === -1) return a || b || null;
  if (first === -1) return b;
  if (second === -1) return a;
  return first <= second ? a : b;
}

function mergeEvidence(a, b) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  if (Array.isArray(a)) {
    return [...a, b];
  }
  if (Array.isArray(b)) {
    return [a, ...b];
  }
  return [a, b];
}

function mergeDetections(detections = []) {
  const normalized = detections.map((d) => normalizeDetection(d))
    .filter((d) => d.behaviorType);
  normalized.sort((a, b) => a.incidentStartSeconds - b.incidentStartSeconds);
  const merged = [];
  normalized.forEach((det) => {
    const last = merged[merged.length - 1];
    if (
      last
      && last.behaviorType === det.behaviorType
      && windowsOverlap(
        { start: last.incidentStartSeconds, end: last.incidentEndSeconds },
        { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
      )
    ) {
      merged[merged.length - 1] = {
        ...last,
        incidentStartSeconds: Math.min(last.incidentStartSeconds, det.incidentStartSeconds),
        incidentEndSeconds: Math.max(last.incidentEndSeconds, det.incidentEndSeconds),
        confidence: Math.max(last.confidence || 0, det.confidence || 0),
        source: preferredSource(last.source, det.source) || det.source || last.source,
        evidence: mergeEvidence(last.evidence, det.evidence),
      };
    } else {
      merged.push(det);
    }
  });
  return merged;
}

function runBehaviorDetectors({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
} = {}) {
  const detections = [];
  const primary = detectors.filter((fn) => fn.name !== 'detectSuspiciousActivityFallback');
  const fallback = detectors.find((fn) => fn.name === 'detectSuspiciousActivityFallback');

  primary.forEach((fn) => {
    try {
      const found = fn({ clip, posEvents, twelveLabs, config }) || [];
      detections.push(...found);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[behavior-detector-error]', err.message || err);
    }
  });

  if (typeof fallback === 'function') {
    try {
      const fb = fallback({
        clip,
        posEvents,
        twelveLabs,
        config,
        existingDetections: detections,
      }) || [];
      detections.push(...fb);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[behavior-detector-error]', err.message || err);
    }
  }

  // Filter low-priority generic register activity when higher-priority behaviors overlap
  let filtered = detections.filter((det, idx, arr) => {
    if (det.behaviorType !== 'SUSPICIOUS_REGISTER_ACTIVITY') return true;
    return !arr.some((other, j) => (
      j !== idx
      && other.behaviorType !== det.behaviorType
      && windowsOverlap(
        { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
        { start: other.incidentStartSeconds, end: other.incidentEndSeconds },
      )
    ));
  });

  if (!filtered.length && typeof fallback === 'function') {
    try {
      const fb = fallback({
        clip,
        posEvents,
        twelveLabs,
        config,
        existingDetections: filtered,
      }) || [];
      filtered = filtered.concat(fb);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[behavior-detector-error]', err.message || err);
    }
  }

  return mergeDetections(filtered);
}

module.exports = {
  runBehaviorDetectors,
  mergeDetections,
};
