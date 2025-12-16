const { getPrisma } = require('./prisma');

function buildWhere(tenantId, options = {}) {
  const where = { tenantId };
  if (options.status) where.status = options.status;
  if (options.riskLevel) where.riskLevel = options.riskLevel;
  if (options.sourceType) where.sourceType = options.sourceType;
  if (options.sourceId) where.sourceId = options.sourceId;
  if (options.from || options.to) {
    where.createdAt = {};
    if (options.from) where.createdAt.gte = options.from instanceof Date ? options.from : new Date(options.from);
    if (options.to) where.createdAt.lte = options.to instanceof Date ? options.to : new Date(options.to);
  }
  return where;
}

module.exports = {
  async listAll() {
    return getPrisma().aiAnalysis.findMany();
  },

  async listByTenantId(tenantId, options = {}) {
    const where = buildWhere(tenantId, options);
    return getPrisma().aiAnalysis.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: options.offset || 0,
      take: options.limit || undefined,
    });
  },

  async listByTenant(tenantId) {
    return this.listByTenantId(tenantId);
  },

  async getById(tenantId, analysisId) {
    return getPrisma().aiAnalysis.findFirst({ where: { id: analysisId, tenantId } });
  },

  async create(tenantIdOrData, maybeData) {
    const data = maybeData ? { ...maybeData, tenantId: tenantIdOrData } : tenantIdOrData;
    return getPrisma().aiAnalysis.create({ data });
  },

  async update(arg1, arg2, arg3) {
    if (arg3 !== undefined) {
      const tenantId = arg1;
      const id = arg2;
      const data = arg3;
      const existing = await getPrisma().aiAnalysis.findFirst({ where: { id, tenantId } });
      if (!existing) return null;
      return getPrisma().aiAnalysis.update({ where: { id: existing.id }, data });
    }
    const id = arg1;
    const data = arg2;
    return getPrisma().aiAnalysis.update({ where: { id }, data });
  },

  async getLatestBySuspiciousEvent(suspiciousEventId) {
    return getPrisma().aiAnalysis.findFirst({
      where: { suspiciousEventId },
      orderBy: { createdAt: 'desc' },
    });
  },

  async deleteBySuspiciousEventIds(ids = []) {
    if (!ids.length) return 0;
    const result = await getPrisma().aiAnalysis.deleteMany({ where: { suspiciousEventId: { in: ids } } });
    return result.count;
  },
};
