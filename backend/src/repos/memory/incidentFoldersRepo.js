const { db, save, ensureId, clone } = require('./base');

function ensureDefaults(folder = {}) {
  const now = new Date().toISOString();
  return {
    id: ensureId(folder),
    tenantId: folder.tenantId,
    clipId: folder.clipId,
    analysisRunId: folder.analysisRunId || null,
    thumbnailUrl: folder.thumbnailUrl || null,
    cameraId: folder.cameraId || null,
    cameraName: folder.cameraName || null,
    registerId: folder.registerId || null,
    registerName: folder.registerName || null,
    locationId: folder.locationId || null,
    locationName: folder.locationName || null,
    incidentCount: folder.incidentCount ?? 0,
    highestRiskLevel: folder.highestRiskLevel || null,
    behaviorSummary: Array.isArray(folder.behaviorSummary) ? folder.behaviorSummary : [],
    reviewStatus: folder.reviewStatus || 'NEW',
    isFlagged: folder.isFlagged || false,
    flagNote: folder.flagNote || null,
    flaggedAt: folder.flaggedAt || null,
    flaggedByUserId: folder.flaggedByUserId || null,
    deletedAt: folder.deletedAt || null,
    createdAt: folder.createdAt || now,
    updatedAt: folder.updatedAt || now,
  };
}

module.exports = {
  async create(tenantId, data) {
    const record = ensureDefaults({ ...data, tenantId });
    db.incidentFolders = db.incidentFolders || [];
    db.incidentFolders.push(record);
    save();
    return clone(record);
  },

  async listForTenant(tenantId, { flaggedOnly = false } = {}) {
    db.incidentFolders = db.incidentFolders || [];
    const items = db.incidentFolders.filter((f) => f.tenantId === tenantId && !f.deletedAt);
    const filtered = flaggedOnly ? items.filter((f) => f.isFlagged) : items;
    return clone(filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  },

  async getByIdForTenant(id, tenantId) {
    db.incidentFolders = db.incidentFolders || [];
    const match = db.incidentFolders.find((f) => f.id === id && (!tenantId || f.tenantId === tenantId) && !f.deletedAt);
    return clone(match);
  },

  async updateFlag(id, { tenantId = null, isFlagged = true, flagNote = null, flaggedByUserId = null } = {}) {
    db.incidentFolders = db.incidentFolders || [];
    const idx = db.incidentFolders.findIndex((f) => f.id === id && (!tenantId || f.tenantId === tenantId));
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated = {
      ...db.incidentFolders[idx],
      isFlagged: Boolean(isFlagged),
      flagNote: flagNote || null,
      flaggedByUserId: flaggedByUserId || null,
      flaggedAt: isFlagged ? (db.incidentFolders[idx].flaggedAt || now) : null,
      updatedAt: now,
    };
    db.incidentFolders[idx] = updated;
    save();
    return clone(updated);
  },

  async softDelete(id, { tenantId = null } = {}) {
    db.incidentFolders = db.incidentFolders || [];
    const idx = db.incidentFolders.findIndex((f) => f.id === id && (!tenantId || f.tenantId === tenantId));
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated = {
      ...db.incidentFolders[idx],
      deletedAt: now,
      updatedAt: now,
    };
    db.incidentFolders[idx] = updated;
    save();
    return clone(updated);
  },
};
