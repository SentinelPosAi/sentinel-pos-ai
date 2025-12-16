const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

const fallback = [];

const getModel = () => {
  const prisma = getPrisma();
  return prisma.billingHistory || null;
};

module.exports = {
  async listByTenantId(tenantId) {
    const model = getModel();
    if (model) {
      return model.findMany({ where: { tenantId } });
    }
    return fallback.filter((h) => h.tenantId === tenantId);
  },
  async create(tenantId, data) {
    const payload = data ? { ...data, tenantId } : tenantId;
    const model = getModel();
    if (model) {
      return model.create({ data: payload });
    }
    const entry = { id: uuid(), createdAt: payload.createdAt || new Date().toISOString(), ...payload };
    fallback.push(entry);
    return entry;
  },
};
