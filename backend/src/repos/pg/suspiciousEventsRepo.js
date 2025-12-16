const { getPrisma } = require('./prisma');
const memoryRepo = require('../memory/suspiciousEventsRepo');

const pickFields = (data = {}) => {
  const {
    id,
    tenantId,
    locationId,
    registerId,
    cameraId,
    cashierId,
    posEventId,
    type,
    confidenceScore,
    videoClipUrl,
    thumbnailUrl,
    clipStorageKey,
    thumbnailStorageKey,
    status,
    notes,
    timestamp,
    processingMs,
    aiLabels,
    aiSummary,
    aiDemo,
    aiLastUpdatedAt,
  } = data;
  return {
    id,
    tenantId,
    locationId,
    registerId,
    cameraId,
    cashierId,
    posEventId,
    type,
    confidenceScore,
    videoClipUrl,
    thumbnailUrl,
    clipStorageKey,
    thumbnailStorageKey,
    status,
    notes,
    timestamp,
    processingMs,
    aiLabels,
    aiSummary,
    aiDemo,
    aiLastUpdatedAt,
  };
};

module.exports = {
  async listAll() {
    try {
      return await getPrisma().suspiciousEvent.findMany();
    } catch (err) {
      // Fallback to memory implementation if the model is unavailable
      return memoryRepo.listAll();
    }
  },
  async listByTenantId(tenantId, {
    status, type, registerId, cameraId, from, to,
  } = {}) {
    try {
      return await getPrisma().suspiciousEvent.findMany({
        where: {
          tenantId,
          status: status || undefined,
          type: type || undefined,
          registerId: registerId || undefined,
          cameraId: cameraId || undefined,
          timestamp: {
            gte: from ? new Date(from) : undefined,
            lte: to ? new Date(to) : undefined,
          },
        },
      });
    } catch (err) {
      return memoryRepo.listByTenantId(tenantId, {
        status, type, registerId, cameraId, from, to,
      });
    }
  },
  async getById(id) {
    try {
      return await getPrisma().suspiciousEvent.findUnique({ where: { id } });
    } catch (err) {
      return memoryRepo.getById(id);
    }
  },
  async getByIdForTenant(id, tenantId) {
    const event = await this.getById(id);
    if (!event) return null;
    if (tenantId && event.tenantId !== tenantId) return null;
    return event;
  },
  async create(tenantId, data) {
    try {
      const payload = pickFields({ ...data, tenantId });
      return await getPrisma().suspiciousEvent.create({ data: payload });
    } catch (err) {
      return memoryRepo.create(tenantId, data);
    }
  },
  async update(id, data) {
    try {
      const payload = pickFields(data);
      return await getPrisma().suspiciousEvent.update({ where: { id }, data: payload });
    } catch (err) {
      return memoryRepo.update(id, data);
    }
  },
  async deleteByLocationId(locationId) {
    try {
      const result = await getPrisma().suspiciousEvent.deleteMany({ where: { locationId } });
      return result.count;
    } catch (err) {
      return memoryRepo.deleteByLocationId(locationId);
    }
  },
  async deleteByRegisterIds(registerIds = []) {
    if (!registerIds?.length) return 0;
    try {
      const result = await getPrisma().suspiciousEvent.deleteMany({ where: { registerId: { in: registerIds } } });
      return result.count;
    } catch (err) {
      return memoryRepo.deleteByRegisterIds(registerIds);
    }
  },
  async deleteByRegisterId(registerId) {
    return this.deleteByRegisterIds([registerId]);
  },
};
