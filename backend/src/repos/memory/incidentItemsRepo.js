const { db, save, ensureId, clone } = require('./base');

function normalizeItem(folderId, tenantId, item = {}) {
  const now = new Date().toISOString();
  return {
    id: ensureId(item),
    tenantId,
    incidentFolderId: folderId || item.incidentFolderId,
    type: item.type || 'incident',
    confidencePercent: item.confidencePercent ?? null,
    riskLevel: item.riskLevel || 'LOW',
    startTimeSeconds: item.startTimeSeconds ?? null,
    endTimeSeconds: item.endTimeSeconds ?? null,
    aiReasoningSummary: item.aiReasoningSummary || null,
    status: item.status || 'NEW',
    isFlagged: item.isFlagged || false,
    flagNote: item.flagNote || null,
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now,
  };
}

module.exports = {
  async create(tenantId, folderId, data) {
    const record = normalizeItem(folderId, tenantId, data);
    db.incidentItems = db.incidentItems || [];
    db.incidentItems.push(record);
    save();
    return clone(record);
  },

  async createMany(tenantId, folderId, items = []) {
    const created = [];
    for (const item of items) {
      created.push(await this.create(tenantId, folderId, item));
    }
    return created;
  },

  async listByFolder(tenantId, folderId) {
    db.incidentItems = db.incidentItems || [];
    const filtered = db.incidentItems.filter((i) => i.incidentFolderId === folderId && (!tenantId || i.tenantId === tenantId));
    return clone(filtered.sort((a, b) => {
      const aStart = Number.isFinite(a.startTimeSeconds) ? a.startTimeSeconds : 0;
      const bStart = Number.isFinite(b.startTimeSeconds) ? b.startTimeSeconds : 0;
      return aStart - bStart;
    }));
  },

  async getByIdForTenant(id, tenantId) {
    db.incidentItems = db.incidentItems || [];
    const match = db.incidentItems.find((i) => i.id === id && (!tenantId || i.tenantId === tenantId));
    return clone(match);
  },

  async updateFlag(id, { tenantId = null, isFlagged = true, flagNote = null } = {}) {
    db.incidentItems = db.incidentItems || [];
    const idx = db.incidentItems.findIndex((i) => i.id === id && (!tenantId || i.tenantId === tenantId));
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated = {
      ...db.incidentItems[idx],
      isFlagged: Boolean(isFlagged),
      flagNote: flagNote || null,
      updatedAt: now,
    };
    db.incidentItems[idx] = updated;
    save();
    return clone(updated);
  },
};
