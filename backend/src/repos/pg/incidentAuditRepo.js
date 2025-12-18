const { getPrisma } = require('./prisma');

const ALLOWED_FIELDS = new Set([
  'id',
  'tenantId',
  'actorUserId',
  'actorRole',
  'entityType',
  'entityId',
  'actionType',
  'previousValue',
  'newValue',
  'ipAddress',
  'userAgent',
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
  async createLog(entry) {
    try {
      const prisma = getPrisma();
      if (!prisma?.incidentAuditLog?.create) return null;
      const payload = filterAllowed(entry);
      return prisma.incidentAuditLog.create({ data: payload });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[incidentAuditRepo.createLog] prisma unavailable', err?.message || err);
      return null;
    }
  },
};
