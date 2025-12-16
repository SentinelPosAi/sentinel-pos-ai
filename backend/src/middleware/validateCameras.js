const { logger } = require('../utils/logger');
const {
  validate,
  requiredString,
  optionalString,
  optionalNumber,
  optionalObject,
} = require('../utils/validation');

function respondValidation(res, req, errors, message = 'Invalid camera payload') {
  logger.warn('Camera validation failed', {
    tenantId: req.user?.tenantId || null,
    path: req.path,
    method: req.method,
    errors,
  });
  return res.status(400).json({
    error: 'VALIDATION_ERROR',
    message,
    details: errors,
  });
}

function validateCameraCreate(req, res, next) {
  const body = req.body || {};
  const schema = {
    locationId: (v) => requiredString(v, 'locationId'),
    name: (v) => (body.label ? null : requiredString(v, 'name')),
    label: (v) => optionalString(v, 'label'),
    rtspUrl: (v) => optionalString(v, 'rtspUrl'),
    streamUrl: (v) => optionalString(v, 'streamUrl'),
    ingestProtocol: (v) => optionalString(v, 'ingestProtocol'),
    status: (v) => optionalString(v, 'status'),
    preRollMs: (v) => optionalNumber(v, 'preRollMs'),
    postRollMs: (v) => optionalNumber(v, 'postRollMs'),
    registerId: (v) => optionalString(v, 'registerId'),
  };
  const errors = validate(schema, body);
  if (errors.length) return respondValidation(res, req, errors, 'Invalid camera payload');
  return next();
}

function validateCameraUpdate(req, res, next) {
  const body = req.body || {};
  const schema = {
    locationId: (v) => optionalString(v, 'locationId'),
    name: (v) => optionalString(v, 'name'),
    label: (v) => optionalString(v, 'label'),
    rtspUrl: (v) => optionalString(v, 'rtspUrl'),
    streamUrl: (v) => optionalString(v, 'streamUrl'),
    ingestKey: (v) => optionalString(v, 'ingestKey'),
    registerId: (v) => optionalString(v, 'registerId'),
    status: (v) => optionalString(v, 'status'),
    preRollMs: (v) => optionalNumber(v, 'preRollMs'),
    postRollMs: (v) => optionalNumber(v, 'postRollMs'),
  };
  const errors = validate(schema, body);
  if (errors.length) return respondValidation(res, req, errors, 'Invalid camera update payload');
  return next();
}

function validateCameraHeartbeat(req, res, next) {
  const body = req.body || {};
  const errors = [];
  if (body.status !== undefined && typeof body.status !== 'string') {
    errors.push('status must be a string');
  }
  if (body.lastSeenAt !== undefined && Number.isNaN(new Date(body.lastSeenAt).getTime())) {
    errors.push('lastSeenAt must be a valid date');
  }
  const metaErr = optionalObject(body.meta, 'meta');
  if (metaErr) errors.push(metaErr);
  if (errors.length) return respondValidation(res, req, errors, 'Invalid heartbeat payload');
  return next();
}

function validateCameraDetection(req, res, next) {
  const body = req.body || {};
  const errors = [];
  if (!body.timestamp) errors.push('timestamp is required');
  if (!body.type && !body.label) errors.push('type or label is required');
  if (body.timestamp && Number.isNaN(new Date(body.timestamp).getTime())) errors.push('timestamp is invalid');
  const confErr = optionalNumber(body.confidence ?? body.confidenceScore, 'confidence');
  if (confErr) errors.push(confErr);
  const payloadErr = optionalObject(body.payload || body.metadata, 'payload');
  if (payloadErr) errors.push(payloadErr);
  if (body.posEventId && typeof body.posEventId !== 'string') errors.push('posEventId must be a string');
  if (body.suspiciousEventId && typeof body.suspiciousEventId !== 'string') errors.push('suspiciousEventId must be a string');
  if (errors.length) return respondValidation(res, req, errors, 'Invalid camera detection payload');
  return next();
}

module.exports = {
  validateCameraCreate,
  validateCameraUpdate,
  validateCameraHeartbeat,
  validateCameraDetection,
};
