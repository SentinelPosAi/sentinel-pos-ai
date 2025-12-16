const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { v4: uuid } = require('uuid');
const { db, save } = require('../data/store');
const config = require('../config');
const { logger } = require('../utils/logger');
const { getPrisma } = require('../repos/pg/prisma');
const { hasPermission } = require('../auth/permissions');

const JWT_SECRET = config.jwtSecret || 'sentinel_secret';
const ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const REFRESH_TOKEN_DAYS = parseInt(process.env.REFRESH_TOKEN_DAYS || '7', 10);
const REFRESH_TOKEN_COOKIE = 'refreshToken';
const AUTH_ERRORS = {
  MISSING: 'AUTH_TOKEN_MISSING',
  INVALID: 'AUTH_TOKEN_INVALID',
  EXPIRED: 'AUTH_TOKEN_EXPIRED',
  FORBIDDEN: 'AUTH_FORBIDDEN',
};

function resolveRole(user = {}) {
  const role = user.role || (user.tenantId ? 'business_user' : 'super_admin');
  return {
    role,
    isSuperAdmin: role === 'super_admin',
    tenantId: user.tenantId || null,
  };
}

function createToken(user) {
  const { role, isSuperAdmin, tenantId } = resolveRole(user);
  return jwt.sign(
    { id: user.id, role, isSuperAdmin, tenantId },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN },
  );
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createRefreshToken(user, meta = {}) {
  const token = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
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
  if (!Array.isArray(db.refreshTokens)) {
    db.refreshTokens = [];
  }
  db.refreshTokens.push(record);
  save();
  return { token, record };
}

function verifyRefreshToken(token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const record = (db.refreshTokens || []).find((rt) => rt.tokenHash === tokenHash);
  if (!record) return null;
  if (record.revokedAt) return null;
  if (new Date(record.expiresAt).getTime() < Date.now()) return null;
  const user = db.users.find((u) => u.id === record.userId);
  if (!user) return null;
  const roleInfo = resolveRole(user);
  return { user: { ...user, ...roleInfo }, record };
}

function revokeRefreshToken(record, reason = 'revoked') {
  if (!record) return;
  record.revokedAt = new Date().toISOString();
  record.revokedReason = reason;
  save();
}

function revokeUserRefreshTokens(userId, reason = 'revoked') {
  if (!Array.isArray(db.refreshTokens)) return;
  const now = new Date().toISOString();
  let changed = false;
  db.refreshTokens.forEach((rt) => {
    if (rt.userId === userId && !rt.revokedAt) {
      rt.revokedAt = now;
      rt.revokedReason = reason;
      changed = true;
    }
  });
  if (changed) save();
}

function rotateRefreshToken(record, user, meta = {}) {
  if (!record) return null;
  revokeRefreshToken(record, 'rotated');
  const { token, record: newRecord } = createRefreshToken(user, meta);
  record.replacedByTokenId = newRecord.id;
  save();
  return { token, record: newRecord };
}

function setRefreshTokenCookie(res, token, expiresAt) {
  if (!token || !res || typeof res.cookie !== 'function') return;
  const expireDate = expiresAt ? new Date(expiresAt) : new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
  const isProduction = process.env.NODE_ENV === 'production';
  res.cookie(REFRESH_TOKEN_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    expires: expireDate,
    path: '/api',
  });
}

function clearRefreshTokenCookie(res) {
  if (!res || typeof res.clearCookie !== 'function') return;
  res.clearCookie(REFRESH_TOKEN_COOKIE, { path: '/api' });
}

function getTokenFromReq(req, { allowQuery = false } = {}) {
  const header = req.headers.authorization || '';
  const tokenFromHeader = header.startsWith('Bearer ') ? header.slice(7) : null;
  const tokenFromCookie = req.cookies?.accessToken
    || req.cookies?.token
    || req.cookies?.auth_token
    || req.cookies?.jwt
    || null;
  const tokenFromQuery = allowQuery ? (req.query?.token || null) : null;
  return tokenFromHeader || tokenFromCookie || tokenFromQuery;
}

