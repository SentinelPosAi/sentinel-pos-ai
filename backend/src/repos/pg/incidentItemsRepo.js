const { getPrisma } = require('./prisma');

const ALLOWED_FIELDS = new Set([
  'id',
  'tenantId',
  'incidentFolderId',
  'type',
  'confidencePercent',
  'riskLevel',
  'startTimeSeconds',
  'endTimeSeconds',
  'aiReasoningSummary',
  'status',
  'isFlagged',
  'flagNote',
  'createdAt',
]);

function filterAllowed(data = {}) {
  const payload = {};
  Object.entries(data).forEach(([key, value]) => {
    if (ALLOWED_FIELDS.has(key) && value !== undefined) {
      payload[key] = value;
    }
  });
  return payload;
}

module.exports = {
  async create(tenantId, incidentFolderId, data) {
    const payload = filterAllowed({
      ...data,
      tenantId,
      incidentFolderId,
      status: data?.status || 'NEW',
    });
    return getPrisma().incidentItem.create({ data: payload });
  },

  async createMany(tenantId, incidentFolderId, items = []) {
    const created = [];
    for (const item of items) {
      created.push(await this.create(tenantId, incidentFolderId, item));
    }
    return created;
  },

  async listByFolder(tenantId, folderId) {
    return getPrisma().incidentItem.findMany({
      where: {
        incidentFolderId: folderId,
        ...(tenantId ? { tenantId } : {}),
      },
      orderBy: [
        { startTimeSeconds: 'asc' },
        { createdAt: 'asc' },
      ],
    });
  },

  async getByIdForTenant(id, tenantId) {
    return getPrisma().incidentItem.findFirst({
      where: { id, ...(tenantId ? { tenantId } : {}) },
    });
  },

  async updateFlag(id, { tenantId = null, isFlagged = true, flagNote = null } = {}) {
    const data = {
      isFlagged: Boolean(isFlagged),
      flagNote: flagNote || null,
    };
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentItem?.update) return null;
      return prisma.incidentItem.update({
        where: { id },
        data,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentItemsRepo.updateFlag] prisma unavailable', err?.message || err);
      return null;
    }
  },
};
