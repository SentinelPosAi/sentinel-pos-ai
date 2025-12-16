const { getPrisma } = require('./prisma');

module.exports = {
  async list() {
    return getPrisma().tenant.findMany();
  },
  async getById(id) {
    return getPrisma().tenant.findUnique({ where: { id } });
  },
  async create(data) {
    return getPrisma().tenant.create({ data });
  },
  async update(id, data) {
    return getPrisma().tenant.update({ where: { id }, data });
  },
};
