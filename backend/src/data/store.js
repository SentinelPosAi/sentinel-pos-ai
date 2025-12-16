const fs = require('fs-extra');
const path = require('path');
const bcrypt = require('bcryptjs');
const { EventEmitter } = require('events');
const { v4: uuid } = require('uuid');

const dataDir = path.join(__dirname, '..', '..', 'data');
const dbPath = path.join(dataDir, 'db.json');
const liveEmitter = new EventEmitter();
liveEmitter.setMaxListeners(1000);

// Demo media defaults (safe, royalty-free public domain/CC)
const DEMO_CLIP_URL_1 = process.env.DEMO_CLIP_URL_1 || '';
const DEMO_CLIP_URL_2 = process.env.DEMO_CLIP_URL_2 || '';
const DEMO_THUMB_URL_1 = process.env.DEMO_THUMB_URL_1 || 'https://peach.blender.org/wp-content/uploads/title_anouncement.jpg';
const DEMO_THUMB_URL_2 = process.env.DEMO_THUMB_URL_2 || 'https://peach.blender.org/wp-content/uploads/title_anouncement.jpg';
const DEMO_STILLS_1 = (process.env.DEMO_STILLS_1 || '').split(',').filter(Boolean);
const DEMO_STILLS_2 = (process.env.DEMO_STILLS_2 || '').split(',').filter(Boolean);

function youtubeThumb(url) {
  if (!url) return null;
  const match = String(url).match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{6,})/);
  if (!match) return null;
  const id = match[1];
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

