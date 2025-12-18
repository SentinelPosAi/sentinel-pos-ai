const { getPrisma } = require('./prisma');
const memoryRepo = require('../memory/deletionRequestsRepo');

const pickFields = (data = {}) => {
  const {
    id,
    tenantId,
    requesterUserId,
    targetType,
    targetId,
    reason,
    status,
    requestedAt,
    decidedByUserId,
    decidedAt,
    decisionNote,
  } = data;
  return {
    id,
    tenantId,
    requesterUserId,
    targetType,
    targetId,
    reason,
    status,
    requestedAt,
    decidedByUserId,
    decidedAt,
    decisionNote,
  };
};

module.exports = {
  async create(data) {
    try {
      const payload = pickFields(data);
      return await getPrisma().deletionRequest.create({ data: payload });
    } catch (err) {
      return memoryRepo.create(data);
    }
  },

  async listForTenant(tenantId, { status } = {}) {
    try {
      return await getPrisma().deletionRequest.findMany({
        where: { tenantId, status: status || undefined },
        orderBy: { requestedAt: 'desc' },
      });
    } catch (err) {
      return memoryRepo.listForTenant(tenantId, { status });
    }
  },

  async getByIdForTenant(id, tenantId) {
    try {
      return await getPrisma().deletionRequest.findFirst({ where: { id, tenantId } });
    } catch (err) {
      return memoryRepo.getByIdForTenant(id, tenantId);
    }
  },

  async update(id, updates = {}) {
    try {
      const payload = pickFields(updates);
      return await getPrisma().deletionRequest.update({ where: { id }, data: payload });
    } catch (err) {
      return memoryRepo.update(id, updates);
    }
  },
};
