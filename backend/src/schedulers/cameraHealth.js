const { db, save } = require('../data/store');
const { logAudit } = require('../utils/audit');

const OFFLINE_THRESHOLD_MS = Number(process.env.CAMERA_OFFLINE_THRESHOLD_MS || 60_000);
const CHECK_INTERVAL_MS = Number(process.env.CAMERA_HEALTH_INTERVAL_MS || 15_000);

function checkCameraHealth() {
  const now = Date.now();
  let changed = false;
  (db.cameras || []).forEach((cam) => {
    const heartbeats = (db.cameraHeartbeats || []).filter((h) => h.cameraId === cam.id);
    const last = heartbeats.length ? heartbeats[heartbeats.length - 1] : null;
    const delta = last ? now - new Date(last.timestamp).getTime() : Infinity;
    if (delta > OFFLINE_THRESHOLD_MS && cam.status !== 'offline') {
      cam.status = 'offline';
      cam.updatedAt = new Date().toISOString();
      cam.lastRestartAttemptAt = new Date().toISOString();
      cam.restartAttempts = (cam.restartAttempts || 0) + 1;
      logAudit('camera.status.offline', { tenantId: cam.tenantId, meta: { cameraId: cam.id, deltaMs: delta, restartAttempts: cam.restartAttempts } });
      changed = true;
    }
    if (delta <= OFFLINE_THRESHOLD_MS && cam.status === 'offline') {
      cam.status = 'online';
      cam.updatedAt = new Date().toISOString();
      cam.restartAttempts = 0;
      logAudit('camera.status.online', { tenantId: cam.tenantId, meta: { cameraId: cam.id } });
      changed = true;
    }
  });
  if (changed) save();
}

function startCameraHealthMonitor() {
  checkCameraHealth();
  setInterval(checkCameraHealth, CHECK_INTERVAL_MS);
}

module.exports = { startCameraHealthMonitor };
