const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async create(data) {
    const token = { ...data, id: ensureId(data), createdAt: data.createdAt || new Date().toISOString() };
    db.refreshTokens = db.refreshTokens || [];
    db.refreshTokens.push(token);
    save();
    return clone(token);
  },
  async find(tokenId) {
    return clone((db.refreshTokens || []).find((t) => t.id === tokenId || t.token === tokenId) || null);
  },
  async getByToken(token) {
    if (!token) return null;
    return clone((db.refreshTokens || []).find((t) => t.token === token || t.tokenHash === token) || null);
  },
  async update(id, updates) {
    const rec = (db.refreshTokens || []).find((t) => t.id === id);
    if (!rec) return null;
    Object.assign(rec, updates);
    save();
    return clone(rec);
  },
  async delete(tokenId) {
    const before = (db.refreshTokens || []).length;
    db.refreshTokens = (db.refreshTokens || []).filter((t) => t.id !== tokenId && t.token !== tokenId && t.tokenHash !== tokenId);
    save();
    return before !== db.refreshTokens.length;
  },
  async deleteByToken(token) {
    if (!token) return false;
    const before = (db.refreshTokens || []).length;
    db.refreshTokens = (db.refreshTokens || []).filter((t) => t.token !== token && t.tokenHash !== token && t.id !== token);
    save();
    return before !== (db.refreshTokens || []).length;
  },
  async deleteByUserId(userId) {
    const before = (db.refreshTokens || []).length;
    db.refreshTokens = (db.refreshTokens || []).filter((t) => t.userId !== userId);
    save();
    return before !== db.refreshTokens.length;
  },
};
