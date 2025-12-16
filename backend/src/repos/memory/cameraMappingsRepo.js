const { db, save, ensureId, clone } = require('./base');
const { v4: uuid } = require('uuid');

function normalizeTenantAndId(tenantIdOrId, id) {
  if (id === undefined) {
    return { tenantId: null, id: tenantIdOrId };
  }
  return { tenantId: tenantIdOrId, id };
}

function normalizeUpsertData(tenantId, arg2, arg3, arg4) {
  if (typeof arg2 === 'object' && arg2 !== null) {
    return { tenantId, data: arg2 };
  }
  return { tenantId, data: { ...(arg4 || arg3 || {}), cameraId: arg2, registerId: arg3 } };
}

function uniqueConstraintError() {
  const err = new Error('Camera mapping already exists for this camera and register');
  err.code = 'CAMERA_MAPPING_UNIQUE_CONSTRAINT';
  return err;
}

module.exports = {
  async listAll() {
    return clone(db.cameraMappings || []);
  },

  async listByTenantId(tenantId) {
    return clone((db.cameraMappings || []).filter((m) => m.tenantId === tenantId));
  },

  async listByCameraId(tenantId, cameraId) {
    let scopedTenantId = tenantId;
    let scopedCameraId = cameraId;
    if (scopedCameraId === undefined) {
      scopedCameraId = tenantId;
      scopedTenantId = null;
    }
    return clone(
      (db.cameraMappings || []).filter(
        (m) => m.cameraId === scopedCameraId && (!scopedTenantId || m.tenantId === scopedTenantId),
      ),
    );
  },

  async listByRegisterId(tenantId, registerId) {
    let scopedTenantId = tenantId;
    let scopedRegisterId = registerId;
    if (scopedRegisterId === undefined) {
      scopedRegisterId = tenantId;
      scopedTenantId = null;
    }
    return clone(
      (db.cameraMappings || []).filter(
        (m) => m.registerId === scopedRegisterId && (!scopedTenantId || m.tenantId === scopedTenantId),
      ),
    );
  },

  async getById(tenantId, id) {
    const { tenantId: scopedTenantId, id: mappingId } = normalizeTenantAndId(tenantId, id);
    const mapping = (db.cameraMappings || []).find(
      (m) => m.id === mappingId && (!scopedTenantId || m.tenantId === scopedTenantId),
    );
    return clone(mapping || null);
  },

  async upsert(tenantId, arg2, arg3, arg4) {
    const { data } = normalizeUpsertData(tenantId, arg2, arg3, arg4);
    const now = new Date().toISOString();
    db.cameraMappings = db.cameraMappings || [];

    if (!data.cameraId || !data.registerId) {
      throw new Error('cameraId and registerId are required for camera mappings');
    }

    let mapping = null;
    if (data.id) {
      mapping = db.cameraMappings.find(
        (m) => m.id === data.id && m.tenantId === tenantId,
      );
    } else {
      mapping = db.cameraMappings.find(
        (m) => m.tenantId === tenantId && m.cameraId === data.cameraId && m.registerId === data.registerId,
      );
    }

    const nextCameraId = data.cameraId || mapping?.cameraId;
    const nextRegisterId = data.registerId || mapping?.registerId;
    const duplicate = db.cameraMappings.find(
      (m) =>
        m.tenantId === tenantId &&
        m.cameraId === nextCameraId &&
        m.registerId === nextRegisterId &&
        (!mapping || m.id !== mapping.id),
    );
    if (duplicate) {
      throw uniqueConstraintError();
    }

    if (!mapping) {
      mapping = {
        id: ensureId(data) || uuid(),
        tenantId,
        createdAt: data.createdAt || now,
      };
      db.cameraMappings.push(mapping);
    }

    Object.assign(mapping, {
      cameraId: nextCameraId,
      registerId: nextRegisterId,
      registerLabel: data.registerLabel || data.registerName || null,
      notes: data.notes || null,
      updatedAt: data.updatedAt || now,
      tenantId,
    });
    save();
    return clone(mapping);
  },

  async update(tenantId, id, updates) {
    let scopedTenantId = tenantId;
    let mappingId = id;
    let data = updates;
    if (updates === undefined && typeof id === 'object') {
      data = id;
      mappingId = tenantId;
      scopedTenantId = null;
    }
    data = data || {};
    const { tenantId: enforceTenantId, id: targetId } = normalizeTenantAndId(
      scopedTenantId,
      mappingId,
    );
    const list = db.cameraMappings || [];
    const mapping = list.find(
      (m) => m.id === targetId && (!enforceTenantId || m.tenantId === enforceTenantId),
    );
    if (!mapping) return null;
    const now = new Date().toISOString();
    const tenant = enforceTenantId || mapping.tenantId;
    const nextCameraId = data.cameraId ?? mapping.cameraId;
    const nextRegisterId = data.registerId ?? mapping.registerId;
    const duplicate = list.find(
      (m) =>
        m.id !== mapping.id &&
        m.tenantId === tenant &&
        m.cameraId === nextCameraId &&
        m.registerId === nextRegisterId,
    );
    if (duplicate) throw uniqueConstraintError();
    Object.assign(mapping, data, {
      cameraId: nextCameraId,
      registerId: nextRegisterId,
      updatedAt: now,
      tenantId: tenant,
    });
    save();
    return clone(mapping);
  },

  async deleteById(tenantId, id) {
    const { tenantId: scopedTenantId, id: mappingId } = normalizeTenantAndId(tenantId, id);
    const before = (db.cameraMappings || []).length;
    db.cameraMappings = (db.cameraMappings || []).filter(
      (m) => m.id !== mappingId || (scopedTenantId ? m.tenantId !== scopedTenantId : false),
    );
    if ((db.cameraMappings || []).length !== before) save();
  },

  async delete(tenantId, id) {
    return module.exports.deleteById(tenantId, id);
  },
};
