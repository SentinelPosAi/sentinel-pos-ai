const { db, save, ensureId, clone } = require('./base');
const { normalizeRiskCategory } = require('../../config/behaviorTypes');

function normalizeCreateManyArgs(arg1, arg2, arg3) {
  if (Array.isArray(arg1)) return { tenantId: null, analysisId: null, items: arg1 };
  if (Array.isArray(arg3)) return { tenantId: arg1, analysisId: arg2, items: arg3 };
  return { tenantId: null, analysisId: null, items: arg1 || [] };
}

module.exports = {
  async listAll() {
    return clone(db.aiAnalysisItems || []);
  },

  async createMany(arg1, arg2, arg3) {
    const { tenantId, analysisId, items } = normalizeCreateManyArgs(arg1, arg2, arg3);
    db.aiAnalysisItems = db.aiAnalysisItems || [];
    const created = items.map((item) => {
      const now = new Date().toISOString();
      const record = {
        ...item,
        id: ensureId(item),
        tenantId: tenantId || item.tenantId,
        aiAnalysisId: analysisId || item.aiAnalysisId,
        createdAt: item.createdAt || now,
        updatedAt: item.updatedAt || now,
        status: item.status || 'NEW',
      };
      db.aiAnalysisItems.push(record);
      return record;
    });
    save();
    return clone(created);
  },

  async listByAnalysisId(tenantIdOrId, maybeId) {
    let tenantId = tenantIdOrId;
    let analysisId = maybeId;
    if (maybeId === undefined) {
      analysisId = tenantIdOrId;
      tenantId = null;
    }
    return clone((db.aiAnalysisItems || []).filter((i) => {
      if (i.aiAnalysisId !== analysisId) return false;
      if (tenantId && i.tenantId !== tenantId) return false;
      return true;
    }));
  },

  async listByTenantId(tenantId, {
    from, to, registerId, cameraId, behaviorType, riskCategory, limit, offset, status,
  } = {}) {
    const filtered = (db.aiAnalysisItems || []).filter((i) => {
      if (i.tenantId !== tenantId) return false;
      if (from && new Date(i.eventTimestamp) < new Date(from)) return false;
      if (to && new Date(i.eventTimestamp) > new Date(to)) return false;
      if (registerId && i.registerId !== registerId) return false;
      if (cameraId && i.cameraId !== cameraId) return false;
      if (behaviorType && i.behaviorType !== behaviorType) return false;
      if (riskCategory && normalizeRiskCategory(i.riskCategory) !== normalizeRiskCategory(riskCategory)) return false;
      if (status && String(i.status || 'NEW').toUpperCase() !== String(status).toUpperCase()) return false;
      return true;
    }).sort((a, b) => new Date(b.eventTimestamp) - new Date(a.eventTimestamp));
    const start = offset || 0;
    const end = limit ? start + limit : filtered.length;
    return clone(filtered.slice(start, end));
  },

  async getByIdForTenant(id, tenantId) {
    const match = (db.aiAnalysisItems || []).find((i) => i.id === id && (!tenantId || i.tenantId === tenantId));
    return clone(match || null);
  },

  async updateStatus(id, status, { tenantId = null } = {}) {
    const item = (db.aiAnalysisItems || []).find((i) => i.id === id && (!tenantId || i.tenantId === tenantId));
    if (!item) return null;
    item.status = status;
    item.updatedAt = new Date().toISOString();
    save();
    return clone(item);
  },

  async countBySuspiciousEventIds(ids = []) {
    const set = new Set(ids);
    const counts = {};
    (db.aiAnalysisItems || []).forEach((item) => {
      if (set.has(item.suspiciousEventId)) {
        counts[item.suspiciousEventId] = (counts[item.suspiciousEventId] || 0) + 1;
      }
    });
    return counts;
  },

  async deleteBySuspiciousEventIds(ids = []) {
    if (!ids.length) return 0;
    const set = new Set(ids);
    const before = (db.aiAnalysisItems || []).length;
    db.aiAnalysisItems = (db.aiAnalysisItems || []).filter((i) => !set.has(i.suspiciousEventId));
    save();
    return before - (db.aiAnalysisItems || []).length;
  },
};
