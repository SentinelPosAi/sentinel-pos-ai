// Unauthorized device filming/recording near POS. 12LABS primary.
function detectUnauthorizedDeviceUse({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'UNAUTHORIZED_DEVICE_USE')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 6;
      detections.push({
        behaviorType: 'UNAUTHORIZED_DEVICE_USE',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.7,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectUnauthorizedDeviceUse;
