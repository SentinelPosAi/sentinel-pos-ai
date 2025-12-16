const { db, clone } = require('./base');

function ensureEvents() {
  db.suspiciousEvents = db.suspiciousEvents || [];
}

function matchesKey(event, key) {
  if (!event || !key) return false;
  const stills = event.stillFrameStorageKeys || [];
  return [event.clipStorageKey, event.thumbnailStorageKey, ...(stills || [])].includes(key);
}

module.exports = {
  async getById(id) {
    ensureEvents();
    const evt = db.suspiciousEvents.find((e) => e.id === id);
    return clone(evt || null);
  },
  async findByStorageKey(key) {
    ensureEvents();
    const evt = db.suspiciousEvents.find((e) => matchesKey(e, key));
    return clone(evt || null);
  },
};
