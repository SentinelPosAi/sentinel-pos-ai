// Prisma model for refresh tokens is not defined yet; fall back to an in-memory collection to preserve behaviour.
const fallback = [];
const { v4: uuid } = require('uuid');

module.exports = {
  async create(data) {
    const rec = { ...data, id: data.id || uuid(), createdAt: data.createdAt || new Date().toISOString() };
    fallback.push(rec);
    return rec;
  },
  async getByToken(token) {
    if (!token) return null;
    return fallback.find((t) => t.token === token || t.tokenHash === token || t.id === token) || null;
  },
  async update(id, updates) {
    const rec = fallback.find((t) => t.id === id);
    if (!rec) return null;
    Object.assign(rec, updates);
    return rec;
  },
  async deleteByToken(token) {
    const before = fallback.length;
    for (let i = fallback.length - 1; i >= 0; i -= 1) {
      const t = fallback[i];
      if (t.token === token || t.tokenHash === token || t.id === token) {
        fallback.splice(i, 1);
      }
    }
    return before !== fallback.length;
  },
  async deleteByUserId(userId) {
    const before = fallback.length;
    for (let i = fallback.length - 1; i >= 0; i -= 1) {
      if (fallback[i].userId === userId) {
        fallback.splice(i, 1);
      }
    }
    return before !== fallback.length;
  },
};
