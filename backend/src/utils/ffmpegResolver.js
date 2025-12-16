const { execFile } = require('child_process');
const { logger } = require('./logger');

const baseLog = logger.child({ scope: 'ffmpeg-resolver' });

let cachedResult = null;
let inflight = null;
let loggedReady = false;

function getFfmpegBinary() {
  return process.env.FFMPEG_PATH || process.env.FFMPEG_BIN || 'ffmpeg';
}

function getFfprobeBinary() {
  return process.env.FFPROBE_PATH || process.env.FFPROBE_BIN || 'ffprobe';
}

function trimSnippet(val) {
  if (!val) return undefined;
  const str = String(val);
  return str.split(/\r?\n/).filter(Boolean).join(' ').slice(0, 200) || undefined;
}

function parseVersionLine(output) {
  if (!output) return null;
  const line = String(output).split(/\r?\n/).find(Boolean);
  return line || null;
}

function locateBinary(binary) {
  if (!binary) return Promise.resolve(null);
  // If a direct path was provided, surface it without shell lookups
  if (binary.includes('/') || binary.includes('\\')) {
    return Promise.resolve(binary);
  }
  const locator = process.platform === 'win32' ? 'where' : 'which';
  return new Promise((resolve) => {
    try {
      execFile(locator, [binary], { windowsHide: true }, (err, stdout) => {
        if (err) return resolve(null);
        const found = String(stdout || '')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        return resolve(found || null);
      });
    } catch (_err) {
      resolve(null);
    }
  });
}

async function probeBinary(binary) {
  return new Promise((resolve) => {
    try {
      const child = execFile(binary, ['-version'], { windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: err, stderr });
          return;
        }
        resolve({ ok: true, stdout, stderr });
      });
      child.on('error', (err) => resolve({ ok: false, error: err }));
    } catch (err) {
      resolve({ ok: false, error: err });
    }
  });
}

async function checkFfmpegAvailable() {
  if (cachedResult) return cachedResult;
  if (inflight) return inflight;

  inflight = (async () => {
    const ffmpegPathUsed = getFfmpegBinary();
    const ffprobePathUsed = getFfprobeBinary();

    const [ffmpegResolvedPath, ffprobeResolvedPath] = await Promise.all([
      locateBinary(ffmpegPathUsed),
      locateBinary(ffprobePathUsed),
    ]);

    const ffmpeg = await probeBinary(ffmpegPathUsed);
    const ffprobe = await probeBinary(ffprobePathUsed);

    const result = {
      ffmpegAvailable: Boolean(ffmpeg.ok),
      ffprobeAvailable: Boolean(ffprobe.ok),
      ffmpegPathUsed,
      ffprobePathUsed,
      ffmpegResolvedPath,
      ffprobeResolvedPath,
      ffmpegVersionLine: ffmpeg.ok ? parseVersionLine(ffmpeg.stdout) : null,
      ffprobeVersionLine: ffprobe.ok ? parseVersionLine(ffprobe.stdout) : null,
    };

    process.env.FFMPEG_READY = result.ffmpegAvailable && result.ffprobeAvailable ? 'true' : 'false';

    if (!loggedReady) {
      const readyMeta = {
        ffmpeg: result.ffmpegAvailable,
        ffprobe: result.ffprobeAvailable,
        ffmpegPathUsed,
        ffprobePathUsed,
        ffmpegResolvedPath,
        ffprobeResolvedPath,
        ffmpegReadyFlag: process.env.FFMPEG_READY,
      };
      if (!result.ffmpegAvailable || !result.ffprobeAvailable) {
        const errMeta = {
          reason: !result.ffmpegAvailable ? 'FFMPEG_UNAVAILABLE' : 'FFPROBE_UNAVAILABLE',
          stderrSnippet: trimSnippet(
            !result.ffmpegAvailable
              ? (ffmpeg.stderr || ffmpeg.error?.message)
              : (ffprobe.stderr || ffprobe.error?.message),
          ),
          ffmpegPathUsed,
          ffprobePathUsed,
          ffmpegResolvedPath,
          ffprobeResolvedPath,
        };
        baseLog.warn('FFMPEG_NOT_READY', errMeta);
        // eslint-disable-next-line no-console
        console.warn('[FFMPEG_NOT_READY]', errMeta);
      }
      baseLog.info('FFMPEG_READY', readyMeta);
      // eslint-disable-next-line no-console
      console.log('[FFMPEG_READY]', readyMeta);
      loggedReady = true;
    }

    cachedResult = result;
    inflight = null;
    return result;
  })();

  return inflight;
}

module.exports = {
  getFfmpegBinary,
  getFfprobeBinary,
  checkFfmpegAvailable,
};
