const { db, save, ensureId, clone } = require('./base');

function normalizeCreateArgs(tenantIdOrData, maybeData) {
  if (typeof tenantIdOrData === 'object' && tenantIdOrData !== null && !maybeData) {
    return { tenantId: tenantIdOrData.tenantId, data: tenantIdOrData };
  }
  return { tenantId: tenantIdOrData, data: maybeData || {} };
}

function normalizeUpdateArgs(arg1, arg2, arg3) {
  if (arg3 !== undefined) {
    return { tenantId: arg1, id: arg2, data: arg3 };
  }
  return { tenantId: null, id: arg1, data: arg2 };
}

function applyFilters(list, {
  status, riskLevel, sourceType, from, to,
} = {}) {
  return list.filter((a) => {
    if (status && a.status !== status) return false;
    if (riskLevel && a.riskLevel !== riskLevel) return false;
    if (sourceType && a.sourceType !== sourceType) return false;
    const dateField = a.completedAt || a.createdAt;
    if (from && dateField && new Date(dateField) < new Date(from)) return false;
    if (to && dateField && new Date(dateField) > new Date(to)) return false;
    return true;
  });
}

module.exports = {
  async listAll() {
    return clone(db.aiAnalyses || []);
  },

  async listByTenantId(tenantId, options = {}) {
    const list = applyFilters(
      (db.aiAnalyses || []).filter((a) => a.tenantId === tenantId),
      options,
    );
    const sorted = list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const offset = options.offset || 0;
    const limit = options.limit || sorted.length;
    return clone(sorted.slice(offset, offset + limit));
  },

  async listByTenant(tenantId) {
    return this.listByTenantId(tenantId);
  },

  async getById(tenantId, analysisId) {
    const analysis = (db.aiAnalyses || []).find((a) => a.id === analysisId && a.tenantId === tenantId);
    return clone(analysis || null);
  },

  async create(tenantIdOrData, maybeData) {
    const { tenantId, data } = normalizeCreateArgs(tenantIdOrData, maybeData);
    const now = new Date().toISOString();
    const analysis = {
      id: ensureId(data),
      tenantId: tenantId || data.tenantId,
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      ...data,
    };
    db.aiAnalyses = db.aiAnalyses || [];
    db.aiAnalyses.push(analysis);
    save();
    return clone(analysis);
  },

  async update(arg1, arg2, arg3) {
    const { tenantId, id, data } = normalizeUpdateArgs(arg1, arg2, arg3);
    const analysis = (db.aiAnalyses || []).find((a) => a.id === id && (!tenantId || a.tenantId === tenantId));
    if (!analysis) return null;
    Object.assign(analysis, data, { updatedAt: new Date().toISOString() });
    save();
    return clone(analysis);
  },

  async getLatestBySuspiciousEvent(suspiciousEventId) {
    const list = (db.aiAnalyses || []).filter((a) => a.suspiciousEventId === suspiciousEventId);
    const sorted = list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return clone(sorted[0] || null);
  },

  async deleteBySuspiciousEventIds(ids = []) {
    if (!ids.length) return 0;
    const set = new Set(ids);
    const before = (db.aiAnalyses || []).length;
    db.aiAnalyses = (db.aiAnalyses || []).filter((a) => !set.has(a.suspiciousEventId));
    save();
    return before - (db.aiAnalyses || []).length;
  },
};
