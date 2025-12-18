const { logger } = require('./logger');

const OWNER_ROLE = 'OWNER';

/**
 * Ensure each tenant has at least one OWNER role.
 * Only assigns OWNER when:
 *  - No existing OWNER for tenant
 *  - Candidate user has empty/legacy role (null/undefined/''/'business_user')
 * Never overwrites existing non-empty roles.
 */
async function ensureTenantHasOwner(repos) {
  if (!repos?.tenants || !repos?.users?.listByTenant || !repos?.users?.update) return;
  try {
    const tenants = await repos.tenants.list();
    for (const tenant of tenants) {
      const users = await repos.users.listByTenant(tenant.id);
      const hasOwner = users.some((u) => String(u.role || '').toUpperCase() === OWNER_ROLE);
      if (hasOwner) continue;
      const sorted = users
        .filter((u) => u && u.id)
        .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
      const candidate = sorted[0];
      if (!candidate) continue;
      const roleVal = (candidate.role || '').trim().toLowerCase();
      const isUnassigned = !roleVal || roleVal === 'business_user';
      if (!isUnassigned) continue;
      await repos.users.update(candidate.id, { role: OWNER_ROLE });
      logger.info('[role-repair] assigned OWNER', { tenantId: tenant.id, userId: candidate.id });
    }
  } catch (err) {
    logger.warn('[role-repair] failed', { error: err?.message || err });
  }
}

module.exports = { ensureTenantHasOwner };
