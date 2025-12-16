const { defaultWindowAround } = require('../utils');

// After-hours activity: POS event outside operating hours. POS_RULE primary.
function detectAfterHoursActivity({
  clip,
  posEvents = [],
  twelveLabs = [],
  config = {},
}) {
  const hours = config.operatingHours || { startHour: 7, endHour: 22 };
  const detections = [];

  const checkTs = (ts) => {
    const date = new Date(ts);
    const hour = date.getHours();
    if (hour < hours.startHour || hour >= hours.endHour) return true;
    return false;
  };

  const candidates = (posEvents && posEvents.length ? posEvents : [{ timestamp: clip?.timestamp }]).filter((e) => e?.timestamp);
  candidates.forEach((evt) => {
    if (!checkTs(evt.timestamp)) return;
    const bounds = defaultWindowAround(clip, evt.timestamp, { preSeconds: 3, postSeconds: 10 });
    detections.push({
      behaviorType: 'AFTER_HOURS_ACTIVITY',
      incidentStartSeconds: bounds.startSeconds,
      incidentEndSeconds: bounds.endSeconds,
      confidence: 0.85,
      source: 'POS_RULE',
      evidence: { timestamp: evt.timestamp, matchedCues: ['after_hours'] },
    });
  });

  return detections;
}

module.exports = detectAfterHoursActivity;
