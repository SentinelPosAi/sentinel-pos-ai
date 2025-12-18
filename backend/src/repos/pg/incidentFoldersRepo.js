const { getPrisma } = require('./prisma');

const ALLOWED_FIELDS = new Set([
  'id',
  'tenantId',
  'clipId',
  'analysisRunId',
  'thumbnailUrl',
  'cameraId',
  'cameraName',
  'registerId',
  'registerName',
  'locationId',
  'locationName',
  'incidentCount',
  'highestRiskLevel',
  'behaviorSummary',
  'reviewStatus',
  'isFlagged',
  'flagNote',
  'flaggedAt',
  'flaggedByUserId',
  'deletedAt',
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
  async create(tenantId, data) {
    const payload = filterAllowed({ ...data, tenantId, reviewStatus: data?.reviewStatus || 'NEW' });
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentFolder?.create) return null;
      return prisma.incidentFolder.create({ data: payload });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentFoldersRepo.create] prisma unavailable', err?.message || err);
      return null;
    }
  },

  async listForTenant(tenantId, { flaggedOnly = false } = {}) {
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentFolder?.findMany) return [];
      return prisma.incidentFolder.findMany({
        where: {
          tenantId,
          ...(flaggedOnly ? { isFlagged: true } : {}),
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentFoldersRepo.listForTenant] prisma unavailable', err?.message || err);
      return [];
    }
  },

  async getByIdForTenant(id, tenantId) {
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentFolder?.findFirst) return null;
      return prisma.incidentFolder.findFirst({
        where: { id, ...(tenantId ? { tenantId } : {}), deletedAt: null },
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentFoldersRepo.getByIdForTenant] prisma unavailable', err?.message || err);
      return null;
    }
  },

  async softDelete(id, tenantId = null) {
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentFolder?.findFirst || !prisma?.incidentFolder?.update) return null;
      const existing = await prisma.incidentFolder.findFirst({ where: { id, ...(tenantId ? { tenantId } : {}) } });
      if (!existing) return null;
      return prisma.incidentFolder.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentFoldersRepo.softDelete] prisma unavailable', err?.message || err);
      return null;
    }
  },

  async updateFlag(id, { tenantId = null, isFlagged = true, flagNote = null, flaggedByUserId = null } = {}) {
    const data = {
      isFlagged: Boolean(isFlagged),
      flagNote: flagNote || null,
      flaggedByUserId: flaggedByUserId || null,
      flaggedAt: isFlagged ? new Date() : null,
    };
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentFolder?.update) return null;
      return prisma.incidentFolder.update({
        where: { id },
        data,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentFoldersRepo.updateFlag] prisma unavailable', err?.message || err);
      return null;
    }
  },
};
