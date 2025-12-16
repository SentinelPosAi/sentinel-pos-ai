const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

const toDate = (value) => (value ? new Date(value) : undefined);
const buildRegisterPayload = (locationId, data = {}) => {
  const now = new Date();
  return {
    id: data.id,
    name: data.name,
    status: data.status,
    apiKey: data.apiKey || uuid(),
    createdAt: toDate(data.createdAt) || now,
    updatedAt: toDate(data.updatedAt) || now,
  };
};

const buildUpdatePayload = (data = {}) => ({
  name: data.name,
  status: data.status,
  apiKey: data.apiKey,
  locationId: data.locationId,
  updatedAt: toDate(data.updatedAt),
});

module.exports = {
  async listAll() {
    return getPrisma().register.findMany();
  },
  async listByTenantId(tenantId) {
    return getPrisma().register.findMany({ where: { location: { tenantId } } });
  },
  async listByLocationId(locationId) {
    return getPrisma().register.findMany({ where: { locationId } });
  },
  async getById(id) {
    return getPrisma().register.findUnique({ where: { id } });
  },
  async getByApiKey(apiKey) {
    return getPrisma().register.findFirst({ where: { apiKey } });
  },
  async create(tenantId, locationId, data) {
    const { locationId: _loc, tenantId: _tenant, ...payload } = buildRegisterPayload(locationId, data);
    return getPrisma().register.create({
      data: {
        id: payload.id,
        name: payload.name,
        status: payload.status ?? 'online',
        apiKey: payload.apiKey,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt,
        tenant: { connect: { id: tenantId } },
        location: { connect: { id: locationId } },
      },
    });
  },
  async update(id, data) {
    const payload = buildUpdatePayload(data);
    if (!payload.updatedAt) {
      payload.updatedAt = new Date();
    }
    return getPrisma().register.update({ where: { id }, data: payload });
  },
  async delete(id) {
    return getPrisma().register.delete({ where: { id } });
  },
  async deleteByLocationId(locationId) {
    const result = await getPrisma().register.deleteMany({ where: { locationId } });
    return result.count;
  },
  async resetApiKey(id) {
    return getPrisma().register.update({
      where: { id },
      data: { apiKey: uuid(), updatedAt: new Date() },
    });
  },
};
