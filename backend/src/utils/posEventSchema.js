const allowedTypes = new Set(['sale', 'refund', 'void', 'no_sale', 'drawer_open', 'discount', 'price_override', 'login', 'logout', 'no-sale']);

function normalizeEventType(eventType) {
  if (!eventType) return null;
  const normalized = String(eventType).toLowerCase().replace('-', '_');
  if (allowedTypes.has(normalized)) return normalized;
  return null;
}

function validatePosEvent(raw = {}) {
  const errors = [];
  const eventType = normalizeEventType(raw.eventType);
  if (!eventType) {
    errors.push('eventType is required and must be one of SALE, REFUND, VOID, NO_SALE, DRAWER_OPEN, DISCOUNT, PRICE_OVERRIDE, LOGIN, LOGOUT');
  }
  const needsAmount = ['sale', 'refund', 'void'].includes(eventType);
  const amount = raw.amount !== undefined && raw.amount !== null ? Number(raw.amount) : null;
  if (needsAmount && (amount === null || Number.isNaN(amount))) {
    errors.push('amount is required for this eventType');
  }
  const timestamp = raw.timestamp || raw.occurredAt || raw.createdAt || raw.eventTime || null;
  let parsedTs = null;
  if (timestamp) {
    const ts = new Date(timestamp);
    if (Number.isNaN(ts.getTime())) {
      errors.push('timestamp is invalid');
    } else {
      parsedTs = ts.toISOString();
    }
  } else {
    parsedTs = new Date().toISOString();
  }
  if (raw.metadata && typeof raw.metadata !== 'object') {
    errors.push('metadata must be an object');
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      id: raw.id || raw.eventId || raw.idempotencyKey || raw.externalEventId || null,
      locationId: raw.locationId || null,
      registerId: raw.registerId || null,
      posRegisterId: raw.posRegisterId || raw.externalRegisterId || null,
      cashierId: raw.cashierId || null,
      eventType,
      amount: amount === null || Number.isNaN(amount) ? 0 : amount,
      currency: raw.currency || 'TTD',
      metadata: raw.metadata || {},
      timestamp: parsedTs,
      provider: raw.provider || null,
    },
  };
}

module.exports = { validatePosEvent, allowedTypes: Array.from(allowedTypes) };
