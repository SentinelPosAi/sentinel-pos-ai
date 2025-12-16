function createAgent(app) {
  try {
    // eslint-disable-next-line global-require, import/no-extraneous-dependencies
    return require('supertest')(app);
  } catch (err) {
    throw new Error('supertest is required to run the plan simulation. Run `npm install supertest --save-dev` inside backend/');
  }
}
const { v4: uuid } = require('uuid');
const { resetDbToDefaults, db } = require('../data/store');
const { getCapabilitiesForContext, getPlanForTenant } = require('../utils/plans');
const { createToken } = require('../middleware/auth');

const SCENARIOS = [
  { label: 'trial', type: 'trial', planId: 'plan-trial' },
  { label: 'Starter', planId: 'plan-starter' },
  { label: 'Pro', planId: 'plan-pro' },
  { label: 'Ultra Pro', planId: 'plan-ultra-pro' },
  { label: 'Vision', planId: 'plan-vision' },
  { label: 'Pro Vision', planId: 'plan-pro-vision' },
];

function createScenarioTenant({ label, type, planId }) {
  const now = new Date().toISOString();
  const tenantId = `tenant-${label.toLowerCase().replace(/\s+/g, '-')}-${uuid().slice(0, 6)}`;
  db.tenants.push({
    id: tenantId,
    name: `${label} Tenant`,
    contactEmail: `${label.toLowerCase().replace(/\s+/g, '') || 'tenant'}@sentinel.test`,
    planId,
    status: type === 'trial' ? 'trial' : 'active',
    createdAt: now,
    updatedAt: now,
  });
  db.subscriptions.push({
    id: `sub-${tenantId}`,
    tenantId,
    planId,
    status: type === 'trial' ? 'trial' : 'active',
    billingMethod: 'stripe',
    billingCycleDays: 30,
    trialEndDate: type === 'trial' ? new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString() : null,
    nextBillingDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
    externalPaymentId: null,
    createdAt: now,
  });
  return tenantId;
}

function createScenarioUser(tenantId, label) {
  const user = {
    id: `user-${uuid()}`,
    name: `${label} User`,
    email: `${label.toLowerCase().replace(/\s+/g, '') || 'user'}@sentinel.test`,
    passwordHash: 'simulation',
    role: 'business_user',
    tenantId,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  return user;
}

async function simulateScenario(app, scenario) {
  resetDbToDefaults();
  const planId = scenario.planId || 'plan-starter';
  const tenantId = createScenarioTenant({ ...scenario, planId });
  const user = createScenarioUser(tenantId, scenario.label);
  const token = createToken(user);
  const capabilities = getCapabilitiesForContext({ tenantId });
  const plan = getPlanForTenant(tenantId);
  const authHeader = `Bearer ${token}`;
  const agent = createAgent(app);

  const locationPayload = {
    name: `${scenario.label} Location`,
    address: `${scenario.label} address`,
    timezone: 'UTC',
    planId,
  };

  const firstLocationRes = await agent.post('/api/locations').set('Authorization', authHeader).send(locationPayload);
  const secondLocationRes = await agent.post('/api/locations').set('Authorization', authHeader).send(locationPayload);
  const locationId = firstLocationRes.body?.id || null;

  const registerLimitValue = Number(capabilities.maxRegistersPerLocation);
  const registerLimit = Number.isFinite(registerLimitValue) ? registerLimitValue : 0;
  const registerAttempts = registerLimit ? registerLimit + 1 : 1;
  let createdRegisters = 0;
  let overflowStatus = null;
  let lastRegister = null;

  if (locationId) {
    for (let i = 0; i < registerAttempts; i += 1) {
      const registerRes = await agent
        .post('/api/registers')
        .set('Authorization', authHeader)
        .send({ locationId, name: `${scenario.label} Register ${i + 1}` });

      if (registerRes.status >= 200 && registerRes.status < 300) {
        createdRegisters += 1;
        lastRegister = registerRes.body;
        continue;
      }

      overflowStatus = registerRes.status;
      break;
    }
  }

  const registerIdForMapping = lastRegister?.id;

  const posIntegrationRes = await agent
    .post('/api/pos/integration')
    .set('Authorization', authHeader)
    .send({ provider: 'SIMULATED' });

  const posConnectRes = await agent
    .post('/api/pos/integration/SIMULATED/connect')
    .set('Authorization', authHeader)
    .send({});

  const cameraRes = await agent
    .post('/api/cameras')
    .set('Authorization', authHeader)
    .send({
      name: `${scenario.label} Camera`,
      locationId,
      registerId: registerIdForMapping,
      streamUrl: 'rtsp://example.com/stream',
    });

  const mappingRes = await agent
    .post('/api/camera-mappings')
    .set('Authorization', authHeader)
    .send({
      cameraId: cameraRes.body?.id || `camera-${uuid()}`,
      registerId: registerIdForMapping,
      registerLabel: `${scenario.label} Register`,
    });

  return {
    label: scenario.label,
    planId: plan?.id || planId,
    capabilities: {
      maxLocations: capabilities.maxLocations,
      maxRegistersPerLocation: capabilities.maxRegistersPerLocation,
      maxCamerasPerLocation: capabilities.maxCamerasPerLocation,
    },
    locations: {
      firstStatus: firstLocationRes.status,
      secondStatus: secondLocationRes.status,
    },
    registers: {
      created: createdRegisters,
      overflowStatus,
    },
    integrations: {
      posIntegrationStatus: posIntegrationRes.status,
      posConnectStatus: posConnectRes.status,
      cameraStatus: cameraRes.status,
      mappingStatus: mappingRes.status,
    },
  };
}

async function runPlanSimulation(app) {
  if (!app) {
    throw new Error('Express app instance is required for plan simulation');
  }
  const results = [];
  for (const scenario of SCENARIOS) {
    const result = await simulateScenario(app, scenario);
    results.push(result);
  }
  resetDbToDefaults();
  return results;
}

module.exports = {
  runPlanSimulation,
};
