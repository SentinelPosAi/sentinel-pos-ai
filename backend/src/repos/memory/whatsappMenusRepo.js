const { db, save, ensureId, clone } = require('./base');

function ensureArrays() {
  db.whatsappMenus = db.whatsappMenus || [];
  db.whatsappMenuItems = db.whatsappMenuItems || [];
}

module.exports = {
  async listByTenantId(tenantId) {
    ensureArrays();
    return clone((db.whatsappMenus || []).filter((m) => m.tenantId === tenantId));
  },
  async getById(id) {
    ensureArrays();
    return clone((db.whatsappMenus || []).find((m) => m.id === id) || null);
  },
  async create(tenantId, data = {}) {
    ensureArrays();
    const now = new Date().toISOString();
    const menu = {
      ...data,
      id: ensureId(data),
      tenantId,
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
    };
    db.whatsappMenus.push(menu);
    save();
    return clone(menu);
  },
  async update(id, updates = {}) {
    ensureArrays();
    const menu = (db.whatsappMenus || []).find((m) => m.id === id);
    if (!menu) return null;
    Object.assign(menu, updates, { updatedAt: updates.updatedAt || new Date().toISOString() });
    save();
    return clone(menu);
  },
  async delete(id) {
    ensureArrays();
    const before = (db.whatsappMenus || []).length;
    db.whatsappMenus = (db.whatsappMenus || []).filter((m) => m.id !== id);
    db.whatsappMenuItems = (db.whatsappMenuItems || []).filter((item) => item.menuId !== id);
    save();
    return before !== (db.whatsappMenus || []).length;
  },
};
