// Shared helpers for behavior detectors.
// POS_RULE detections lean on POS timestamps; 12LABS detections rely on clip-relative offsets.
// HYBRID merges both when windows overlap.
function secondsFromTimestamp(clip = {}, timestamp) {
  if (!timestamp || !clip.timestamp) return 0;
  const clipStartMs = new Date(clip.timestamp).getTime() - Number(clip.clipPreRollMs || 0);
  const tsMs = new Date(timestamp).getTime();
  if (Number.isNaN(clipStartMs) || Number.isNaN(tsMs)) return 0;
  return Math.max(0, (tsMs - clipStartMs) / 1000);
}

function defaultWindowAround(clip, timestamp, {
  preSeconds = 2,
  postSeconds = 8,
} = {}) {
  const offsetSeconds = secondsFromTimestamp(clip, timestamp);
  const duration = Number.isFinite(Number(clip.clipDurationSeconds)) ? Number(clip.clipDurationSeconds) : null;
  const start = Math.max(0, offsetSeconds - preSeconds);
  const rawEnd = offsetSeconds + postSeconds;
  const end = duration ? Math.min(duration, rawEnd) : rawEnd;
  return {
    startSeconds: parseFloat(start.toFixed(2)),
    endSeconds: parseFloat(end.toFixed(2)),
    anchorSeconds: offsetSeconds,
  };
}

function windowsOverlap(a, b) {
  if (!a || !b) return false;
  const startA = Number.isFinite(a.start) ? a.start : Number.isFinite(a.startSeconds) ? a.startSeconds : 0;
  const endA = Number.isFinite(a.end) ? a.end : Number.isFinite(a.endSeconds) ? a.endSeconds : startA;
  const startB = Number.isFinite(b.start) ? b.start : Number.isFinite(b.startSeconds) ? b.startSeconds : 0;
  const endB = Number.isFinite(b.end) ? b.end : Number.isFinite(b.endSeconds) ? b.endSeconds : startB;
  return startA <= endB && startB <= endA;
}

module.exports = {
  secondsFromTimestamp,
  defaultWindowAround,
  windowsOverlap,
};
