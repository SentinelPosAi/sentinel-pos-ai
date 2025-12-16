const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async create(data) {
    const token = { ...data, id: ensureId(data), createdAt: data.createdAt || new Date().toISOString() };
    db.passwordResetTokens = db.passwordResetTokens || [];
    db.passwordResetTokens.push(token);
    save();
    return clone(token);
  },
  async find(tokenId) {
    return clone((db.passwordResetTokens || []).find((t) => t.id === tokenId || t.token === tokenId || t.tokenHash === tokenId) || null);
  },
  async getByToken(token) {
    if (!token) return null;
    return clone((db.passwordResetTokens || []).find((t) => t.token === token || t.tokenHash === token) || null);
  },
  async update(id, updates) {
    const rec = (db.passwordResetTokens || []).find((t) => t.id === id);
    if (!rec) return null;
    Object.assign(rec, updates);
    save();
    return clone(rec);
  },
  async delete(tokenId) {
    const before = (db.passwordResetTokens || []).length;
    db.passwordResetTokens = (db.passwordResetTokens || []).filter((t) => t.id !== tokenId && t.token !== tokenId && t.tokenHash !== tokenId);
    save();
    return before !== db.passwordResetTokens.length;
  },
  async deleteByToken(token) {
    if (!token) return false;
    const before = (db.passwordResetTokens || []).length;
    db.passwordResetTokens = (db.passwordResetTokens || []).filter((t) => t.token !== token && t.tokenHash !== token && t.id !== token);
    save();
    return before !== (db.passwordResetTokens || []).length;
  },
  async deleteByUserId(userId) {
    const before = (db.passwordResetTokens || []).length;
    db.passwordResetTokens = (db.passwordResetTokens || []).filter((t) => t.userId !== userId);
    save();
    return before !== db.passwordResetTokens.length;
  },
};
