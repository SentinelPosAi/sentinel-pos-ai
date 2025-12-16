const { defaultWindowAround, windowsOverlap } = require('../utils');

const POS_BONUS = 0.1;

// Unattended register: no cashier present while register active/open. 12LABS primary; HYBRID bump with POS hint.
function detectUnattendedRegister({
  clip,
  posEvents = [],
  twelveLabs = [],
}) {
  const detections = [];

  (twelveLabs || [])
    .filter((tl) => tl.behaviorType === 'UNATTENDED_REGISTER')
    .forEach((tl) => {
      const start = tl.incidentStartSeconds ?? tl.startOffsetSeconds ?? 0;
      const end = tl.incidentEndSeconds ?? tl.endOffsetSeconds ?? start + 8;
      detections.push({
        behaviorType: 'UNATTENDED_REGISTER',
        incidentStartSeconds: start,
        incidentEndSeconds: end,
        confidence: tl.confidence || 0.65,
        source: tl.source || '12LABS',
        evidence: tl.evidence || {},
      });
    });

  // POS hint: drawer open with no sale and no cashier id (if metadata)
  const posHints = (posEvents || []).filter((p) => {
    const type = String(p.eventType || '').toLowerCase();
    const noCashier = !p.cashierId && !p.employeeId;
    return type.includes('drawer') && noCashier;
  });

  const hybrid = detections.map((det) => {
    const hint = posHints.find((p) => windowsOverlap(
      { start: det.incidentStartSeconds, end: det.incidentEndSeconds },
      defaultWindowAround(clip, p.timestamp || clip?.timestamp || null, { preSeconds: 1, postSeconds: 6 }),
    ));
    if (hint) {
      return {
        ...det,
        source: 'HYBRID',
        confidence: Math.min(0.9, (det.confidence || 0.65) + POS_BONUS),
        evidence: { ...(det.evidence || {}), posEventId: hint.id || null },
      };
    }
    return det;
  });

  return hybrid;
}

module.exports = detectUnattendedRegister;
