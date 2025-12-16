const { v4: uuid } = require('uuid');
const { buildRepos } = require('../repos');

const repos = buildRepos();

async function logAudit(action, { tenantId = null, userId = null, meta = {} } = {}) {
  try {
    const payload = {
      id: uuid(),
      action,
      tenantId,
      userId,
      meta,
      createdAt: new Date().toISOString(),
    };
    if (repos.auditLogs?.create) {
      await repos.auditLogs.create(payload);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[audit] log failed', err);
  }
}

module.exports = { logAudit };
