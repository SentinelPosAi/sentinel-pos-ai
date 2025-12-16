const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { v4: uuid } = require('uuid');
const {
  createToken,
  requireAuth,
  resolveRole,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
  REFRESH_TOKEN_COOKIE,
  authError,
} = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { logAudit } = require('../utils/audit');
const { getPlanForTenant, createTrialSubscriptionForTenant } = require('../utils/tenantPlans');
const { logger } = require('../utils/logger');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many login attempts. Please try again later.',
  code: 'RATE_LIMIT_EXCEEDED',
});

const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many password reset requests. Please try again later.',
  code: 'RATE_LIMIT_EXCEEDED',
});

function serializeUser(user) {
  const { role, isSuperAdmin, tenantId } = resolveRole(user);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role,
    isSuperAdmin,
    tenantId,
  };
}

function extractRefreshToken(req) {
  if (req.body?.refreshToken) return req.body.refreshToken;
  if (req.query?.refreshToken) return req.query.refreshToken;
  if (req.headers['x-refresh-token']) return req.headers['x-refresh-token'];
  if (req.cookies && req.cookies[REFRESH_TOKEN_COOKIE]) return req.cookies[REFRESH_TOKEN_COOKIE];
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(';').map((c) => c.trim());
    const match = cookies.find((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=`));
    if (match) {
      return decodeURIComponent(match.split('=').slice(1).join('='));
    }
  }
  return null;
}

async function findTenantForUser(repos, safeUser) {
  if (!safeUser.tenantId) return null;
  return repos.tenants.getById(safeUser.tenantId);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createRefreshTokenRecord(repos, user, meta = {}) {
  const token = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (parseInt(process.env.REFRESH_TOKEN_DAYS || '7', 10) * 24 * 60 * 60 * 1000));
  const record = {
    id: uuid(),
    userId: user.id,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
    revokedAt: null,
    revokedReason: null,
    replacedByTokenId: null,
    meta: {
      userAgent: meta.userAgent || null,
      ip: meta.ip || null,
    },
  };
  await repos.refreshTokens.create(record);
  return { token, record };
}

async function verifyRefreshToken(repos, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const record = await repos.refreshTokens.getByToken(tokenHash);
  if (!record) return null;
  if (record.revokedAt) return null;
  if (new Date(record.expiresAt).getTime() < Date.now()) return null;
  const user = await repos.users.getById(record.userId);
  if (!user) return null;
  const roleInfo = resolveRole(user);
  return { user: { ...user, ...roleInfo }, record };
}

async function revokeRefreshToken(repos, record, reason = 'revoked') {
  if (!record) return;
  await repos.refreshTokens.update(record.id, { revokedAt: new Date().toISOString(), revokedReason: reason });
}

async function revokeUserRefreshTokens(repos, userId, reason = 'revoked') {
  await repos.refreshTokens.deleteByUserId(userId);
}

async function rotateRefreshToken(repos, record, user, meta = {}) {
  if (!record) return null;
  await revokeRefreshToken(repos, record, 'rotated');
  const { token, record: newRecord } = await createRefreshTokenRecord(repos, user, meta);
  await repos.refreshTokens.update(record.id, { replacedByTokenId: newRecord.id });
  return { token, record: newRecord };
}

async function getCapabilitiesForTenantViaRepos(repos, tenantId) {
  const { capabilities } = await getPlanForTenant(tenantId, { repos });
  return capabilities;
}

async function getUserQuotaMessage(repos, tenantId) {
  if (!tenantId) return null;
  const capabilities = await getCapabilitiesForTenantViaRepos(repos, tenantId);
  const maxUsers = Number.isFinite(Number(capabilities.maxUsers)) ? Number(capabilities.maxUsers) : Infinity;
  const existingUsers = (await repos.users.listByTenant(tenantId)).length;
  if (existingUsers >= maxUsers) {
    return `Your current plan allows up to ${maxUsers} user(s). Please upgrade your plan to add more users.`;
  }
  return null;
}

async function issueAuthTokens(req, res, user) {
  const { refreshTokens, tenants } = req.repos;
  const token = createToken(user);
  const { token: refreshToken, record } = await createRefreshTokenRecord(
    { refreshTokens },
    user,
    { userAgent: req.get('user-agent') || null, ip: req.ip },
  );
  setRefreshTokenCookie(res, refreshToken, record.expiresAt);
  res.cookie('accessToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 1000 * 60 * 60 * 8,
    path: '/api',
  });
  const safeUser = serializeUser(user);
  const tenant = safeUser.tenantId ? await tenants.getById(safeUser.tenantId) : null;
  let plan = null;
  let subscription = null;
  let capabilities = null;
  if (safeUser.tenantId) {
    const planContext = await getPlanForTenant(safeUser.tenantId, { repos: req.repos });
    plan = planContext.plan ? { ...planContext.plan, capabilities: planContext.capabilities } : null;
    subscription = planContext.subscription;
    capabilities = planContext.capabilities;
    if (tenant && !tenant.planId && plan?.id) {
      try {
        await tenants.update(tenant.id, { planId: plan.id, status: subscription?.status || tenant.status || 'trialing' });
      } catch (err) {
        logger.warn('Unable to backfill tenant planId', { tenantId: tenant.id, error: err.message });
      }
    }
  }
  if (!capabilities) {
    capabilities = await getCapabilitiesForTenantViaRepos(req.repos, safeUser.tenantId || null);
  }
  return { token, refreshToken, user: safeUser, tenant, subscription, plan, capabilities };
}

router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, businessName } = req.body || {};
    if (!name || !email || !password || !businessName) {
      return res.status(400).json({ message: 'Name, email, password, and business name are required' });
    }
    const { users, tenants } = req.repos;
    const exists = await users.getByEmail(email);
    if (exists) {
      return res.status(400).json({ message: 'Email already registered' });
    }
    const now = new Date().toISOString();
    const tenantId = uuid();
    const userId = uuid();

    await tenants.create({
      id: tenantId,
      name: businessName,
      contactEmail: email,
      planId: null,
      status: 'trialing',
      createdAt: now,
      updatedAt: now,
    });

    let subscription = null;
    try {
      subscription = await createTrialSubscriptionForTenant(tenantId, { repos: req.repos });
      if (subscription?.planId) {
        await tenants.update(tenantId, {
          planId: subscription.planId,
          status: subscription.status || 'trialing',
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      logger.error('Unable to create trial subscription', { tenantId, error: err.message });
      return res.status(500).json({ message: 'Trial plan is not configured. Please contact support.' });
    }

    const quotaMessage = await getUserQuotaMessage(req.repos, tenantId);
    if (quotaMessage) {
      return res.status(400).json({ message: quotaMessage });
    }

    const user = await users.create({
      id: userId,
      name,
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'business_user',
      tenantId,
      createdAt: now,
      updatedAt: now,
    });

    // eslint-disable-next-line no-console
    console.log('[auth] registered user', email, 'tenant', tenantId);

    await logAudit('user.register', { tenantId, userId: user.id, meta: { email } });
    const payload = await issueAuthTokens(req, res, user);
    return res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await req.repos.users.getByEmail(email);
    if (!user) {
      logger.warn('Auth login failed - user not found', { email, ip: req.ip });
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    const valid = bcrypt.compareSync(password, user.passwordHash);
    if (!valid) {
      logger.warn('Auth login failed - bad password', { email, ip: req.ip });
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    const now = new Date().toISOString();
    await req.repos.users.update(user.id, { lastLogin: now });
    logger.info('Auth login success', { userId: user.id, tenantId: user.tenantId || null, ip: req.ip });
    const safeUser = serializeUser({ ...user, lastLogin: now });
    await logAudit('user.login', { tenantId: user.tenantId || null, userId: user.id, meta: { email } });
    const { token, refreshToken, tenant, capabilities, plan, subscription } = await issueAuthTokens(req, res, { ...user, lastLogin: now });
    return res.json({ token, refreshToken, user: safeUser, tenant, subscription, plan, capabilities });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { user } = req;
    const safeUser = serializeUser(user);
    const tenant = await findTenantForUser(req.repos, safeUser);
    const planContext = await getPlanForTenant(safeUser.tenantId || null, { repos: req.repos });
    return res.json({
      user: safeUser,
      tenant,
      subscription: planContext.subscription,
      plan: planContext.plan ? { ...planContext.plan, capabilities: planContext.capabilities } : null,
      capabilities: planContext.capabilities,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const incoming = extractRefreshToken(req);
    if (!incoming) {
      return authError(res, { code: 'MISSING_REFRESH_TOKEN', message: 'Refresh token required', status: 401 });
    }
    const verified = await verifyRefreshToken(req.repos, incoming);
    if (!verified) {
      clearRefreshTokenCookie(res);
      return authError(res, { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired refresh token', status: 401 });
    }
    const { user, record } = verified;
    const rotated = await rotateRefreshToken(req.repos, record, user, {
      userAgent: req.get('user-agent') || null,
      ip: req.ip,
    });
    const refreshToken = rotated?.token || incoming;
    const refreshRecord = rotated?.record || record;
    setRefreshTokenCookie(res, refreshToken, refreshRecord.expiresAt);
    const safeUser = serializeUser(user);
    const tenant = await findTenantForUser(req.repos, safeUser);
    const token = createToken(user);
    const { capabilities, plan, subscription } = await getPlanForTenant(safeUser.tenantId || null, { repos: req.repos });
    await logAudit('user.token.refreshed', { tenantId: safeUser.tenantId || null, userId: user.id });
    return res.json({ token, refreshToken, user: safeUser, tenant, subscription, plan, capabilities });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const incoming = extractRefreshToken(req);
    if (incoming) {
      const verified = await verifyRefreshToken(req.repos, incoming);
      if (verified?.record) {
        await revokeRefreshToken(req.repos, verified.record, 'logout');
        await logAudit('user.logout', { tenantId: verified.user.tenantId || null, userId: verified.user.id });
      }
    }
    res.clearCookie('accessToken', { path: '/api' });
    clearRefreshTokenCookie(res);
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/request-password-reset', passwordResetLimiter, async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }
    const user = await req.repos.users.getByEmail(String(email).toLowerCase());
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 60 * 60 * 1000);
      const record = {
        id: uuid(),
        userId: user.id,
        tokenHash,
        expiresAt: expiresAt.toISOString(),
        usedAt: null,
        createdAt: now.toISOString(),
        meta: { userAgent: req.get('user-agent') || null, ip: req.ip },
      };
      await req.repos.passwordResetTokens.create(record);
      // eslint-disable-next-line no-console
      console.log('[auth] password reset requested for', user.email, process.env.NODE_ENV === 'production' ? '' : `(token: ${token})`);
      await logAudit('user.password.reset.request', { userId: user.id, tenantId: user.tenantId || null });
    }
    return res.json({ success: true, message: 'If an account with that email exists, we have sent a reset link.' });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', passwordResetLimiter, async (req, res, next) => {
  try {
    const { token, newPassword } = req.body || {};
    if (!token || !newPassword) {
      return res.status(400).json({ message: 'token and newPassword are required' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }
    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const record = await req.repos.passwordResetTokens.getByToken(tokenHash);
    if (!record) {
      return res.status(400).json({ success: false, error: { code: 'PASSWORD_RESET_INVALID', message: 'Reset token is invalid or expired' } });
    }
    if (record.usedAt) {
      return res.status(400).json({ success: false, error: { code: 'PASSWORD_RESET_USED', message: 'Reset token has already been used' } });
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ success: false, error: { code: 'PASSWORD_RESET_EXPIRED', message: 'Reset token has expired' } });
    }
    const user = await req.repos.users.getById(record.userId);
    if (!user) {
      return res.status(400).json({ success: false, error: { code: 'PASSWORD_RESET_INVALID', message: 'Reset token is invalid or expired' } });
    }
    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await req.repos.users.update(user.id, { passwordHash, updatedAt: new Date().toISOString() });
    await req.repos.passwordResetTokens.update(record.id, { usedAt: new Date().toISOString() });
    await revokeUserRefreshTokens(req.repos, user.id, 'password_reset');
    await logAudit('user.password.reset.complete', { userId: user.id, tenantId: user.tenantId || null });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
