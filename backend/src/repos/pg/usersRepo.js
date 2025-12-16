const { getPrisma } = require('./prisma');

module.exports = {
  async getByEmail(email) {
    return this.findByEmail(email);
  },
  async findByEmail(email) {
    return getPrisma().user.findUnique({ where: { email } });
  },
  async getById(id) {
    return getPrisma().user.findUnique({ where: { id } });
  },
  async listByTenant(tenantId) {
    return getPrisma().user.findMany({ where: { tenantId } });
  },
  async create(data) {
    return getPrisma().user.create({ data });
  },
  async update(id, data) {
    return getPrisma().user.update({ where: { id }, data });
  },
};
