const { getPrisma } = require('./prisma');

module.exports = {
  async listByTenantId(tenantId) {
    return getPrisma().digestLog.findMany({ where: { tenantId } });
  },
  async create(data) {
    return getPrisma().digestLog.create({ data });
  },
};
