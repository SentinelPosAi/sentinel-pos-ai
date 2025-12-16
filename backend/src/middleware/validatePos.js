const { logger } = require('../utils/logger');
const { validate, requiredString, requiredNumber } = require('../utils/validation');

const EVENT_TYPES_REQUIRING_AMOUNT = ['sale', 'refund', 'void', 'SALE', 'REFUND', 'VOID'];

function validatePosEvent(req, res, next) {
  const body = req.body || {};
  const hasRegisterContext = Boolean(req.registerFromKey || req.headers['x-register-key']);
  const schema = {
    eventType: (v) => requiredString(v, 'eventType'),
    timestamp: (v) => requiredString(v, 'timestamp'),
    registerId: (v) => (hasRegisterContext ? null : requiredString(v, 'registerId')),
    amount: (v) => (EVENT_TYPES_REQUIRING_AMOUNT.includes(body.eventType)
      ? requiredNumber(v, 'amount')
      : null),
  };

  const errors = validate(schema, body);

  if (Array.isArray(body.items)) {
    body.items.forEach((item, idx) => {
      if (!item || typeof item !== 'object') {
        errors.push(`items[${idx}] must be an object`);
        return;
      }
      if (item.sku !== undefined && typeof item.sku !== 'string') {
        errors.push(`items[${idx}].sku must be a string`);
      }
      if (item.quantity !== undefined && (typeof item.quantity !== 'number' || Number.isNaN(item.quantity))) {
        errors.push(`items[${idx}].quantity must be a number`);
      }
      if (item.price !== undefined && (typeof item.price !== 'number' || Number.isNaN(item.price))) {
        errors.push(`items[${idx}].price must be a number`);
      }
    });
  }

  const ts = body.timestamp ? new Date(body.timestamp) : null;
  if (ts && Number.isNaN(ts.getTime())) {
    errors.push('timestamp must be a valid date');
  }

  if (errors.length) {
    logger.warn('POS ingest validation failed', {
      tenantId: req.user?.tenantId || null,
      path: req.path,
      method: req.method,
      errors,
    });
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid POS event payload',
      details: errors,
    });
  }

  return next();
}

module.exports = { validatePosEvent };
