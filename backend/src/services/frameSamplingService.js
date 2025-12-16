const fs = require('fs-extra');
const path = require('path');
const { execFile } = require('child_process');
const { getFfmpegBinary } = require('../utils/ffmpegResolver');

function log(msg, meta = {}) {
  // eslint-disable-next-line no-console
  console.log(`[VISION_FRAMES] ${msg}`, meta);
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const ffmpegBin = getFfmpegBinary();
    const proc = execFile(ffmpegBin, args, { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr?.toString() || err.message));
      return resolve({ stdout, stderr });
    });
    proc.on('error', (err) => reject(err));
  });
}

/**
 * Sample frames around an event timestamp.
 */
async function sampleFramesAroundEvent({
  clipUrl,
  eventTimestamp,
  clipStartTimestamp = null,
  maxFrames = 2,
  windowSeconds = 3,
}) {
  if (!clipUrl) return [];
  const tmpDir = path.join(__dirname, '..', '..', 'data', 'tmp', 'vision');
  await fs.ensureDir(tmpDir);
  const eventTs = new Date(eventTimestamp || Date.now()).getTime();
  const clipStart = clipStartTimestamp ? new Date(clipStartTimestamp).getTime() : null;
  const anchorOffsetMs = clipStart ? Math.max(0, eventTs - clipStart) : 0;
  const offsets = [];
  const spread = Math.max(1, windowSeconds);
  for (let i = 0; i < maxFrames; i += 1) {
    const delta = (i - Math.floor(maxFrames / 2)) * (spread * 500);
    offsets.push(Math.max(0, anchorOffsetMs + delta));
  }

  const sampled = [];
  let idx = 0;
  for (const ms of offsets) {
    const outPath = path.join(tmpDir, `frame-${Date.now()}-${idx}.jpg`);
    const tsSeconds = (ms / 1000).toFixed(2);
    const args = ['-ss', tsSeconds, '-i', clipUrl, '-frames:v', '1', '-q:v', '5', outPath];
    try {
      await runFfmpeg(args);
      sampled.push({ localPath: outPath, offsetSeconds: parseFloat(tsSeconds) });
    } catch (err) {
      log('frame_sample_failed', { error: err.message, clipUrl });
    }
    idx += 1;
  }
  return sampled;
}

module.exports = { sampleFramesAroundEvent };
