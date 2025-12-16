const { getPrisma } = require('./prisma');

module.exports = {
  async listByIncidentId(incidentId, { tenantId = null } = {}) {
    const prisma = getPrisma();
    const where = { incidentId };
    if (tenantId) where.tenantId = tenantId;
    return prisma.incidentNote.findMany({ where, orderBy: { createdAt: 'desc' } });
  },

  async create(tenantId, incidentId, data) {
    const prisma = getPrisma();
    return prisma.incidentNote.create({
      data: {
        tenantId,
        incidentId,
        userId: data.userId || null,
        text: data.text,
        createdAt: data.createdAt || undefined,
      },
    });
  },
};
