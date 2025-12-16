const { getPrisma } = require('./prisma');

module.exports = {
  async getById(id) {
    return getPrisma().posEvent.findUnique({ where: { id } });
  },
  async listByTenantId(tenantId, { type, locationId, registerId, from, to } = {}) {
    return getPrisma().posEvent.findMany({
      where: {
        tenantId,
        eventType: type || undefined,
        locationId: locationId || undefined,
        registerId: registerId || undefined,
        timestamp: {
          gte: from ? new Date(from) : undefined,
          lte: to ? new Date(to) : undefined,
        },
      },
    });
  },
  async create(tenantId, data) {
    return getPrisma().posEvent.create({ data: { ...data, tenantId } });
  },
  async listAll() {
    return getPrisma().posEvent.findMany();
  },
  async countAll() {
    return getPrisma().posEvent.count();
  },
  async deleteByLocationId(locationId) {
    const result = await getPrisma().posEvent.deleteMany({ where: { locationId } });
    return result.count;
  },
  async deleteByRegisterIds(registerIds = []) {
    if (!registerIds?.length) return 0;
    const result = await getPrisma().posEvent.deleteMany({ where: { registerId: { in: registerIds } } });
    return result.count;
  },
  async deleteByRegisterId(registerId) {
    return this.deleteByRegisterIds([registerId]);
  },
};
