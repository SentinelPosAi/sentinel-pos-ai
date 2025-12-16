const { getPrisma } = require('./prisma');

module.exports = {
  async listByTenantId(tenantId, { limit = 50, offset = 0 } = {}) {
    const prisma = getPrisma();
    const [items, total] = await Promise.all([
      prisma.securityNotification.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      prisma.securityNotification.count({ where: { tenantId } }),
    ]);
    return { items, total, hasMore: offset + items.length < total };
  },

  async create(data) {
    const prisma = getPrisma();
    return prisma.securityNotification.create({ data });
  },

  async markRead(id, tenantId) {
    const prisma = getPrisma();
    const updated = await prisma.securityNotification.updateMany({
      where: { id, tenantId },
      data: { readAt: new Date() },
    });
    if (!updated.count) return null;
    return prisma.securityNotification.findUnique({ where: { id } });
  },
};
