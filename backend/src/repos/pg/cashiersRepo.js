const { v4: uuid } = require('uuid');
const { getPrisma } = require('./prisma');

const fallback = [];

function model() {
  try {
    const prisma = getPrisma();
    return prisma.cashier || null;
  } catch (err) {
    return null;
  }
}

module.exports = {
  async listByTenantId(tenantId) {
    const m = model();
    if (m) {
      return m.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    }
    return fallback.filter((c) => c.tenantId === tenantId);
  },
  async getById(id) {
    const m = model();
    if (m) {
      return m.findUnique({ where: { id } });
    }
    return fallback.find((c) => c.id === id) || null;
  },
  async create(tenantId, data = {}) {
    const m = model();
    const payload = {
      id: data.id || uuid(),
      tenantId,
      locationId: data.locationId || null,
      registerId: data.registerId || null,
      name: data.name || '',
      employeeId: data.employeeId || null,
      status: data.status || null,
      assignedRegisters: data.assignedRegisters || null,
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt,
    };
    if (m) {
      return m.create({ data: payload });
    }
    const cashier = { ...payload };
    fallback.push(cashier);
    return cashier;
  },
  async update(id, updates = {}) {
    const m = model();
    if (m) {
      try {
        return await m.update({ where: { id }, data: updates });
      } catch (err) {
        return null;
      }
    }
    const cashier = fallback.find((c) => c.id === id);
    if (!cashier) return null;
    Object.assign(cashier, updates);
    return cashier;
  },
};
