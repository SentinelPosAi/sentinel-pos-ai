const { getPrisma } = require('../repos/pg/prisma');

const DEFAULT_CLIP_SECONDS = Math.max(6, Math.min(20, Number(process.env.CLIP_SECONDS || 10)));

function normalizeNumber(value, fallback = null) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeCamera(camera) {
  if (!camera) return null;
  const clipDurationSeconds = normalizeNumber(
    camera.clipDurationSeconds ?? camera.clipSeconds ?? camera.clipDuration ?? null,
    DEFAULT_CLIP_SECONDS,
  );
  const preRollMs = normalizeNumber(camera.preRollMs ?? camera.clipPreRollMs, null);
  const postRollMs = normalizeNumber(camera.postRollMs ?? camera.clipPostRollMs, null);

  return {
    id: camera.id,
    tenantId: camera.tenantId || null,
    locationId: camera.locationId || null,
    registerId: camera.registerId || null,
    name: camera.name || camera.label || null,
    mode: camera.mode || camera.recordingMode || camera.ingestProtocol || 'FULL',
    ingestProtocol: camera.ingestProtocol || null,
    clipDurationSeconds: clipDurationSeconds || DEFAULT_CLIP_SECONDS,
    preRollMs,
    postRollMs,
    streamUrl: camera.streamUrl || camera.rtspUrl || null,
    rtspUrl: camera.rtspUrl || camera.streamUrl || null,
    localPath: camera.localPath || null,
    config: {
      ingestProtocol: camera.ingestProtocol || null,
      recordingMode: camera.recordingMode || camera.mode || null,
    },
  };
}

async function resolveCamera(cameraId, repos = null, { strict = false } = {}) {
  if (!cameraId) return null;
  let camera = null;
  if (repos?.cameras?.getById) {
    try {
      camera = await repos.cameras.getById(cameraId);
    } catch (err) {
      /* fall through to prisma */
    }
  }
  if (!camera) {
    try {
      camera = await getPrisma().camera.findUnique({ where: { id: cameraId } });
    } catch (err) {
      /* ignore prisma errors and return null below */
    }
  }
  const normalized = normalizeCamera(camera);
  if (!normalized && strict) {
    const error = new Error('Camera not configured');
    error.code = 'CAMERA_NOT_FOUND';
    error.status = 400;
    throw error;
  }
  return normalized;
}

module.exports = {
  resolveCamera,
  normalizeCamera,
};
