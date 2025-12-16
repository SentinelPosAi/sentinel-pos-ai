const { logger } = require('../utils/logger');
const { validate, requiredString, optionalString } = require('../utils/validation');

const ALLOWED_SOURCE_TYPES = ['POS_EVENT', 'CAMERA_DETECTION', 'MANUAL', 'pos_event', 'camera_detection', 'manual'];

function validateTriggerIncident(req, res, next) {
  const body = req.body || {};
  const schema = {
    sourceType: (v) => requiredString(v, 'sourceType'),
    sourceId: (v) => requiredString(v, 'sourceId'),
    videoUrl: (v) => optionalString(v, 'videoUrl'),
  };
  const errors = validate(schema, body);
  if (body.sourceType && !ALLOWED_SOURCE_TYPES.includes(body.sourceType)) {
    errors.push(`sourceType must be one of: ${ALLOWED_SOURCE_TYPES.join(', ')}`);
  }
  if (errors.length) {
    logger.warn('Incident trigger validation failed', {
      tenantId: req.user?.tenantId || null,
      path: req.path,
      method: req.method,
      errors,
    });
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid incident trigger payload',
      details: errors,
    });
  }
  return next();
}

module.exports = { validateTriggerIncident };
