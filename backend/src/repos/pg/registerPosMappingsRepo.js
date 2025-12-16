const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');
const memoryRepo = require('../memory/registerPosMappingsRepo');

function model() {
  try {
    const prisma = getPrisma();
    return prisma.registerPosMapping || null;
  } catch (err) {
    return null;
  }
}

module.exports = {
  async listByTenantId(tenantId) {
    const m = model();
    if (m) {
      return m.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    }
    return memoryRepo.listByTenantId(tenantId);
  },
  async listByRegisterId(tenantId, registerId) {
    const m = model();
    if (m) {
      return m.findMany({ where: { tenantId, registerId }, orderBy: { createdAt: 'desc' } });
    }
    return memoryRepo.listByRegisterId(tenantId, registerId);
  },
  async getById(id) {
    const m = model();
    if (m) {
      return m.findUnique({ where: { id } });
    }
    return memoryRepo.getById(id);
  },
  async upsert(tenantId, data = {}) {
    const m = model();
    const payload = {
      id: data.id || uuid(),
      tenantId,
      registerId: data.registerId,
      cameraId: data.cameraId || null,
      provider: data.provider || null,
      externalRegisterId: data.externalRegisterId || data.posRegisterId || null,
      registerLabel: data.registerLabel || data.registerName || null,
      config: data.config || data.meta || null,
      notes: data.notes || null,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
    if (m) {
      if (data.id) {
        try {
          return await m.update({ where: { id: data.id }, data: payload });
        } catch (err) {
          // fall back to create if update fails
        }
      }
      return m.upsert({
        where: {
          tenant_register_provider_unique: {
            tenantId,
            registerId: payload.registerId,
            provider: payload.provider,
          },
        },
        update: {
          ...payload,
          updatedAt: payload.updatedAt || undefined,
        },
        create: {
          ...payload,
          createdAt: payload.createdAt || new Date().toISOString(),
        },
      });
    }
    return memoryRepo.upsert(tenantId, payload);
  },
  async deleteById(id) {
    const m = model();
    if (m) {
      try {
        await m.delete({ where: { id } });
        return;
      } catch (err) {
        // ignore fallthrough
      }
    }
    return memoryRepo.deleteById(id);
  },
};
