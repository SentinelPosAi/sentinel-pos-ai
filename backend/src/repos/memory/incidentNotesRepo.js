const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listByIncidentId(incidentId, { tenantId = null } = {}) {
    return clone((db.incidentNotes || []).filter((n) => {
      if (incidentId && n.incidentId !== incidentId) return false;
      if (tenantId && n.tenantId !== tenantId) return false;
      return true;
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  },

  async create(tenantId, incidentId, data) {
    const now = new Date().toISOString();
    const record = {
      id: ensureId(data),
      tenantId,
      incidentId,
      userId: data.userId || null,
      text: data.text,
      createdAt: data.createdAt || now,
    };
    db.incidentNotes = db.incidentNotes || [];
    db.incidentNotes.push(record);
    save();
    return clone(record);
  },
};
