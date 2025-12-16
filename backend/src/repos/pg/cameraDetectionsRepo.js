const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');
const memoryRepo = require('../memory/cameraDetectionsRepo');

function model() {
  try {
    const prisma = getPrisma();
    return prisma.cameraDetection || null;
  } catch (err) {
    return null;
  }
}

function normalizeCreateArgs(tenantIdOrData, maybeData) {
  if (typeof tenantIdOrData === 'object' && tenantIdOrData !== null) {
    return { tenantId: tenantIdOrData.tenantId, data: tenantIdOrData };
  }
  return { tenantId: tenantIdOrData, data: maybeData || {} };
}

module.exports = {
  async create(tenantIdOrData, dataMaybe = {}) {
    const { tenantId, data } = normalizeCreateArgs(tenantIdOrData, dataMaybe);
    if (!tenantId) {
      throw new Error('tenantId is required to create a camera detection');
    }
    const m = model();
    const payload = {
      id: data.id || uuid(),
      tenantId,
      cameraId: data.cameraId,
      suspiciousEventId: data.suspiciousEventId || null,
      posEventId: data.posEventId || null,
      type: data.type || data.label || null,
      confidence: data.confidence ?? null,
      timestamp: data.timestamp ? new Date(data.timestamp) : new Date(),
      payload: data.payload || null,
      createdAt: data.createdAt ? new Date(data.createdAt) : undefined,
    };
    if (m) {
      return m.create({ data: payload });
    }
    return memoryRepo.create(tenantId, data);
  },

  async listByTenantId(tenantId, options = {}) {
    const cameraId = options?.cameraId;
    const from = options?.from;
    const to = options?.to;
    const m = model();
    if (m) {
      const where = {
        tenantId,
        ...(cameraId ? { cameraId } : {}),
      };
      if (from || to) {
        where.timestamp = {
          ...(from ? { gte: new Date(from) } : {}),
          ...(to ? { lte: new Date(to) } : {}),
        };
      }
      return m.findMany({
        where,
        orderBy: { timestamp: 'desc' },
      });
    }
    return memoryRepo.listByTenantId(tenantId, { cameraId, from, to });
  },
};
