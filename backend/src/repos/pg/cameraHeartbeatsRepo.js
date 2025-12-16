const { getPrisma } = require('./prisma');
const memoryRepo = require('../memory/cameraHeartbeatsRepo');

function model() {
  try {
    const prisma = getPrisma();
    return prisma.cameraHeartbeat || null;
  } catch (err) {
    return null;
  }
}

module.exports = {
  async record(tenantId, cameraId, data = {}) {
    const m = model();
    const payload = {
      tenantId,
      cameraId,
      status: data.status || 'online',
      lastSeenAt: data.lastSeenAt ? new Date(data.lastSeenAt) : new Date(),
      meta: data.meta || {},
      createdAt: data.createdAt ? new Date(data.createdAt) : undefined,
    };
    if (m) {
      // Upsert latest heartbeat per camera
      const existing = await m.findFirst({ where: { tenantId, cameraId }, orderBy: { lastSeenAt: 'desc' } });
      if (existing) {
        return m.update({ where: { id: existing.id }, data: payload });
      }
      return m.create({ data: payload });
    }
    return memoryRepo.record(tenantId, cameraId, data);
  },
  async getLatestByCameraId(tenantId, cameraId) {
    const m = model();
    if (m) {
      return m.findFirst({
        where: { tenantId, cameraId },
        orderBy: { lastSeenAt: 'desc' },
      });
    }
    return memoryRepo.getLatestByCameraId(tenantId, cameraId);
  },
};
