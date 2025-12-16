const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { ok } = require('../utils/apiResponse');

const router = express.Router();

router.get('/ai', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  const { tenantId, limit = 100, offset = 0, tool } = req.query;
  const lim = Math.min(200, Math.max(1, Number(limit) || 50));
  const off = Math.max(0, Number(offset) || 0);
  try {
    const repo = req.repos.aiLogs;
    const logs = tenantId
      ? await repo.listByTenantId(tenantId, { tool })
      : await repo.listAll({ tool });
    const paged = logs.slice(off, off + lim);
    return ok(res, {
      total: logs.length,
      items: paged,
      pagination: { offset: off, limit: lim },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/audit', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const {
      tenantId, action, limit = 100, offset = 0, since, until,
    } = req.query;
    const logs = await req.repos.auditLogs.listAll({
      tenantId: tenantId || undefined,
      action: action || undefined,
      limit: Number(limit),
      offset: Number(offset),
      since,
      until,
    });
    return ok(res, { total: logs.length, items: logs });
  } catch (err) {
    return next(err);
  }
});

router.get('/notifications', requireAuth, requireRole('super_admin'), async (req, res, next) => {
  try {
    const {
      tenantId, channel, result, limit = 200, offset = 0, since, until,
    } = req.query;
    const logs = await req.repos.notificationLogs.listAll({
      tenantId: tenantId || undefined,
      channel: channel || undefined,
      result: result || undefined,
      limit: Number(limit),
      offset: Number(offset),
      since,
      until,
    });
    return ok(res, { total: logs.length, items: logs });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
