const { spawn } = require('child_process');
const path = require('path');
const jpeg = require('jpeg-js');
const { db } = require('../data/store');
const { ingestCameraDetection, recordCameraHeartbeat } = require('./visionPipeline');
const { logAudit } = require('../utils/audit');
const { logger } = require('../utils/logger');
const { isFfmpegAvailable } = require('../utils/ffmpeg');
const { getFfmpegBinary } = require('../utils/ffmpegResolver');

const FFMPEG_BIN = getFfmpegBinary();
const INGEST_FPS = Number(process.env.VISION_INGEST_FPS || 2);
const PRE_ROLL_SECONDS = Number(process.env.VISION_PRE_ROLL_SECONDS || 3);
const POST_ROLL_SECONDS = Number(process.env.VISION_POST_ROLL_SECONDS || 7);
const MOTION_SENSITIVITY = Number(process.env.VISION_MOTION_SENSITIVITY || 15); // average per-channel delta
const MIN_EVENT_GAP_MS = Number(process.env.VISION_MIN_EVENT_GAP_MS || 4000);
const MAX_BUFFER_SECONDS = Number(process.env.VISION_MAX_BUFFER_SECONDS || 15);

function jpegDiff(a, b) {
  if (!a || !b) return 0;
  let delta = 0;
  const len = Math.min(a.data.length, b.data.length);
  for (let i = 0; i < len; i += 4) {
    delta += Math.abs(a.data[i] - b.data[i]);
    delta += Math.abs(a.data[i + 1] - b.data[i + 1]);
    delta += Math.abs(a.data[i + 2] - b.data[i + 2]);
  }
  const pixels = len / 4 || 1;
  return delta / pixels / 3;
}

class CameraRunner {
  constructor(camera) {
    this.camera = camera;
    this.proc = null;
    this.buffer = [];
    this.lastFrame = null;
    this.cooldownUntil = 0;
    this.postCollectCount = 0;
    this.collecting = false;
    this.collectFrames = [];
    this.restartDelay = 2000;
    this.active = false;
    this.eoi = Buffer.from([0xff, 0xd9]);
    this.soi = Buffer.from([0xff, 0xd8]);
    this.byteBuffer = Buffer.alloc(0);
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.spawn();
  }

  stop() {
    this.active = false;
    if (this.proc) {
      this.proc.kill('SIGKILL');
      this.proc = null;
    }
  }

  spawn() {
    if (!this.active) return;
    const args = [
      '-rtsp_transport', 'tcp',
      '-i', this.camera.streamUrl,
      '-an',
      '-vf', `fps=${INGEST_FPS},scale=426:-1`,
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      'pipe:1',
    ];
    this.proc = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    this.proc.on('error', (err) => {
      logger.warn('Camera ingest ffmpeg spawn failed', { cameraId: this.camera.id, error: err?.message || err });
      this.proc = null;
      if (this.active) {
        setTimeout(() => this.spawn(), this.restartDelay);
        this.restartDelay = Math.min(this.restartDelay * 2, 20000);
      }
    });
    this.proc.on('exit', () => {
      this.proc = null;
      this.camera.consecutiveFailures = (this.camera.consecutiveFailures || 0) + 1;
      if (this.camera.consecutiveFailures > 2) {
        this.camera.status = 'offline';
        logAudit('camera.status.offline', { tenantId: this.camera.tenantId, meta: { cameraId: this.camera.id } });
      }
      if (this.active) {
        setTimeout(() => this.spawn(), this.restartDelay);
        this.restartDelay = Math.min(this.restartDelay * 2, 20000);
      }
    });
    this.proc.stdout.on('data', (chunk) => this.handleChunk(chunk));
    this.restartDelay = 2000;
  }

  handleChunk(chunk) {
    this.byteBuffer = Buffer.concat([this.byteBuffer, chunk]);
    while (true) {
      const soiIndex = this.byteBuffer.indexOf(this.soi);
      if (soiIndex === -1) {
        this.byteBuffer = Buffer.alloc(0);
        return;
      }
      const eoiIndex = this.byteBuffer.indexOf(this.eoi, soiIndex + 2);
      if (eoiIndex === -1) {
        // wait for more data
        this.byteBuffer = this.byteBuffer.slice(soiIndex);
        return;
      }
      const frameBuf = this.byteBuffer.slice(soiIndex, eoiIndex + 2);
      this.byteBuffer = this.byteBuffer.slice(eoiIndex + 2);
      this.onFrame(frameBuf);
    }
  }