const defaultPlans = [
  {
    id: 'plan-starter',
    name: 'Starter',
    price: 0,
    currency: 'USD',
    features: ['pos-events', 'vision', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canLinkCameras: true,
      canUsePosIntegration: true,
      canViewRealPosKeys: true,
      canUseWhatsAppAlerts: false,
      canUseKnowledgeBase: false,
      canUseReports: false,
      canUseAiSummaries: false,
      canUseSecurityInsights: true,
      canUseSecuritySignals: false,
      canUseTenantNotifications: true,
    },
    maxRegistersPerLocation: 2,
    maxCamerasPerLocation: 2,
    limits: {
      registers: 2,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 600,
      monthlyTwelveLabsMinutes: 450,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'plan-trial',
    name: 'Trial',
    description: 'Free trial — Starter capabilities with POS & camera linking disabled',
    price: 0,
    amount: 0,
    currency: 'USD',
    interval: 'trial',
    features: ['pos-events', 'vision', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canLinkCameras: false,
      canUsePosIntegration: false,
      canViewRealPosKeys: false,
      canUseWhatsAppAlerts: false,
      canUseKnowledgeBase: false,
      canUseReports: false,
      canUseAiSummaries: false,
      canUseSecurityInsights: false,
      canUseSecuritySignals: false,
      canUseTenantNotifications: false,
    },
    maxRegistersPerLocation: 2,
    maxCamerasPerLocation: 0,
    limits: {
      registers: 2,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 600,
      monthlyTwelveLabsMinutes: 450,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'plan-pro',
    name: 'Pro',
    price: 0,
    currency: 'USD',
    features: ['pos-events', 'vision', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canLinkCameras: true,
      canUsePosIntegration: true,
      canViewRealPosKeys: true,
      canUseWhatsAppAlerts: false,
      canUseKnowledgeBase: false,
      canUseReports: false,
      canUseAiSummaries: false,
      canUseSecurityInsights: true,
      canUseSecuritySignals: true,
      canUseTenantNotifications: true,
    },
    maxRegistersPerLocation: 5,
    maxCamerasPerLocation: 5,
    limits: {
      registers: 5,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 900,
      monthlyTwelveLabsMinutes: 700,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'plan-ultra-pro',
    name: 'Ultra Pro',
    price: 0,
    currency: 'USD',
    features: ['pos-events', 'vision-full', 'whatsapp-alerts', 'ai-summaries', 'knowledge-base-ai', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canViewRealPosKeys: true,
      canLinkCameras: true,
      canUsePosIntegration: true,
      canUseWhatsAppAlerts: true,
      canUseKnowledgeBase: true,
      canUseReports: false,
      canUseAiSummaries: true,
      canUseSecurityInsights: true,
      canUseSecuritySignals: true,
      canUseTenantNotifications: true,
    },
    maxRegistersPerLocation: 6,
    maxCamerasPerLocation: 6,
    limits: {
      registers: 6,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 1200,
      monthlyTwelveLabsMinutes: 900,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'plan-vision',
    name: 'Vision',
    price: 0,
    currency: 'USD',
    features: ['pos-events', 'vision-full', 'reports', 'whatsapp-alerts', 'ai-summaries', 'knowledge-base-ai', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canViewRealPosKeys: true,
      canLinkCameras: true,
      canUsePosIntegration: true,
      canUseWhatsAppAlerts: true,
      canUseKnowledgeBase: true,
      canUseReports: true,
      canUseAiSummaries: true,
      canUseSecurityInsights: true,
      canUseSecuritySignals: true,
      canUseTenantNotifications: true,
    },
    maxRegistersPerLocation: 11,
    maxCamerasPerLocation: 11,
    limits: {
      registers: 11,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 1800,
      monthlyTwelveLabsMinutes: 1300,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'plan-pro-vision',
    name: 'Pro Vision',
    price: 0,
    currency: 'USD',
    features: ['pos-events', 'vision-full', 'reports', 'whatsapp-alerts', 'ai-summaries', 'knowledge-base-ai', 'twelve-labs'],
    capabilities: {
      canUseAnalyze: true,
      canUseTwelveLabs: true,
      canViewRealPosKeys: true,
      canLinkCameras: true,
      canUsePosIntegration: true,
      canUseWhatsAppAlerts: true,
      canUseKnowledgeBase: true,
      canUseReports: true,
      canUseAiSummaries: true,
      canUseSecurityInsights: true,
      canUseSecuritySignals: true,
      canUseTenantNotifications: true,
    },
    maxRegistersPerLocation: 20,
    maxCamerasPerLocation: 20,
    limits: {
      registers: 20,
      users: 5,
      locations: 1,
      monthlyAnalyzeLimit: 5500,
      monthlyTwelveLabsMinutes: 4000,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

function seedData() {
  const now = new Date();
  const tenantId = uuid();
  const locationId = uuid();
  const registerId = uuid();
  const cameraId = uuid();
  const cameraIngestKey = uuid();
  const mappingId = uuid();
  const posIntegrationId = uuid();
  const cashierId = uuid();

  const superAdminPassword = bcrypt.hashSync('admin123', 10);
  const businessPassword = bcrypt.hashSync('owner123', 10);

  const samplePosEvents = [
    {
      id: uuid(),
      tenantId,
      locationId,
      registerId,
      cashierId,
      eventType: 'sale',
      amount: 42.35,
      metadata: { items: ['Milk', 'Bread', 'Eggs'], paymentMethod: 'card' },
      timestamp: new Date(now.getTime() - 1000 * 60 * 20).toISOString(),
    },
    {
      id: uuid(),
      tenantId,
      locationId,
      registerId,
      cashierId,
      eventType: 'refund',
      amount: -12.99,
      metadata: { reason: 'Damaged item' },
      timestamp: new Date(now.getTime() - 1000 * 60 * 10).toISOString(),
    },
    {
      id: uuid(),
      tenantId,
      locationId,
      registerId,
      cashierId,
      eventType: 'drawer_open',
      amount: 0,
      metadata: { reason: 'No sale' },
      timestamp: new Date(now.getTime() - 1000 * 60 * 2).toISOString(),
    },
  ];

  const sampleSuspicious = [
    {
      id: uuid(),
      tenantId,
      locationId,
      registerId,
      cameraId,
      cashierId,
      posEventId: samplePosEvents[1].id,
      type: 'excessive_refunds',
      confidenceScore: 0.71,
      clipStorageKey: DEMO_CLIP_URL_1,
      thumbnailStorageKey: youtubeThumb(DEMO_CLIP_URL_1) || DEMO_THUMB_URL_1,
      stillFrameStorageKeys: DEMO_STILLS_1.length ? DEMO_STILLS_1 : [
        youtubeThumb(DEMO_CLIP_URL_1) || DEMO_THUMB_URL_1,
      ],
      clipDurationSeconds: 10,
      clipPreRollMs: 2500,
      clipPostRollMs: 6500,
      timestamp: samplePosEvents[1].timestamp,
      status: 'new',
    },
    {
      id: uuid(),
      tenantId,
      locationId,
      registerId,
      cameraId,
      cashierId,
      posEventId: samplePosEvents[2].id,
      type: 'drawer_no_sale',
      confidenceScore: 0.64,
      clipStorageKey: DEMO_CLIP_URL_2,
      thumbnailStorageKey: youtubeThumb(DEMO_CLIP_URL_2) || DEMO_THUMB_URL_2,
      stillFrameStorageKeys: DEMO_STILLS_2.length ? DEMO_STILLS_2 : [
        youtubeThumb(DEMO_CLIP_URL_2) || DEMO_THUMB_URL_2,
      ],
      clipDurationSeconds: 9,
      clipPreRollMs: 2000,
      clipPostRollMs: 5000,
      timestamp: samplePosEvents[2].timestamp,
      status: 'new',
    },
  ];

  return {
    tenants: [
      {
        id: tenantId,
        name: 'Demo Market',
        contactEmail: 'owner@demomart.test',
        planId: 'plan-pro',
        billingMode: 'manual',
        billingStatus: 'active',
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        status: 'active',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    users: [
      {
        id: uuid(),
        name: 'Super Admin',
        email: 'admin@sentinel.local',
        passwordHash: superAdminPassword,
        role: 'super_admin',
        tenantId: null,
        createdAt: now.toISOString(),
      },
      {
        id: uuid(),
        name: 'Demo Owner',
        email: 'owner@demomart.test',
        passwordHash: businessPassword,
        role: 'business_user',
        tenantId,
        createdAt: now.toISOString(),
      },
    ],
    locations: [
      {
        id: locationId,
      tenantId,
      name: 'Downtown',
      address: '123 Market St',
      timezone: 'America/New_York',
      isActive: true,
      planId: 'plan-pro',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  ],
    registers: [
      {
        id: registerId,
        locationId,
        name: 'Front Register',
        status: 'online',
        apiKey: uuid(),
        externalProvider: 'LOCAL',
        externalRegisterId: 'POS-REG-001',
        externalRegisterLabel: 'Front POS',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    cameras: [
      {
        id: cameraId,
        tenantId,
        locationId,
        registerId,
        name: 'Front Counter Cam',
        ingestProtocol: 'rtsp',
        ingestKey: cameraIngestKey,
        streamUrl: 'rtsp://demo.sentinel.local/front-counter',
        preRollMs: 2500,
        postRollMs: 6500,
        status: 'online',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    cameraMappings: [
      {
        id: mappingId,
        tenantId,
        cameraId,
        registerId,
        registerLabel: 'Front Register',
        notes: 'Default mapping',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    posIntegrations: [
      {
        id: posIntegrationId,
        tenantId,
        provider: 'LOCAL',
        status: 'CONNECTED',
        authType: 'LOCAL_CONNECTOR',
        accessToken: null,
        refreshToken: null,
        externalStoreId: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    cashiers: [
      {
        id: cashierId,
        tenantId,
        name: 'Alex Cashier',
        employeeId: 'EMP-1001',
        assignedRegisters: [registerId],
        createdAt: now.toISOString(),
      },
    ],
    posEvents: samplePosEvents,
    suspiciousEvents: sampleSuspicious,
    aiAnalyses: [],
    aiAnalysisItems: [],
    plans: defaultPlans,
    subscriptions: [
      {
        id: uuid(),
        tenantId,
        planId: 'plan-pro',
        status: 'trial',
        billingMethod: 'stripe',
        billingCycleDays: 30,
        trialEndDate: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14).toISOString(),
        nextBillingDate: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30).toISOString(),
        externalPaymentId: 'sub_demo_001',
        createdAt: now.toISOString(),
      },
    ],
    alertRules: [
      {
        id: uuid(),
        tenantId,
        type: 'excessive_refunds',
        threshold: 3,
        channels: ['email', 'web'],
        isActive: true,
        createdAt: now.toISOString(),
      },
    ],
    paymentRecords: [
      {
        id: uuid(),
        tenantId,
        planId: 'plan-pro',
        amountCents: 14900,
        currency: 'USD',
        status: 'paid',
        type: 'renewal',
        createdAt: now.toISOString(),
      },
      {
        id: uuid(),
        tenantId,
        planId: 'plan-pro',
        amountCents: 14900,
        currency: 'USD',
        status: 'paid',
        type: 'activation',
        createdAt: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 25).toISOString(),
      },
    ],
    toolUsage: [
      { id: uuid(), tenantId, toolKey: 'pos_monitoring', count: 120, lastUsedAt: now.toISOString() },
      { id: uuid(), tenantId, toolKey: 'suspicious_events', count: 12, lastUsedAt: now.toISOString() },
      { id: uuid(), tenantId, toolKey: 'alerts', count: 6, lastUsedAt: now.toISOString() },
      { id: uuid(), tenantId, toolKey: 'reports', count: 3, lastUsedAt: now.toISOString() },
    ],
    invoices: [],
    metrics: { routes: {}, clipProcessing: [] },
    auditLogs: [],
    notificationPreferences: [],
    notificationLogs: [],
    notificationJobs: [],
    notificationUsage: [],
    securityNotifications: [],
    incidentNotes: [],
    digestLogs: [],
    refreshTokens: [],
    passwordResetTokens: [],
    whatsappMessages: [],
    whatsappMenus: [],
    whatsappMenuItems: [],
    whatsappBroadcasts: [],
    whatsappBroadcastRecipients: [],
    whatsappConfigs: [],
    knowledgeDocs: [],
    knowledgeEmbeddings: [],
    suspiciousAiEvents: [],
    aiLogs: [],
    cameraDetections: [],
    cameraHeartbeats: [],
    cameraMappings: [],
    posIntegrations: [],
  };
}

function ensureStore() {
  fs.ensureDirSync(dataDir);
  if (!fs.existsSync(dbPath)) {
    const seeded = seedData();
    seeded.billingHistory = [];
    fs.writeJSONSync(dbPath, seeded, { spaces: 2 });
  }
}

let cache = null;

function load() {
  ensureStore();
  if (!cache) {
    cache = fs.readJSONSync(dbPath);
    applyMigrations();
  }
  return cache;
}

function save() {
  if (!cache) {
    return;
  }
  fs.writeJSONSync(dbPath, cache, { spaces: 2 });
}

function refresh() {
  cache = fs.readJSONSync(dbPath);
  applyMigrations();
  return cache;
}

function resetDbToDefaults() {
  ensureStore();
  const current = load();
  const seeded = seedData();
  Object.keys(current).forEach((key) => delete current[key]);
  Object.assign(current, seeded);
  applyMigrations();
  save();
}

function applyMigrations() {
  if (!cache) return;
  let changed = false;
  // Ensure plans exist
  if (!Array.isArray(cache.plans) || !cache.plans.length) {
    cache.plans = defaultPlans;
    changed = true;
  } else {
    // Remove legacy default plans that are no longer supported
    const legacyPlanIds = new Set(['plan-vision-2day']);
    const before = cache.plans.length;
    cache.plans = cache.plans.filter((p) => !legacyPlanIds.has(p.id));
    if (cache.plans.length !== before) changed = true;
    // Upsert new default plans (idempotent) and align their attributes to the authoritative defaults
    defaultPlans.forEach((p) => {
      const existing = cache.plans.find((plan) => plan.id === p.id);
      if (!existing) {
        cache.plans.push({ ...p });
        changed = true;
        return;
      }
      let planChanged = false;
      ['name', 'price', 'currency'].forEach((field) => {
        if (existing[field] !== p[field]) {
          existing[field] = p[field];
          planChanged = true;
        }
      });
      existing.features = Array.from(new Set(p.features || []));
      existing.capabilities = p.capabilities ? { ...p.capabilities } : (existing.capabilities || {});
      existing.maxRegistersPerLocation = p.maxRegistersPerLocation;
      existing.maxCamerasPerLocation = p.maxCamerasPerLocation;
      existing.limits = existing.limits || {};
      existing.limits.registers = p.maxRegistersPerLocation;
      existing.limits.users = p.limits?.users ?? existing.limits.users ?? 0;
      existing.limits.locations = p.limits?.locations ?? existing.limits.locations ?? 1;
      existing.limits.monthlyAnalyzeLimit = p.limits?.monthlyAnalyzeLimit ?? existing.limits.monthlyAnalyzeLimit ?? Infinity;
      existing.limits.monthlyTwelveLabsMinutes = p.limits?.monthlyTwelveLabsMinutes ?? existing.limits.monthlyTwelveLabsMinutes ?? Infinity;
      planChanged = true;
      if (planChanged) {
        existing.updatedAt = new Date().toISOString();
        changed = true;
      }
    });
    cache.plans.forEach((plan) => {
      if (plan.maxCamerasPerLocation === undefined && plan?.maxRegistersPerLocation) {
        plan.maxCamerasPerLocation = plan.maxRegistersPerLocation;
        plan.updatedAt = new Date().toISOString();
        changed = true;
      }
    });
  }
  const legacyPlanMap = { 'plan-vision-2day': 'plan-vision' };
  if (Array.isArray(cache.tenants)) {
    cache.tenants.forEach((tenant) => {
      if (!tenant.billingMode) {
        tenant.billingMode = 'manual';
        changed = true;
      }
      if (!tenant.billingStatus) {
        tenant.billingStatus = tenant.status || 'active';
        changed = true;
      }
      if (tenant.stripeCustomerId === undefined) {
        tenant.stripeCustomerId = null;
        changed = true;
      }
      if (tenant.stripeSubscriptionId === undefined) {
        tenant.stripeSubscriptionId = null;
        changed = true;
      }
      if (legacyPlanMap[tenant.planId]) {
        tenant.planId = legacyPlanMap[tenant.planId];
        changed = true;
      }
    });
  }
  if (Array.isArray(cache.subscriptions)) {
    cache.subscriptions.forEach((sub) => {
      if (legacyPlanMap[sub.planId]) {
        sub.planId = legacyPlanMap[sub.planId];
        changed = true;
      }
    });
  }
    if (Array.isArray(cache.locations)) {
      cache.locations.forEach((loc) => {
        if (legacyPlanMap[loc.planId]) {
          loc.planId = legacyPlanMap[loc.planId];
          changed = true;
        }
      });
    }
    if (Array.isArray(cache.subscriptions)) {
      cache.subscriptions.forEach((sub) => {
        if (sub.planId === 'plan-starter' && sub.status === 'trial') {
          sub.planId = 'plan-trial';
          changed = true;
          const tenant = (cache.tenants || []).find((t) => t.id === sub.tenantId);
          if (tenant && tenant.planId === 'plan-starter') {
            tenant.planId = 'plan-trial';
            changed = true;
          }
        }
      });
    }
    // Attach plan to locations if missing
  if (Array.isArray(cache.locations)) {
    cache.locations.forEach((loc) => {
      if (!loc.planId) {
        const tenantPlan = cache.tenants.find((t) => t.id === loc.tenantId)?.planId;
        loc.planId = tenantPlan || defaultPlans[0].id;
        changed = true;
      }
    });
  }
  // Backfill password hashes for legacy users (if any were saved without passwordHash)
  if (Array.isArray(cache.users)) {
    cache.users.forEach((user) => {
      if (!user.passwordHash && user.password) {
        user.passwordHash = bcrypt.hashSync(user.password, 10);
        delete user.password;
        changed = true;
      }
      if (!user.role) {
        user.role = user.tenantId ? 'business_user' : 'super_admin';
        changed = true;
      }
      if (user.tenantId === undefined) {
        user.tenantId = null;
        changed = true;
      }
    });
  }
  if (Array.isArray(cache.alertRules)) {
    cache.alertRules.forEach((rule) => {
      if (rule.isActive === undefined) {
        rule.isActive = true;
        changed = true;
      }
      if (!rule.severity) {
        rule.severity = 'medium';
        changed = true;
      }
    });
  }
  if (Array.isArray(cache.subscriptions)) {
    cache.subscriptions.forEach((sub) => {
      if (!sub.billingMethod) {
        sub.billingMethod = 'stripe';
        changed = true;
      }
      if (!sub.billingCycleDays) {
        sub.billingCycleDays = 30;
        changed = true;
      }
      if (sub.status === undefined) {
        sub.status = 'active';
        changed = true;
      }
    });
  }
  if (Array.isArray(cache.paymentRecords)) {
    cache.paymentRecords.forEach((p) => {
      if (!p.method) {
        p.method = 'stripe';
        changed = true;
      }
      if (p.reference === undefined) p.reference = null;
      if (p.notes === undefined) p.notes = null;
    });
  }
  // Ensure arrays exist to avoid undefined access elsewhere
  ['tenants', 'users', 'subscriptions', 'locations', 'registers', 'cashiers', 'posEvents', 'suspiciousEvents', 'aiAnalyses', 'aiAnalysisItems', 'alertRules', 'paymentRecords', 'toolUsage', 'invoices', 'auditLogs', 'notificationPreferences', 'notificationLogs', 'notificationJobs', 'notificationUsage', 'digestLogs', 'whatsappMessages', 'whatsappMenus', 'whatsappMenuItems', 'whatsappBroadcasts', 'whatsappBroadcastRecipients', 'whatsappConfigs', 'knowledgeDocs', 'knowledgeEmbeddings', 'suspiciousAiEvents', 'aiLogs', 'cameras', 'cameraDetections', 'cameraHeartbeats', 'cameraMappings', 'posIntegrations', 'registerPosMappings'].forEach((key) => {
    if (!Array.isArray(cache[key])) {
      cache[key] = [];
      changed = true;
    }
  });
  // Backfill suspicious events with camera/clip metadata defaults
  if (Array.isArray(cache.suspiciousEvents)) {
    cache.suspiciousEvents.forEach((event) => {
      if (event.cameraId === undefined) event.cameraId = null;
      if (!Array.isArray(event.stillFrameStorageKeys)) event.stillFrameStorageKeys = [];
      if (!event.clipDurationSeconds) event.clipDurationSeconds = 10;
      if (event.clipPreRollMs === undefined) event.clipPreRollMs = 2000;
      if (event.clipPostRollMs === undefined) event.clipPostRollMs = 6000;
    });
  }
  // Backfill register tenant links based on locations to avoid orphaned ownership
  if (Array.isArray(cache.registers) && Array.isArray(cache.locations)) {
    cache.registers.forEach((reg) => {
      if (!reg.tenantId) {
        const loc = cache.locations.find((l) => l.id === reg.locationId);
        if (loc?.tenantId) {
          reg.tenantId = loc.tenantId;
          changed = true;
        }
      }
    });
  }
  if (!Array.isArray(cache.passwordResetTokens)) {
    cache.passwordResetTokens = [];
    changed = true;
  }
  if (!Array.isArray(cache.refreshTokens)) {
    cache.refreshTokens = [];
    changed = true;
  }
  if (!cache.metrics) {
    cache.metrics = { routes: {}, clipProcessing: [] };
    changed = true;
  }
  if (cache.metrics && !cache.metrics.api) {
    cache.metrics.api = {};
    changed = true;
  }
  if (!Array.isArray(cache.billingHistory)) {
    cache.billingHistory = [];
    changed = true;
  }
  if (Array.isArray(cache.cameras)) {
    cache.cameras.forEach((cam) => {
      if (!cam.ingestKey) {
        cam.ingestKey = uuid();
        changed = true;
      }
      if (!cam.status) {
        cam.status = 'online';
        changed = true;
      }
      if (!cam.preRollMs) cam.preRollMs = 2500;
      if (!cam.postRollMs) cam.postRollMs = 6500;
      if (!cam.clipDurationSeconds) cam.clipDurationSeconds = 10;
      if (!cam.tenantId && cam.locationId) {
        const loc = cache.locations.find((l) => l.id === cam.locationId);
        if (loc?.tenantId) {
          cam.tenantId = loc.tenantId;
          changed = true;
        }
      }
    });
  }
  if (!Array.isArray(cache.cameraMappings)) {
    cache.cameraMappings = [];
    changed = true;
  }
  if (!Array.isArray(cache.posIntegrations)) {
    cache.posIntegrations = [];
    changed = true;
  }
  // Upgrade demo tenant suspicious events to use curated demo media when available.
  const demoTenant = (cache.tenants || []).find((t) => (t.contactEmail || '').includes('demomart') || (t.name || '').toLowerCase().includes('demo'));
  if (demoTenant && Array.isArray(cache.suspiciousEvents)) {
    cache.suspiciousEvents.forEach((evt, idx) => {
      if (evt.tenantId !== demoTenant.id) return;
      const useFirst = idx % 2 === 0;
      evt.clipStorageKey = useFirst ? DEMO_CLIP_URL_1 : DEMO_CLIP_URL_2;
      evt.thumbnailStorageKey = useFirst
        ? (youtubeThumb(DEMO_CLIP_URL_1) || DEMO_THUMB_URL_1)
        : (youtubeThumb(DEMO_CLIP_URL_2) || DEMO_THUMB_URL_2);
      if (!Array.isArray(evt.stillFrameStorageKeys) || !evt.stillFrameStorageKeys.length) {
        evt.stillFrameStorageKeys = useFirst
          ? (DEMO_STILLS_1.length ? DEMO_STILLS_1 : [youtubeThumb(DEMO_CLIP_URL_1) || DEMO_THUMB_URL_1])
          : (DEMO_STILLS_2.length ? DEMO_STILLS_2 : [youtubeThumb(DEMO_CLIP_URL_2) || DEMO_THUMB_URL_2]);
      }
    });
  }
  // Reset AI analysis data for demo to allow fresh runs
  if (demoTenant) {
    cache.aiAnalyses = [];
    cache.aiAnalysisItems = [];
    changed = true;
  }
  if (Array.isArray(cache.posIntegrations)) {
    cache.posIntegrations.forEach((p) => {
      if (!p.authType) p.authType = 'API_KEY';
      if (!p.status) p.status = 'NOT_CONNECTED';
      if (!p.registersCache) p.registersCache = [];
    });
  }
  if (Array.isArray(cache.registers)) {
    cache.registers.forEach((reg) => {
      if (reg.externalProvider === undefined) reg.externalProvider = null;
      if (reg.externalRegisterId === undefined) reg.externalRegisterId = null;
      if (reg.externalRegisterLabel === undefined) reg.externalRegisterLabel = null;
    });
  }
  if (changed) {
    save();
  }
}

module.exports = {
  get db() {
    return load();
  },
  save,
  refresh,
  dbPath,
  liveEmitter,
  defaultPlans,
  resetDbToDefaults,
};

