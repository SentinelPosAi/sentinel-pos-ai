const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async record(tenantId, cameraId, data = {}) {
    const now = new Date().toISOString();
    const heartbeat = {
      id: ensureId(data),
      tenantId,
      cameraId,
      status: data.status || 'online',
      lastSeenAt: data.lastSeenAt || data.createdAt || now,
      meta: data.meta || {},
      createdAt: data.createdAt || now,
    };
    db.cameraHeartbeats = db.cameraHeartbeats || [];
    const existingIdx = db.cameraHeartbeats.findIndex((h) => h.cameraId === cameraId && h.tenantId === tenantId);
    if (existingIdx >= 0) {
      db.cameraHeartbeats[existingIdx] = {
        ...db.cameraHeartbeats[existingIdx],
        ...heartbeat,
        id: db.cameraHeartbeats[existingIdx].id,
      };
    } else {
      db.cameraHeartbeats.push(heartbeat);
    }
    save();
    return clone(heartbeat);
  },
  async getLatestByCameraId(tenantId, cameraId) {
    const list = (db.cameraHeartbeats || []).filter((h) => h.cameraId === cameraId && h.tenantId === tenantId);
    const sorted = list.sort((a, b) => new Date(b.lastSeenAt || b.createdAt) - new Date(a.lastSeenAt || a.createdAt));
    return clone(sorted[0] || null);
  },
};
