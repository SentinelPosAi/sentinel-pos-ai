const { getPrisma } = require('./prisma');

module.exports = {
  async listAll() {
    return getPrisma().alertRule.findMany();
  },
  async listByTenantId(tenantId) {
    return getPrisma().alertRule.findMany({ where: { tenantId } });
  },
  async create(tenantId, data) {
    return getPrisma().alertRule.create({ data: { ...data, tenantId } });
  },
  async update(id, data) {
    return getPrisma().alertRule.update({ where: { id }, data });
  },
  async delete(id) {
    return getPrisma().alertRule.delete({ where: { id } });
  },
};
