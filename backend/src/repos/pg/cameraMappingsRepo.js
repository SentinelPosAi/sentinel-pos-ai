const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

function model() {
  return getPrisma().cameraMapping;
}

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
    return model().findMany();
  },

  async listByTenantId(tenantId) {
    return model().findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  },

  async listByCameraId(tenantId, cameraId) {
    let scopedTenantId = tenantId;
    let scopedCameraId = cameraId;
    if (scopedCameraId === undefined) {
      scopedCameraId = tenantId;
      scopedTenantId = null;
    }
    return model().findMany({
      where: {
        cameraId: scopedCameraId,
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  async listByRegisterId(tenantId, registerId) {
    let scopedTenantId = tenantId;
    let scopedRegisterId = registerId;
    if (scopedRegisterId === undefined) {
      scopedRegisterId = tenantId;
      scopedTenantId = null;
    }
    return model().findMany({
      where: {
        registerId: scopedRegisterId,
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  async getById(tenantId, id) {
    const { tenantId: scopedTenantId, id: mappingId } = normalizeTenantAndId(tenantId, id);
    return model().findFirst({
      where: {
        id: mappingId,
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      },
    });
  },

  async upsert(tenantId, arg2, arg3, arg4) {
    const { data } = normalizeUpsertData(tenantId, arg2, arg3, arg4);
    if (!data.cameraId || !data.registerId) {
      throw new Error('cameraId and registerId are required for camera mappings');
    }
    const now = new Date();
    const payload = {
      registerLabel: data.registerLabel || data.registerName || null,
      notes: data.notes || null,
      updatedAt: data.updatedAt ? new Date(data.updatedAt) : now,
    };

    if (data.id) {
      const existing = await model().findFirst({
        where: { id: data.id, tenantId },
      });
      if (!existing) {
        // Treat as create if the id is not found for this tenant
        const createPayload = {
          id: data.id,
          tenantId,
          cameraId: data.cameraId,
          registerId: data.registerId,
          ...payload,
          createdAt: data.createdAt ? new Date(data.createdAt) : now,
        };
        try {
          return await model().create({ data: createPayload });
        } catch (err) {
          if (err.code === 'P2002' && err.meta?.target?.includes('tenantId_cameraId_registerId')) {
            throw uniqueConstraintError();
          }
          throw err;
        }
      }
      const nextCameraId = data.cameraId || existing.cameraId;
      const nextRegisterId = data.registerId || existing.registerId;
      const duplicate = await model().findFirst({
        where: {
          tenantId,
          cameraId: nextCameraId,
          registerId: nextRegisterId,
          NOT: { id: existing.id },
        },
      });
      if (duplicate) throw uniqueConstraintError();
      return model().update({
        where: { id: existing.id },
        data: {
          ...payload,
          cameraId: nextCameraId,
          registerId: nextRegisterId,
        },
      });
    }

    try {
      return await model().upsert({
        where: {
          tenantId_cameraId_registerId: {
            tenantId,
            cameraId: data.cameraId,
            registerId: data.registerId,
          },
        },
        update: payload,
        create: {
          id: data.id || uuid(),
          tenantId,
          cameraId: data.cameraId,
          registerId: data.registerId,
          registerLabel: payload.registerLabel,
          notes: payload.notes,
          createdAt: data.createdAt ? new Date(data.createdAt) : now,
          updatedAt: payload.updatedAt,
        },
      });
    } catch (err) {
      if (err.code === 'P2002' && err.meta?.target?.includes('tenantId_cameraId_registerId')) {
        throw uniqueConstraintError();
      }
      throw err;
    }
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
    const existing = await model().findFirst({
      where: { id: targetId, ...(enforceTenantId ? { tenantId: enforceTenantId } : {}) },
    });
    if (!existing) return null;
    const tenant = enforceTenantId || existing.tenantId;
    const nextCameraId = data.cameraId ?? existing.cameraId;
    const nextRegisterId = data.registerId ?? existing.registerId;
    const duplicate = await model().findFirst({
      where: {
        tenantId: tenant,
        cameraId: nextCameraId,
        registerId: nextRegisterId,
        NOT: { id: existing.id },
      },
    });
    if (duplicate) throw uniqueConstraintError();
    return model().update({
      where: { id: existing.id },
      data: {
        ...data,
        cameraId: nextCameraId,
        registerId: nextRegisterId,
        tenantId: tenant,
        updatedAt: new Date(),
      },
    });
  },

  async deleteById(tenantId, id) {
    const { tenantId: scopedTenantId, id: mappingId } = normalizeTenantAndId(tenantId, id);
    const where = scopedTenantId ? { id: mappingId, tenantId: scopedTenantId } : { id: mappingId };
    await model().deleteMany({ where });
  },

  async delete(tenantId, id) {
    return module.exports.deleteById(tenantId, id);
  },
};
