const { getPrisma } = require('./prisma');

module.exports = {
  async getUsage(tenantId, date) {
    return getPrisma().notificationUsage.findFirst({ where: { tenantId, date } });
  },
  async incrementUsage(tenantId, date, { instant = 0, digest = 0 } = {}) {
    const existing = await getPrisma().notificationUsage.findFirst({ where: { tenantId, date } });
    if (existing) {
      return getPrisma().notificationUsage.update({
        where: { id: existing.id },
        data: { instantCount: existing.instantCount + instant, digestCount: existing.digestCount + digest },
      });
    }
    return getPrisma().notificationUsage.create({
      data: { tenantId, date, instantCount: instant, digestCount: digest },
    });
  },
};
