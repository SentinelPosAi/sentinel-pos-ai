// Plan capability presets used to gate tenant-facing security insights/signals/notifications UI.
const PLAN_CAPABILITY_MAP = {
  'plan-trial': {
    canLinkCameras: false,
    canUsePosIntegration: false,
    canViewRealPosKeys: false,
    maxLocations: 1,
    maxRegistersPerLocation: 2,
    maxCamerasPerLocation: 0,
    canUseAnalyze: false,
    canUseIncidents: false,
    canUseCameraMappings: false,
    canUseLiveDashboard: false,
    canUseSecurityInsights: false,
    canUseSecuritySignals: false,
    canUseTenantNotifications: false,
  },
  'plan-starter': {
    canLinkCameras: true,
    canUsePosIntegration: true,
    canViewRealPosKeys: true,
    maxLocations: 1,
    maxRegistersPerLocation: 2,
    maxCamerasPerLocation: 2,
    canUseAnalyze: true,
    canUseIncidents: true,
    canUseCameraMappings: true,
    canUseLiveDashboard: true,
    canUseSecurityInsights: true,
    canUseTenantNotifications: true,
    canUseSecuritySignals: false,
  },
  'plan-pro': {
    canLinkCameras: true,
    canUsePosIntegration: true,
    canViewRealPosKeys: true,
    canUseAnalyze: true,
    canUseIncidents: true,
    canUseCameraMappings: true,
    canUseLiveDashboard: true,
    canUseSecurityInsights: true,
    canUseSecuritySignals: true,
    canUseTenantNotifications: true,
  },
  'plan-ultra-pro': {
    canLinkCameras: true,
    canUsePosIntegration: true,
    canViewRealPosKeys: true,
    canUseAnalyze: true,
    canUseIncidents: true,
    canUseCameraMappings: true,
    canUseLiveDashboard: true,
    canUseSecurityInsights: true,
    canUseSecuritySignals: true,
    canUseTenantNotifications: true,
  },
  'plan-vision': {
    canLinkCameras: true,
    canUsePosIntegration: true,
    canViewRealPosKeys: true,
    canUseAnalyze: true,
    canUseIncidents: true,
    canUseCameraMappings: true,
    canUseLiveDashboard: true,
    canUseSecurityInsights: true,
    canUseSecuritySignals: true,
    canUseTenantNotifications: true,
  },
  'plan-pro-vision': {
    canLinkCameras: true,
    canUsePosIntegration: true,
    canViewRealPosKeys: true,
    canUseAnalyze: true,
    canUseIncidents: true,
    canUseCameraMappings: true,
    canUseLiveDashboard: true,
    canUseSecurityInsights: true,
    canUseSecuritySignals: true,
    canUseTenantNotifications: true,
  },
};

const CAPABILITY_KEY_MAP = {
  'pos.localConnector': 'canUsePosIntegration',
  'pos.keys': 'canViewRealPosKeys',
  'cameras.mappings': 'canUseCameraMappings',
  'cameras.link': 'canLinkCameras',
  'ai.incidents': 'canUseIncidents',
  'ai.clips': 'canUseAnalyze',
  'live.dashboard': 'canUseLiveDashboard',
};

function getCapabilityPreset(planId) {
  if (!planId) return {};
  return PLAN_CAPABILITY_MAP[planId] || {};
}

export function derivePlanCapabilities({ planId, plans = [], fallback = {} } = {}) {
  const plan = (plans || []).find((p) => p.id === planId) || null;
  const limits = plan?.limits || {};
  const capFlags = plan?.capabilities || {};
  const preset = getCapabilityPreset(planId) || {};

  const resolveNumber = (value, fallbackValue = null) => {
    if (Number.isFinite(Number(value))) return Number(value);
    if (Number.isFinite(Number(fallbackValue))) return Number(fallbackValue);
    return null;
  };

  const maxRegistersPerLocation = resolveNumber(
    plan?.maxRegistersPerLocation,
    limits.registers ?? fallback.maxRegistersPerLocation ?? preset.maxRegistersPerLocation,
  );

  const maxCamerasPerLocation = resolveNumber(
    plan?.maxCamerasPerLocation,
    fallback.maxCamerasPerLocation ?? preset.maxCamerasPerLocation,
  );

  const maxLocations = resolveNumber(
    plan?.maxLocations,
    limits.locations ?? fallback.maxLocations ?? preset.maxLocations ?? null,
  );

  const canLinkCameras = capFlags.canLinkCameras ?? fallback.canLinkCameras ?? preset.canLinkCameras ?? true;
  const canUsePosIntegration = capFlags.canUsePosIntegration ?? fallback.canUsePosIntegration ?? preset.canUsePosIntegration ?? true;
  const canViewRealPosKeys = capFlags.canViewRealPosKeys ?? fallback.canViewRealPosKeys ?? preset.canViewRealPosKeys ?? true;
  const canUseAnalyze = capFlags.canUseAnalyze ?? fallback.canUseAnalyze ?? preset.canUseAnalyze ?? true;
  const canUseIncidents = capFlags.canUseIncidents ?? fallback.canUseIncidents ?? preset.canUseIncidents ?? canUseAnalyze;
  const canUseCameraMappings = capFlags.canUseCameraMappings ?? fallback.canUseCameraMappings ?? preset.canUseCameraMappings ?? canLinkCameras;
  const canUseLiveDashboard = capFlags.canUseLiveDashboard ?? fallback.canUseLiveDashboard ?? preset.canUseLiveDashboard ?? true;
  const canUseSecurityInsights = capFlags.canUseSecurityInsights ?? fallback.canUseSecurityInsights ?? preset.canUseSecurityInsights ?? false;
  const canUseSecuritySignals = capFlags.canUseSecuritySignals ?? fallback.canUseSecuritySignals ?? preset.canUseSecuritySignals ?? false;
  const canUseTenantNotifications = capFlags.canUseTenantNotifications ?? fallback.canUseTenantNotifications ?? preset.canUseTenantNotifications ?? false;

  return {
    planId: plan?.id || fallback.planId || planId || '',
    planName: plan?.name || fallback.planName || '',
    canLinkCameras,
    canUsePosIntegration,
    canViewRealPosKeys,
    canUseAnalyze,
    canUseIncidents,
    canUseCameraMappings,
    canUseLiveDashboard,
    canUseSecurityInsights,
    canUseSecuritySignals,
    canUseTenantNotifications,
    maxRegistersPerLocation,
    maxCamerasPerLocation,
    maxLocations,
  };
}

export function hasCapability(planId, capabilityKey, { plans = [], fallback = {} } = {}) {
  const caps = derivePlanCapabilities({ planId, plans, fallback });
  const key = CAPABILITY_KEY_MAP[capabilityKey] || capabilityKey;
  return Boolean(caps[key]);
}

export function getCapabilityPresetMap() {
  return PLAN_CAPABILITY_MAP;
}
