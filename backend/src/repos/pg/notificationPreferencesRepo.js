const { getPrisma } = require('./prisma');

const DEFAULT_PREFS = {
  emailEnabled: true,
  whatsappEnabled: true,
  smsEnabled: false,
  pushEnabled: true,
};

function getModel() {
  const prisma = getPrisma();
  return prisma?.notificationPreference || null;
}

function buildFallback(tenantId, data = {}) {
  return {
    id: data.id || `fallback-${tenantId || 'prefs'}`,
    ...DEFAULT_PREFS,
    channels: { email: true, sms: false, whatsapp: true, push: true },
    severity: 'medium',
    digestFrequency: 'daily',
    highSeverityAlertsEnabled: true,
    receiveDailyDigest: false,
    receiveWeeklyDigest: false,
    alertDestinations: { whatsapp: [] },
    tenantId,
    ...data,
  };
}

module.exports = {
  async getByTenantId(tenantId) {
    const model = getModel();
    if (!model) return buildFallback(tenantId);
    return model.findFirst({ where: { tenantId } });
  },
  async upsert(tenantId, data) {
    const model = getModel();
    if (!model) {
      // eslint-disable-next-line no-console
      console.warn('[notificationPreferences] Prisma model missing; returning fallback prefs');
      return buildFallback(tenantId, data);
    }
    const existing = await model.findFirst({ where: { tenantId } });
    if (existing) {
      return model.update({ where: { id: existing.id }, data: { ...data, tenantId } });
    }
    return model.create({ data: { ...data, tenantId } });
  },
};
