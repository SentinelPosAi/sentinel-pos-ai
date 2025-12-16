const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async listConfigs(tenantId) {
    return clone((db.whatsappConfigs || []).filter((c) => c.tenantId === tenantId));
  },
  async upsertConfig(data) {
    db.whatsappConfigs = db.whatsappConfigs || [];
    let cfg = db.whatsappConfigs.find((c) => c.tenantId === data.tenantId);
    if (!cfg) {
      cfg = { id: ensureId(data), ...data };
      db.whatsappConfigs.push(cfg);
    } else {
      Object.assign(cfg, data);
    }
    save();
    return clone(cfg);
  },
  async logMessage(data) {
    const msg = { ...data, id: ensureId(data), createdAt: data.createdAt || new Date().toISOString() };
    db.whatsappMessages = db.whatsappMessages || [];
    db.whatsappMessages.push(msg);
    save();
    return clone(msg);
  },
  async listMessagesByTenant(tenantId, { direction } = {}) {
    const items = (db.whatsappMessages || []).filter((m) => {
      if (tenantId && m.tenantId !== tenantId) return false;
      if (direction && m.direction !== direction) return false;
      return true;
    });
    return clone(items);
  },
  async updateStatusByWhatsappId(whatsappMessageId, status) {
    const existing = (db.whatsappMessages || []).find((m) => m.whatsappMessageId === whatsappMessageId);
    if (!existing) return null;
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
    save();
    return clone(existing);
  },
};
