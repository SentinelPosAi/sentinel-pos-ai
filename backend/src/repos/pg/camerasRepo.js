const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

function model() {
  return getPrisma().camera;
}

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
    return model().findMany();
  },

  async listByTenantId(tenantId, options = {}) {
    const where = {
      tenantId,
      ...(options?.locationId ? { locationId: options.locationId } : {}),
    };
    return model().findMany({ where });
  },

  async listByLocationId(tenantId, locationId) {
    if (locationId === undefined) {
      return model().findMany({ where: { locationId: tenantId } });
    }
    return model().findMany({ where: { tenantId, locationId } });
  },

  async getByIngestKey(tenantId, ingestKeyMaybe) {
    let scopedTenantId = tenantId;
    let ingestKey = ingestKeyMaybe;
    if (ingestKey === undefined) {
      ingestKey = tenantId;
      scopedTenantId = null;
    }
    if (!ingestKey) return null;
    return model().findFirst({
      where: {
        ingestKey,
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      },
    });
  },

  async getById(tenantId, cameraId) {
    const { tenantId: scopedTenantId, cameraId: id } = normalizeTenantAndId(tenantId, cameraId);
    return model().findFirst({
      where: {
        id,
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      },
    });
  },

  async create(tenantId, locationOrData, maybeData) {
    const { data } = normalizeCreateData(tenantId, locationOrData, maybeData);
    if (!tenantId) throw new Error('tenantId is required to create a camera');
    const locationId = data.locationId;
    if (!locationId) throw new Error('locationId is required to create a camera');
    const now = new Date();
    const payload = {
      id: data.id || uuid(),
      tenantId,
      locationId,
      registerId: data.registerId ?? null,
      name: data.name || data.label || 'Camera',
      ingestProtocol: data.ingestProtocol || data.protocol || 'rtsp',
      ingestKey: data.ingestKey || uuid(),
      streamUrl: data.streamUrl || data.rtspUrl || null,
      preRollMs: data.preRollMs ?? data.clipPreRollMs ?? null,
      postRollMs: data.postRollMs ?? data.clipPostRollMs ?? null,
      status: data.status || 'online',
      lastHeartbeatAt: data.lastHeartbeatAt ? new Date(data.lastHeartbeatAt) : null,
      createdAt: data.createdAt ? new Date(data.createdAt) : now,
      updatedAt: data.updatedAt ? new Date(data.updatedAt) : now,
    };
    return model().create({ data: payload });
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
    const existing = await model().findFirst({
      where: {
        id: targetId,
        ...(enforceTenantId ? { tenantId: enforceTenantId } : {}),
      },
    });
    if (!existing) return null;
    const payload = {
      ...data,
      lastHeartbeatAt: data.lastHeartbeatAt ? new Date(data.lastHeartbeatAt) : undefined,
      updatedAt: new Date(),
    };
    return model().update({ where: { id: existing.id }, data: payload });
  },

  async delete(tenantId, cameraId) {
    const { tenantId: scopedTenantId, cameraId: id } = normalizeTenantAndId(tenantId, cameraId);
    const where = scopedTenantId ? { id, tenantId: scopedTenantId } : { id };
    await model().deleteMany({ where });
  },
};
