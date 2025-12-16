const { getPrisma } = require('./prisma');

module.exports = {
  async listByTenantId(tenantId) {
    return getPrisma().paymentRecord.findMany({ where: { tenantId } });
  },
  async listAll() {
    return getPrisma().paymentRecord.findMany();
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    return getPrisma().paymentRecord.create({ data: payload });
  },
};
