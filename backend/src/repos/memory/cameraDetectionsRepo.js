const { db, save, ensureId, clone } = require('./base');

function normalizeCreateArgs(tenantIdOrData, maybeData) {
  if (typeof tenantIdOrData === 'object' && tenantIdOrData !== null) {
    return { tenantId: tenantIdOrData.tenantId, data: tenantIdOrData };
  }
  return { tenantId: tenantIdOrData, data: maybeData || {} };
}

module.exports = {
  async create(tenantIdOrData, dataMaybe = {}) {
    const { tenantId, data } = normalizeCreateArgs(tenantIdOrData, dataMaybe);
    if (!tenantId) throw new Error('tenantId is required to create a camera detection');
    const timestamp = data.timestamp ? new Date(data.timestamp) : new Date();
    const detection = {
      id: ensureId(data),
      tenantId,
      cameraId: data.cameraId,
      suspiciousEventId: data.suspiciousEventId || null,
      posEventId: data.posEventId || null,
      type: data.type || data.label || null,
      label: data.label || null,
      confidence: data.confidence ?? null,
      timestamp: timestamp.toISOString(),
      payload: data.payload || null,
      createdAt: data.createdAt || new Date().toISOString(),
    };
    db.cameraDetections = db.cameraDetections || [];
    db.cameraDetections.push(detection);
    save();
    return clone(detection);
  },

  async listByTenantId(tenantId, options = {}) {
    const cameraId = options?.cameraId;
    const from = options?.from;
    const to = options?.to;
    let items = (db.cameraDetections || []).filter((d) => d.tenantId === tenantId);
    if (cameraId) items = items.filter((d) => d.cameraId === cameraId);
    if (from) items = items.filter((d) => new Date(d.timestamp || d.createdAt) >= new Date(from));
    if (to) items = items.filter((d) => new Date(d.timestamp || d.createdAt) <= new Date(to));
    items = items.sort((a, b) => new Date(b.timestamp || b.createdAt) - new Date(a.timestamp || a.createdAt));
    return clone(items);
  },
};
