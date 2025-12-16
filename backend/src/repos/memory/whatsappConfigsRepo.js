const { db, save, ensureId, clone } = require('./base');

function ensureArray() {
  db.whatsappConfigs = db.whatsappConfigs || [];
}

module.exports = {
  async getByTenantId(tenantId) {
    ensureArray();
    return clone((db.whatsappConfigs || []).find((c) => c.tenantId === tenantId) || null);
  },
  async upsertByTenantId(tenantId, data = {}) {
    ensureArray();
    let cfg = db.whatsappConfigs.find((c) => c.tenantId === tenantId);
    const now = new Date().toISOString();
    if (!cfg) {
      cfg = {
        id: ensureId(data),
        tenantId,
        createdAt: data.createdAt || now,
        updatedAt: data.updatedAt || now,
        ...data,
      };
      db.whatsappConfigs.push(cfg);
    } else {
      Object.assign(cfg, data, { tenantId, updatedAt: data.updatedAt || now });
    }
    save();
    return clone(cfg);
  },
  async listByTenantId(tenantId) {
    ensureArray();
    return clone((db.whatsappConfigs || []).filter((c) => c.tenantId === tenantId));
  },
  async getByPhoneNumberId(phoneNumberId) {
    ensureArray();
    return clone((db.whatsappConfigs || []).find((c) => c.phoneNumberId === phoneNumberId) || null);
  },
};