  onFrame(frameBuf) {
    const ts = Date.now();
    this.camera.lastHeartbeatAt = new Date(ts).toISOString();
    this.camera.status = 'online';
    this.camera.consecutiveFailures = 0;
    recordCameraHeartbeat(this.camera.id, 'online');
    const decoded = jpeg.decode(frameBuf, { useTArray: true });
    const diff = jpegDiff(this.lastFrame, decoded);
    this.lastFrame = decoded;
    // store ring buffer
    this.buffer.push({ ts, data: frameBuf });
    const maxFrames = Math.max(INGEST_FPS * Math.max(PRE_ROLL_SECONDS, MAX_BUFFER_SECONDS), 1);
    if (this.buffer.length > maxFrames) this.buffer.shift();

    if (this.collecting) {
      this.collectFrames.push(frameBuf);
      this.postCollectCount -= 1;
      if (this.postCollectCount <= 0) {
        this.finishDetection(ts);
      }
      return;
    }

    if (diff >= MOTION_SENSITIVITY && ts >= this.cooldownUntil) {
      this.startDetection(ts);
    }
  }

  startDetection(ts) {
    this.cooldownUntil = ts + MIN_EVENT_GAP_MS;
    const preFrames = [...this.buffer];
    const preRollFrames = Math.min(preFrames.length, INGEST_FPS * PRE_ROLL_SECONDS);
    const selectedPre = preFrames.slice(-preRollFrames).map((f) => f.data);
    this.collectFrames = [...selectedPre];
    this.collecting = true;
    this.postCollectCount = Math.max(1, INGEST_FPS * POST_ROLL_SECONDS);
    const latest = this.buffer.length ? this.buffer[this.buffer.length - 1].data : null;
    if (latest) this.collectFrames.push(latest);
    this.detectionTs = ts;
  }

  async finishDetection(ts) {
    this.collecting = false;
    const frames = this.collectFrames.slice();
    this.collectFrames = [];
    this.postCollectCount = 0;
    try {
      await ingestCameraDetection({
        cameraId: this.camera.id,
        tenantId: this.camera.tenantId,
        locationId: this.camera.locationId,
        registerId: this.camera.registerId,
        type: 'motion',
        confidenceScore: 0.5,
        timestamp: new Date(ts).toISOString(),
        metadata: { detector: 'frame-diff', preRollSeconds: PRE_ROLL_SECONDS, postRollSeconds: POST_ROLL_SECONDS },
        frames,
        frameRate: INGEST_FPS,
      });
      logAudit('camera.motion.detected', { tenantId: this.camera.tenantId, meta: { cameraId: this.camera.id } });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[ingest] detection failed', err?.message || err);
    }
  }
}

let runners = {};

function refreshCameras() {
  const desired = (db.cameras || []).filter((c) => c.streamUrl && c.status !== 'offline');
  const desiredIds = new Set(desired.map((c) => c.id));
  // stop removed cameras
  Object.keys(runners).forEach((id) => {
    if (!desiredIds.has(id)) {
      runners[id].stop();
      delete runners[id];
    }
  });
  desired.forEach((cam) => {
    if (!runners[cam.id]) {
      const runner = new CameraRunner(cam);
      runners[cam.id] = runner;
      runner.start();
    } else {
      runners[cam.id].camera = cam;
    }
  });
}

function startCameraIngest() {
  isFfmpegAvailable().then((available) => {
    if (!available) {
      logger.warn('ffmpeg not found; camera ingest and live feed features disabled');
      return;
    }
    refreshCameras();
    setInterval(refreshCameras, 15000);
  }).catch(() => {
    logger.warn('ffmpeg availability check failed; disabling camera ingest');
  });
}

module.exports = { startCameraIngest };
