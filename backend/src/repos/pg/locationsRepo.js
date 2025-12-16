const { getPrisma } = require('./prisma');

const toDate = (value) => (value ? new Date(value) : undefined);
const buildCreatePayload = (tenantId, data = {}) => ({
  id: data.id,
  tenantId,
  name: data.name,
  address: data.address,
  timezone: data.timezone,
  isActive: data.isActive,
  createdAt: toDate(data.createdAt),
  updatedAt: toDate(data.updatedAt),
});

const buildUpdatePayload = (data = {}) => ({
  name: data.name,
  address: data.address,
  timezone: data.timezone,
  isActive: data.isActive,
  updatedAt: toDate(data.updatedAt),
});

module.exports = {
  async listAll() {
    return getPrisma().location.findMany();
  },
  async listByTenantId(tenantId) {
    return getPrisma().location.findMany({ where: { tenantId } });
  },
  async getById(id) {
    return getPrisma().location.findUnique({ where: { id } });
  },
  async create(tenantId, data) {
    const payload = buildCreatePayload(tenantId, data);
    if (!payload.updatedAt) payload.updatedAt = new Date();
    if (!payload.createdAt) payload.createdAt = payload.updatedAt;
    return getPrisma().location.create({ data: payload });
  },
  async update(id, data) {
    const payload = buildUpdatePayload(data);
    if (!payload.updatedAt) payload.updatedAt = new Date();
    return getPrisma().location.update({ where: { id }, data: payload });
  },
  async delete(id) {
    return getPrisma().location.delete({ where: { id } });
  },
};
