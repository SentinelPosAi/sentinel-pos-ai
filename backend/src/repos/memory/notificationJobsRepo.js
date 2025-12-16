const { db, save, ensureId, clone } = require('./base');

module.exports = {
  async enqueue(job) {
    const now = new Date().toISOString();
    const record = { id: ensureId(job), status: 'pending', createdAt: now, updatedAt: now, ...job };
    db.notificationJobs = db.notificationJobs || [];
    db.notificationJobs.push(record);
    save();
    return clone(record);
  },
  async listPending(limit = 50) {
    return clone((db.notificationJobs || []).filter((j) => j.status === 'pending').slice(0, limit));
  },
  async updateStatus(id, status, error = null) {
    const job = (db.notificationJobs || []).find((j) => j.id === id);
    if (!job) return null;
    job.status = status;
    job.error = error;
    job.updatedAt = new Date().toISOString();
    save();
    return clone(job);
  },
};