function authError(res, { code, message, status = 401 }) {
  return res.status(status).json({
    success: false,
    error: { code, message },
  });
}

async function optionalAuth(req, res, next) {
  const token = getTokenFromReq(req, { allowQuery: process.env.NODE_ENV !== 'production' });
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await findUserById(decoded.id, req.repos);
    if (user) {
      const roleInfo = resolveRole(user);
      req.user = { ...user, ...roleInfo };
    }
  } catch (_err) {
    // ignore and continue unauthenticated
  }
  return next();
}

async function findUserById(id, repos) {
  // 1) In-memory (legacy)
  const memoryUser = (db.users || []).find((u) => u.id === id);
  if (memoryUser) return memoryUser;

  // 2) Repo-backed (Postgres)
  if (repos?.users?.getById) {
    try {
      const user = await repos.users.getById(id);
      if (user) return user;
    } catch (err) {
      logger.warn('Auth repo lookup failed', { userId: id, error: err?.message });
    }
  }

  // 3) Direct Prisma fallback
  try {
    const prisma = getPrisma();
    const user = await prisma.user.findUnique({ where: { id } });
    if (user) return user;
  } catch (err) {
    logger.warn('Auth prisma lookup failed', { userId: id, error: err?.message });
  }
  return null;
}

async function requireAuth(req, res, next) {
  const token = getTokenFromReq(req, { allowQuery: process.env.NODE_ENV !== 'production' });
  if (!token) {
    logger.warn('Auth token missing', { path: req.path, method: req.method });
    return authError(res, {
      code: AUTH_ERRORS.MISSING,
      message: 'Authorization token is required',
      status: 401,
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await findUserById(decoded.id, req.repos);
    if (!user) {
      return authError(res, {
        code: AUTH_ERRORS.INVALID,
        message: 'User not found for token',
        status: 401,
      });
    }
    const roleInfo = resolveRole(user);
    req.user = { ...user, ...roleInfo };
    next();
  } catch (err) {
    logger.warn('Auth token invalid', {
      path: req.path,
      method: req.method,
      reason: err?.name || 'INVALID',
    });
    if (err.name === 'TokenExpiredError') {
      return authError(res, {
        code: AUTH_ERRORS.EXPIRED,
        message: 'Your session has expired. Please log in again.',
        status: 401,
      });
    }
    return authError(res, {
      code: AUTH_ERRORS.INVALID,
      message: 'Invalid authorization token',
      status: 401,
    });
  }
}

function requireRole(roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return (req, res, next) => {
    if (!req.user) {
      return authError(res, {
        code: AUTH_ERRORS.MISSING,
        message: 'Authorization required',
        status: 401,
      });
    }
    if (!allowed.includes(req.user.role)) {
      return authError(res, {
        code: AUTH_ERRORS.FORBIDDEN,
        message: 'You are not permitted to perform this action',
        status: 403,
      });
    }
    next();
  };
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return authError(res, {
        code: AUTH_ERRORS.MISSING,
        message: 'Authorization required',
        status: 401,
      });
    }
    const allowed = hasPermission(req.user.role, permission);
    if (!allowed) {
      return authError(res, {
        code: AUTH_ERRORS.FORBIDDEN,
        message: 'You are not permitted to perform this action',
        status: 403,
      });
    }
    next();
  };
}

module.exports = {
  createToken,
  requireAuth,
  requireRole,
  resolveRole,
  createRefreshToken,
  verifyRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeUserRefreshTokens,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
  requirePermission,
  REFRESH_TOKEN_COOKIE,
  ACCESS_TOKEN_EXPIRES_IN,
  REFRESH_TOKEN_DAYS,
  JWT_SECRET,
  AUTH_ERRORS,
  authError,
  optionalAuth,
};
