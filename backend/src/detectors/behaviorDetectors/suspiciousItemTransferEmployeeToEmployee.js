// Suspicious item transfer between employees. 12LABS primary; optional POS correlation for timing only.
function detectSuspiciousItemTransferEmployeeToEmployee({
  clip, // eslint-disable-line no-unused-vars
  posEvents = [], // eslint-disable-line no-unused-vars
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.7,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  return detections;
}

module.exports = detectSuspiciousItemTransferEmployeeToEmployee;
