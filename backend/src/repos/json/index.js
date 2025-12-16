const { v4: uuid } = require('uuid');
const { db, save } = require('../../data/store');

function createJsonRepos({ dualWrite = false, pgRepos = null } = {}) {
  const tenantRepo = {
    async create(tenant) {
      const record = { id: uuid(), ...tenant, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      db.tenants.push(record);
      save();
      if (dualWrite && pgRepos?.tenants?.create) await pgRepos.tenants.create(record);
      return record;
    },
    async findById(id) {
      return db.tenants.find((t) => t.id === id) || null;
    },
    async list() {
      return db.tenants;
    },
  };

  const eventsRepo = {
    async addPosEvent(event) {
      const record = { id: uuid(), ...event };
      db.posEvents.push(record);
      save();
      if (dualWrite && pgRepos?.events?.addPosEvent) await pgRepos.events.addPosEvent(record);
      return record;
    },
    async addSuspiciousEvent(event) {
      const record = { id: uuid(), ...event };
      db.suspiciousEvents.push(record);
      save();
      if (dualWrite && pgRepos?.events?.addSuspiciousEvent) await pgRepos.events.addSuspiciousEvent(record);
      return record;
    },
    async listSuspiciousEvents(tenantId, filters = {}) {
      const { status, type, registerId, from, to } = filters;
      return db.suspiciousEvents
        .filter((e) => e.tenantId === tenantId)
        .filter((e) => {
          if (status && e.status !== status) return false;
          if (type && e.type !== type) return false;
          if (registerId && e.registerId !== registerId) return false;
          if (from && new Date(e.timestamp) < new Date(from)) return false;
          if (to && new Date(e.timestamp) > new Date(to)) return false;
          return true;
        });
    },
  };

  const alertRepo = {
    async listByTenant(tenantId) {
      return db.alertRules.filter((r) => r.tenantId === tenantId);
    },
    async create(rule) {
      const record = { id: uuid(), ...rule, createdAt: new Date().toISOString() };
      db.alertRules.push(record);
      save();
      if (dualWrite && pgRepos?.alerts?.create) await pgRepos.alerts.create(record);
      return record;
    },
    async update(id, updates) {
      const rule = db.alertRules.find((r) => r.id === id);
      if (!rule) return null;
      Object.assign(rule, updates);
      save();
      if (dualWrite && pgRepos?.alerts?.update) await pgRepos.alerts.update(id, updates);
      return rule;
    },
  };

  const notificationsRepo = {
    async enqueueNotificationJob(job) {
      const record = { id: uuid(), status: 'pending', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...job };
      db.notificationJobs = db.notificationJobs || [];
      db.notificationJobs.push(record);
      save();
      if (dualWrite && pgRepos?.notifications?.enqueueNotificationJob) await pgRepos.notifications.enqueueNotificationJob(record);
      return record;
    },
    async getPendingNotificationJobs(limit = 50) {
      const jobs = (db.notificationJobs || []).filter((j) => j.status === 'pending').slice(0, limit);
      return jobs;
    },
    async updateNotificationJobStatus(id, status, error) {
      db.notificationJobs = db.notificationJobs || [];
      const job = db.notificationJobs.find((j) => j.id === id);
      if (job) {
        job.status = status;
        if (error) job.error = error;
        job.updatedAt = new Date().toISOString();
        save();
      }
      if (dualWrite && pgRepos?.notifications?.updateNotificationJobStatus) {
        await pgRepos.notifications.updateNotificationJobStatus(id, status, error);
      }
    },
    async getUsage(tenantId, date) {
      db.notificationUsage = db.notificationUsage || [];
      return db.notificationUsage.find((u) => u.tenantId === tenantId && u.date === date) || null;
    },
    async incrementUsage(tenantId, date, { instant = 0, digest = 0 }) {
      db.notificationUsage = db.notificationUsage || [];
      let entry = db.notificationUsage.find((u) => u.tenantId === tenantId && u.date === date);
      if (!entry) {
        entry = { id: uuid(), tenantId, date, instantCount: 0, digestCount: 0, updatedAt: new Date().toISOString() };
        db.notificationUsage.push(entry);
      }
      entry.instantCount += instant;
      entry.digestCount += digest;
      entry.updatedAt = new Date().toISOString();
      save();
      if (dualWrite && pgRepos?.notifications?.incrementUsage) {
        await pgRepos.notifications.incrementUsage(tenantId, date, { instant, digest });
      }
      return entry;
    },
  };

  return {
    tenants: tenantRepo,
    events: eventsRepo,
    alerts: alertRepo,
    notifications: notificationsRepo,
  };
}

module.exports = { createJsonRepos };
