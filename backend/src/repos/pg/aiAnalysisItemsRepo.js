const { getPrisma } = require('./prisma');
const { normalizeRiskCategory } = require('../../config/behaviorTypes');

function buildItemWhere(tenantId, {
  from, to, registerId, cameraId, behaviorType, riskCategory, status,
} = {}) {
  return {
    tenantId,
    registerId: registerId || undefined,
    cameraId: cameraId || undefined,
    behaviorType: behaviorType || undefined,
    riskCategory: riskCategory ? normalizeRiskCategory(riskCategory) : undefined,
    status: status || undefined,
    eventTimestamp: {
      gte: from ? new Date(from) : undefined,
      lte: to ? new Date(to) : undefined,
    },
  };
}

function normalizeCreateManyArgs(arg1, arg2, arg3) {
  if (Array.isArray(arg1)) return { tenantId: null, analysisId: null, items: arg1 };
  if (Array.isArray(arg3)) return { tenantId: arg1, analysisId: arg2, items: arg3 };
  return { tenantId: null, analysisId: null, items: arg1 || [] };
}

const ALLOWED_FIELDS = new Set([
  'id',
  'tenantId',
  'aiAnalysisId',
  'suspiciousEventId',
  'cameraId',
  'registerId',
  'posEventId',
  'behaviorType',
  'riskCategory',
  'riskLevel',
  'status',
  'label',
  'description',
  'riskScore',
  'eventTimestamp',
  'clipId',
  'startOffsetSeconds',
  'endOffsetSeconds',
  'startOffsetSec',
  'endOffsetSec',
  'frameStart',
  'frameEnd',
  'confidence',
  'notes',
  'payload',
  'visionCustomerPresent',
  'visionCashVisible',
  'visionDrawerOpenVisible',
  'visionHandToDrawerOrTill',
  'visionHandToPocketOrBody',
  'visionHandToCustomer',
  'visionNotes',
  'visionStatus',
  'createdAt',
  'updatedAt',
]);

function filterAllowedFields(item = {}) {
  const filtered = {};
  Object.entries(item).forEach(([key, value]) => {
    if (ALLOWED_FIELDS.has(key) && value !== undefined) {
      filtered[key] = value;
    }
  });
  return filtered;
}

module.exports = {
  async listAll() {
    return getPrisma().aiAnalysisItem.findMany();
  },

  async createMany(arg1, arg2, arg3) {
    const { tenantId, analysisId, items } = normalizeCreateManyArgs(arg1, arg2, arg3);
    if (!items.length) return [];
    const created = [];
    for (const item of items) {
      const payload = filterAllowedFields({
        ...item,
        tenantId: tenantId || item.tenantId,
        aiAnalysisId: analysisId || item.aiAnalysisId,
        status: item.status || 'NEW',
      });
      const record = await getPrisma().aiAnalysisItem.create({ data: payload });
      created.push(record);
    }
    return created;
  },

  async listByAnalysisId(tenantIdOrId, maybeId) {
    let tenantId = tenantIdOrId;
    let analysisId = maybeId;
    if (maybeId === undefined) {
      analysisId = tenantIdOrId;
      tenantId = null;
    }
    return getPrisma().aiAnalysisItem.findMany({
      where: {
        aiAnalysisId: analysisId,
        ...(tenantId ? { tenantId } : {}),
      },
    });
  },

  async listByTenantId(tenantId, options = {}) {
    return getPrisma().aiAnalysisItem.findMany({
      where: buildItemWhere(tenantId, options),
      orderBy: { eventTimestamp: 'desc' },
      skip: options.offset || 0,
      take: options.limit || undefined,
    });
  },

  async getByIdForTenant(id, tenantId) {
    return getPrisma().aiAnalysisItem.findFirst({
      where: { id, ...(tenantId ? { tenantId } : {}) },
    });
  },

  async updateStatus(id, status, { tenantId = null } = {}) {
    return getPrisma().aiAnalysisItem.update({
      where: { id },
      data: { status },
    });
  },

  async countBySuspiciousEventIds(ids = []) {
    if (!ids.length) return {};
    const rows = await getPrisma().aiAnalysisItem.groupBy({
      by: ['suspiciousEventId'],
      where: { suspiciousEventId: { in: ids } },
      _count: { _all: true },
    });
    const out = {};
    rows.forEach((r) => { out[r.suspiciousEventId] = r._count._all; });
    return out;
  },

  async deleteBySuspiciousEventIds(ids = []) {
    if (!ids.length) return 0;
    const result = await getPrisma().aiAnalysisItem.deleteMany({ where: { suspiciousEventId: { in: ids } } });
    return result.count;
  },
};
