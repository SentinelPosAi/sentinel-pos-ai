const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async createLog(entry) {
    const now = new Date().toISOString();
    const record = {
      id: ensureId(entry),
      tenantId: entry.tenantId,
      actorUserId: entry.actorUserId || null,
      actorRole: entry.actorRole || null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      actionType: entry.actionType,
      previousValue: entry.previousValue || null,
      newValue: entry.newValue || null,
      ipAddress: entry.ipAddress || null,
      userAgent: entry.userAgent || null,
      createdAt: entry.createdAt || now,
    };
    db.incidentAuditLogs = db.incidentAuditLogs || [];
    db.incidentAuditLogs.push(record);
    save();
    return clone(record);
  },
};
