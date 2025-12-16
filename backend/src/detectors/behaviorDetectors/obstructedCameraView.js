// Camera view obstructed (environmental signal). 12LABS primary.
function detectObstructedCameraView({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'OBSTRUCTED_CAMERA_VIEW')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 10;
      detections.push({
        behaviorType: 'OBSTRUCTED_CAMERA_VIEW',
        incidentStartSeconds: start,
        incidentEndSeconds: end > start ? end : start + 1,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectObstructedCameraView;
