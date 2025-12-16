const { db, clone } = require('./base');
const { logger } = require('../../utils/logger');

module.exports = {
  async getAll() {
    return clone(db.metrics || {});
  },
  async recordClipProcessing(entry) {
    db.metrics = db.metrics || {};
    db.metrics.clipProcessing = db.metrics.clipProcessing || [];
    db.metrics.clipProcessing.push({ ...entry, id: entry.id || entry.suspiciousEventId || entry.analysisId || Date.now() });
    // persist via base.save to keep metrics across process restarts when using memory driver
    require('./base').save();
  },
  getHealth() {
    return { mode: db.metrics ? 'store' : 'memory', lastError: null };
  },
};
