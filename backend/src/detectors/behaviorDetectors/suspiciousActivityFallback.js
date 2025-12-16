// Generic fallback suspicious activity. Must only emit when no other detections exist.
function detectSuspiciousActivityFallback({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
  existingDetections = [],
}) {
  if ((existingDetections || []).length) return [];
  const detections = [];
  const segments = Array.isArray(twelveLabs) ? twelveLabs : [];
  segments.forEach((tl) => {
    // Only consider when no explicit behaviorType matched.
    if (tl.behaviorType) return;
  });
  // As a minimal fallback, produce a single low-confidence detection if nothing matched at all.
  detections.push({
    behaviorType: 'SUSPICIOUS_ACTIVITY',
    incidentStartSeconds: 0,
    incidentEndSeconds: 6,
    confidence: 0.5,
    source: '12LABS',
    evidence: { matchedCues: ['fallback'] },
  });
  return detections;
}

module.exports = detectSuspiciousActivityFallback;
