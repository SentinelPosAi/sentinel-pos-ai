const { buildRepos } = require('../repos');
const { logger } = require('../utils/logger');
const auditActions = require('./auditActions');

const MAX_METADATA_JSON_LENGTH = 4000;

function getRequestContext(req = {}) {
  const headers = req.headers || {};
  const forwarded = headers['x-forwarded-for'] || headers['X-Forwarded-For'];
  const ip = forwarded
    ? String(forwarded).split(',')[0].trim()
    : req.ip || req.connection?.remoteAddress || null;
  const userAgent = headers['user-agent'] || headers['User-Agent'] || null;
  return { ip, userAgent };
}

function sanitizeMetadata(metadata) {
  if (metadata === undefined) return null;
  try {
    const json = JSON.stringify(metadata);
    if (json.length > MAX_METADATA_JSON_LENGTH) {
      return {
        truncated: true,
        preview: json.slice(0, MAX_METADATA_JSON_LENGTH / 2),
      };
    }
    return metadata;
  } catch (_err) {
    return { note: 'unserializable_metadata' };
  }
}

async function logAuditEvent({
  tenantId = null,
  userId = null,
  action,
  entityType = null,
  entityId = null,
  ip = null,
  userAgent = null,
  metadata = null,
  repos = null,
} = {}) {
  if (!action) return null;
  const store = repos || buildRepos();
  const safeMetadata = sanitizeMetadata(metadata);
  const payload = {
    tenantId,
    userId,
    action,
    entityType,
    entityId,
    ip,
    userAgent,
    metadata: safeMetadata,
    meta: safeMetadata || {},
  };

  try {
    if (store?.auditLogs?.create) {
      return await store.auditLogs.create(payload);
    }
  } catch (err) {
    logger.warn('audit log repo create failed', { error: err?.message });
  }

  try {
    const { getPrisma } = require('../repos/pg/prisma'); // eslint-disable-line global-require
    const prisma = getPrisma();
    if (prisma?.auditLog) {
      const { meta, ...data } = payload;
      return await prisma.auditLog.create({ data });
    }
  } catch (err) {
    logger.warn('audit log prisma create failed', { error: err?.message });
  }

  return null;
}

async function logAuditEventFromRequest(req, details = {}) {
  const context = getRequestContext(req);
  return logAuditEvent({
    tenantId: details.tenantId ?? req.user?.tenantId ?? null,
    userId: details.userId ?? req.user?.id ?? null,
    action: details.action,
    entityType: details.entityType,
    entityId: details.entityId,
    metadata: details.metadata ?? details.meta,
    ip: details.ip ?? context.ip,
    userAgent: details.userAgent ?? context.userAgent,
    repos: details.repos || req.repos,
  });
}

async function logAccessAudit(req, details = {}) {
  try {
    await logAuditEventFromRequest(req, details);
  } catch (err) {
    logger.warn('access audit failed', { error: err?.message });
  }
}

module.exports = {
  logAuditEvent,
  logAuditEventFromRequest,
  logAccessAudit,
  getRequestContext,
  auditActions,
};
