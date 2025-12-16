const { db, save, ensureId, clone } = require('./base');
const { v4: uuid } = require('uuid');

function normalizeTenantAndId(tenantIdOrId, cameraId) {
  if (cameraId === undefined) {
    return { tenantId: null, cameraId: tenantIdOrId };
  }
  return { tenantId: tenantIdOrId, cameraId };
}

function normalizeCreateData(tenantId, locationOrData, maybeData) {
  if (typeof locationOrData === 'object' && locationOrData !== null) {
    return { tenantId, data: locationOrData };
  }
  return { tenantId, data: { ...(maybeData || {}), locationId: locationOrData } };
}

module.exports = {
  async listAll() {
    return clone(db.cameras || []);
  },

  async listByTenantId(tenantId, options = {}) {
    const locationId = options?.locationId || null;
    return clone(
      (db.cameras || []).filter(
        (c) => c.tenantId === tenantId && (!locationId || c.locationId === locationId),
      ),
    );
  },

  async listByLocationId(tenantId, locationId) {
    let scopedTenantId = tenantId;
    let scopedLocationId = locationId;
    if (scopedLocationId === undefined) {
      scopedLocationId = tenantId;
      scopedTenantId = null;
    }
    return clone(
      (db.cameras || []).filter(
        (c) => c.locationId === scopedLocationId && (!scopedTenantId || c.tenantId === scopedTenantId),
      ),
    );
  },

  async getByIngestKey(tenantId, ingestKeyMaybe) {
    let scopedTenantId = tenantId;
    let ingestKey = ingestKeyMaybe;
    if (ingestKey === undefined) {
      ingestKey = tenantId;
      scopedTenantId = null;
    }
    if (!ingestKey) return null;
    const camera = (db.cameras || []).find(
      (c) => c.ingestKey === ingestKey && (!scopedTenantId || c.tenantId === scopedTenantId),
    );
    return clone(camera || null);
  },

  async getById(tenantId, cameraId) {
    const { tenantId: scopedTenantId, cameraId: id } = normalizeTenantAndId(tenantId, cameraId);
    const camera = (db.cameras || []).find(
      (c) => c.id === id && (!scopedTenantId || c.tenantId === scopedTenantId),
    );
    return clone(camera || null);
  },

  async create(tenantId, locationOrData, maybeData) {
    const { data } = normalizeCreateData(tenantId, locationOrData, maybeData);
    if (!tenantId) throw new Error('tenantId is required to create a camera');
    const locationId = data.locationId;
    if (!locationId) throw new Error('locationId is required to create a camera');
    const now = new Date().toISOString();
    const camera = {
      id: ensureId(data),
      tenantId,
      locationId,
      name: data.name || data.label || 'Camera',
      label: data.label || null,
      ingestProtocol: data.ingestProtocol || data.protocol || null,
      ingestKey: data.ingestKey || uuid(),
      streamUrl: data.streamUrl || data.rtspUrl || null,
      rtspUrl: data.rtspUrl || null,
      preRollMs: data.preRollMs ?? data.clipPreRollMs ?? null,
      postRollMs: data.postRollMs ?? data.clipPostRollMs ?? null,
      registerId: data.registerId ?? null,
      status: data.status || 'online',
      lastHeartbeatAt: data.lastHeartbeatAt || null,
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
    };
    db.cameras = db.cameras || [];
    db.cameras.push(camera);
    save();
    return clone(camera);
  },

  async update(tenantId, cameraId, updates) {
    let scopedTenantId = tenantId;
    let id = cameraId;
    let data = updates;
    if (updates === undefined && typeof cameraId === 'object') {
      data = cameraId;
      id = tenantId;
      scopedTenantId = null;
    }
    data = data || {};
    const { tenantId: enforceTenantId, cameraId: targetId } = normalizeTenantAndId(
      scopedTenantId,
      id,
    );
    const list = db.cameras || [];
    const idx = list.findIndex(
      (c) => c.id === targetId && (!enforceTenantId || c.tenantId === enforceTenantId),
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const next = {
      ...list[idx],
      ...data,
      lastHeartbeatAt: data?.lastHeartbeatAt
        ? new Date(data.lastHeartbeatAt).toISOString()
        : list[idx].lastHeartbeatAt,
      updatedAt: now,
    };
    list[idx] = next;
    db.cameras = list;
    save();
    return clone(next);
  },

  async delete(tenantId, cameraId) {
    const { tenantId: scopedTenantId, cameraId: id } = normalizeTenantAndId(tenantId, cameraId);
    const before = (db.cameras || []).length;
    db.cameras = (db.cameras || []).filter(
      (c) => c.id !== id || (scopedTenantId ? c.tenantId !== scopedTenantId : false),
    );
    save();
    return before !== (db.cameras || []).length;
  },
};
