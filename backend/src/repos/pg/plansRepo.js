const { getPrisma } = require('./prisma');

module.exports = {
  async list() {
    return getPrisma().plan.findMany({ orderBy: { price: 'asc' } });
  },
  async listAll() {
    return this.list();
  },
  async getById(id) {
    return getPrisma().plan.findUnique({ where: { id } });
  },
  async create(data) {
    const { currency, ...rest } = data || {};
    return getPrisma().plan.create({ data: rest });
  },
  async update(id, data) {
    const { currency, ...rest } = data || {};
    return getPrisma().plan.update({ where: { id }, data: rest });
  },
  async delete(id) {
    return getPrisma().plan.delete({ where: { id } });
  },
};
