const { getPrisma } = require('./prisma');

module.exports = {
  async enqueue(job) {
    return getPrisma().notificationJob.create({ data: job });
  },
  async listPending(limit = 50) {
    return getPrisma().notificationJob.findMany({ where: { status: 'pending' }, take: limit, orderBy: { createdAt: 'asc' } });
  },
  async updateStatus(id, status, error = null) {
    return getPrisma().notificationJob.update({ where: { id }, data: { status, error } });
  },
};
