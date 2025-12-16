const { v4: uuid } = require('uuid');
const { validatePosEvent } = require('../utils/posEventSchema');
const { logger } = require('../utils/logger');

async function ingestPosEvent({
  tenantId,
  rawEvent,
  repos,
  registerFromKey = null,
  liveEmitter = null,
}) {
  const validation = validatePosEvent(rawEvent);
  if (!validation.ok) {
    return { ok: false, status: 400, errors: validation.errors };
  }
  const value = validation.value;
  if (!tenantId) {
    return { ok: false, status: 400, errors: ['tenantId required'] };
  }

  // Resolve register
  let register = null;
  if (value.registerId) {
    register = await repos.registers.getById(value.registerId);
  } else if (registerFromKey) {
    register = registerFromKey;
  } else if (value.posRegisterId) {
    const regs = await repos.registers.listByTenantId(tenantId);
    register = regs.find((r) => r.externalRegisterId === value.posRegisterId) || null;
  }
  if (!register || (register.tenantId && register.tenantId !== tenantId)) {
    return { ok: false, status: 400, errors: ['registerId is required and must belong to the tenant'] };
  }
  const locationId = register.locationId || value.locationId || null;

  // Idempotency: reuse provided id if present
  const eventId = value.id || null;
  if (eventId && repos.posEvents.getById) {
    const existing = await repos.posEvents.getById(eventId);
    if (existing) {
      return { ok: true, duplicated: true, event: existing };
    }
  }

  const payload = {
    id: eventId || uuid(),
    tenantId,
    locationId,
    registerId: register.id,
    cashierId: value.cashierId || null,
    eventType: value.eventType,
    amount: value.amount,
    metadata: {
      ...value.metadata,
      posRegisterId: value.posRegisterId || register.externalRegisterId || register.id,
      currency: value.currency || 'TTD',
    },
    timestamp: value.timestamp,
  };

  const log = logger.child({
    tenantId,
    registerId: register.id,
    eventType: value.eventType,
  });

  const event = await repos.posEvents.create(tenantId, payload);
  log.info('POS event persisted', {
    eventId: event.id,
    amount: event.amount ?? null,
  });

  // Track register mapping if provided
  if (value.posRegisterId && repos.registerPosMappings?.upsert) {
    await repos.registerPosMappings.upsert(tenantId, {
      registerId: register.id,
      externalRegisterId: value.posRegisterId,
      provider: value.provider || null,
    });
    await repos.registers.update(register.id, {
      externalRegisterId: value.posRegisterId,
      externalRegisterLabel: value.metadata?.receiptNumber || register.externalRegisterLabel || value.posRegisterId,
    });
  }

  if (liveEmitter) {
    liveEmitter.emit(`pos:${tenantId}`, event);
  }

  return { ok: true, event };
}

module.exports = { ingestPosEvent };
