
/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const { getPrisma } = require('../src/repos/pg/prisma');

const prisma = getPrisma();

const toDate = (value) => {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const toNumber = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  return Number.isNaN(num) ? null : num;
};

const parseJsonField = (value) => {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (err) {
      return null;
    }
  }
  return null;
};

const clean = (obj = {}) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
const ensureArray = (value) => (Array.isArray(value) ? value : []);

const normalizeFeatures = (features) => {
  if (Array.isArray(features)) return features;
  if (typeof features === 'string') {
    try {
      const parsed = JSON.parse(features);
      if (Array.isArray(parsed)) return parsed;
    } catch (err) {
      // fall back to comma separated parsing
    }
    return features
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
  }
  return [];
};

const pickBool = ({ plan = {}, caps = {}, features = [], key, featureFlag = null, fallback = false }) => {
  if (plan[key] !== undefined && plan[key] !== null) return Boolean(plan[key]);
  if (caps[key] !== undefined && caps[key] !== null) return Boolean(caps[key]);
  if (featureFlag) return features.includes(featureFlag);
  return fallback;
};

async function migrateCollection(name, items, handler) {
  const list = ensureArray(items);
  let migrated = 0;
  for (const item of list) {
    try {
      const result = await handler(item);
      if (result !== false) migrated += 1;
    } catch (err) {
      console.error(`[${name}] Failed for record id=${item && item.id ? item.id : 'unknown'}: ${err.message}`);
    }
  }
  console.log(`[${name}] Migrated ${migrated}/${list.length}`);
}

async function migrateTenants(tenants = []) {
  await migrateCollection('tenants', tenants, async (tenant) => {
    if (!tenant?.id) {
      console.warn('[tenants] skipped record without id', tenant);
      return false;
    }
    const payload = clean({
      id: tenant.id,
      name: tenant.name || tenant.id,
      contactEmail: tenant.contactEmail || null,
      planId: tenant.planId || null,
      status: tenant.status || null,
      createdAt: toDate(tenant.createdAt),
      updatedAt: toDate(tenant.updatedAt ?? tenant.createdAt),
      deletedAt: toDate(tenant.deletedAt),
    });
    await prisma.tenant.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateUsers(users = []) {
  await migrateCollection('users', users, async (user) => {
    if (!user?.id || !user?.email) {
      console.warn('[users] skipped record without required id/email', user);
      return false;
    }
    const payload = clean({
      id: user.id,
      name: user.name || null,
      email: user.email,
      passwordHash: user.passwordHash,
      role: user.role || 'business_user',
      tenantId: user.tenantId || null,
      createdAt: toDate(user.createdAt),
      updatedAt: toDate(user.updatedAt ?? user.createdAt),
      lastLogin: toDate(user.lastLogin),
      deletedAt: toDate(user.deletedAt),
    });
    await prisma.user.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateLocations(locations = []) {
  await migrateCollection('locations', locations, async (location) => {
    if (!location?.id || !location?.tenantId) {
      console.warn('[locations] skipped record without required id/tenantId', location);
      return false;
    }
    const payload = clean({
      id: location.id,
      tenantId: location.tenantId,
      name: location.name || location.id,
      address: location.address || null,
      timezone: location.timezone || null,
      isActive: location.isActive !== undefined ? Boolean(location.isActive) : true,
      createdAt: toDate(location.createdAt),
      updatedAt: toDate(location.updatedAt ?? location.createdAt),
    });
    await prisma.location.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateRegisters(registers = []) {
  await migrateCollection('registers', registers, async (register) => {
    if (!register?.id || !register?.tenantId || !register?.locationId) {
      console.warn('[registers] skipped record without required id/tenantId/locationId', register);
      return false;
    }
    const payload = clean({
      id: register.id,
      tenantId: register.tenantId,
      locationId: register.locationId,
      name: register.name || register.id,
      status: register.status || null,
      apiKey: register.apiKey || null,
      createdAt: toDate(register.createdAt),
      updatedAt: toDate(register.updatedAt ?? register.createdAt),
    });
    await prisma.register.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateCameras(cameras = []) {
  await migrateCollection('cameras', cameras, async (camera) => {
    if (!camera?.id || !camera?.tenantId || !camera?.locationId) {
      console.warn('[cameras] skipped record without required id/tenantId/locationId', camera);
      return false;
    }
    const payload = clean({
      id: camera.id,
      tenantId: camera.tenantId,
      locationId: camera.locationId,
      registerId: camera.registerId || null,
      name: camera.name || camera.id,
      ingestProtocol: camera.ingestProtocol || null,
      ingestKey: camera.ingestKey || null,
      streamUrl: camera.streamUrl || null,
      preRollMs: toNumber(camera.preRollMs),
      postRollMs: toNumber(camera.postRollMs),
      status: camera.status || null,
      lastHeartbeatAt: toDate(camera.lastHeartbeatAt),
      createdAt: toDate(camera.createdAt),
      updatedAt: toDate(camera.updatedAt ?? camera.createdAt),
    });
    await prisma.camera.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateCameraMappings(mappings = []) {
  await migrateCollection('cameraMappings', mappings, async (mapping) => {
    if (!mapping?.id || !mapping?.tenantId || !mapping?.cameraId || !mapping?.registerId) {
      console.warn('[cameraMappings] skipped record without required id/tenantId/cameraId/registerId', mapping);
      return false;
    }
    const payload = clean({
      id: mapping.id,
      tenantId: mapping.tenantId,
      cameraId: mapping.cameraId,
      registerId: mapping.registerId,
      registerLabel: mapping.registerLabel || null,
      notes: mapping.notes || null,
      createdAt: toDate(mapping.createdAt),
      updatedAt: toDate(mapping.updatedAt ?? mapping.createdAt),
    });
    await prisma.cameraMapping.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateRegisterPosMappings(mappings = []) {
  await migrateCollection('registerPosMappings', mappings, async (mapping) => {
    if (!mapping?.id || !mapping?.tenantId || !mapping?.registerId) {
      console.warn('[registerPosMappings] skipped record without required id/tenantId/registerId', mapping);
      return false;
    }
    const payload = clean({
      id: mapping.id,
      tenantId: mapping.tenantId,
      cameraId: mapping.cameraId || null,
      registerId: mapping.registerId,
      provider: mapping.provider || null,
      externalRegisterId: mapping.externalRegisterId || null,
      registerLabel: mapping.registerLabel || null,
      config: parseJsonField(mapping.config) || mapping.config || null,
      notes: mapping.notes || null,
      createdAt: toDate(mapping.createdAt),
      updatedAt: toDate(mapping.updatedAt ?? mapping.createdAt),
    });
    await prisma.registerPosMapping.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateCashiers(cashiers = []) {
  await migrateCollection('cashiers', cashiers, async (cashier) => {
    if (!cashier?.id || !cashier?.tenantId || !cashier?.name) {
      console.warn('[cashiers] skipped record without required id/tenantId/name', cashier);
      return false;
    }
    const payload = clean({
      id: cashier.id,
      tenantId: cashier.tenantId,
      locationId: cashier.locationId || null,
      registerId: cashier.registerId || null,
      name: cashier.name,
      employeeId: cashier.employeeId || null,
      status: cashier.status || null,
      assignedRegisters: cashier.assignedRegisters || [],
      createdAt: toDate(cashier.createdAt),
      updatedAt: toDate(cashier.updatedAt ?? cashier.createdAt),
    });
    await prisma.cashier.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateSubscriptions(subscriptions = []) {
  await migrateCollection('subscriptions', subscriptions, async (sub) => {
    if (!sub?.id || !sub?.tenantId || !sub?.planId) {
      console.warn('[subscriptions] skipped record without required id/tenantId/planId', sub);
      return false;
    }
    const payload = clean({
      id: sub.id,
      tenantId: sub.tenantId,
      planId: sub.planId,
      status: sub.status || 'active',
      billingMethod: sub.billingMethod || null,
      billingCycleDays: toNumber(sub.billingCycleDays),
      notes: sub.notes || null,
      trialEndDate: toDate(sub.trialEndDate),
      startsAt: toDate(sub.startsAt || sub.createdAt),
      endsAt: toDate(sub.endsAt),
      nextBillingDate: toDate(sub.nextBillingDate),
      createdAt: toDate(sub.createdAt),
      updatedAt: toDate(sub.updatedAt ?? sub.createdAt),
    });
    await prisma.subscription.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migratePosEvents(events = []) {
  await migrateCollection('posEvents', events, async (event) => {
    if (!event?.id || !event?.tenantId || !event?.locationId || !event?.registerId || !event?.timestamp) {
      console.warn('[posEvents] skipped record without required id/tenantId/locationId/registerId/timestamp', event);
      return false;
    }
    const payload = clean({
      id: event.id,
      tenantId: event.tenantId,
      locationId: event.locationId,
      registerId: event.registerId,
      cashierId: event.cashierId || null,
      eventType: event.eventType || 'unknown',
      amount: toNumber(event.amount),
      metadata: parseJsonField(event.metadata) || event.metadata || null,
      timestamp: toDate(event.timestamp),
    });
    await prisma.posEvent.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateSuspiciousEvents(events = []) {
  await migrateCollection('suspiciousEvents', events, async (event) => {
    if (!event?.id || !event?.tenantId || !event?.locationId || !event?.registerId || !event?.timestamp) {
      console.warn('[suspiciousEvents] skipped record without required id/tenantId/locationId/registerId/timestamp', event);
      return false;
    }

    const extras = clean({
      stillFrameStorageKeys: event.stillFrameStorageKeys,
      clipDurationSeconds: event.clipDurationSeconds,
      clipPreRollMs: event.clipPreRollMs,
      clipPostRollMs: event.clipPostRollMs,
    });
    const aiLabels = parseJsonField(event.aiLabels) || event.aiLabels || null;
    const mergedAiLabels = Object.keys(extras).length
      ? { ...(aiLabels || {}), ...extras }
      : aiLabels;

    const payload = clean({
      id: event.id,
      tenantId: event.tenantId,
      locationId: event.locationId,
      registerId: event.registerId,
      cameraId: event.cameraId || null,
      cashierId: event.cashierId || null,
      posEventId: event.posEventId || null,
      type: event.type || 'unknown',
      confidenceScore: event.confidenceScore !== undefined ? Number(event.confidenceScore) : null,
      videoClipUrl: event.videoClipUrl || null,
      thumbnailUrl: event.thumbnailUrl || null,
      clipStorageKey: event.clipStorageKey || null,
      thumbnailStorageKey: event.thumbnailStorageKey || null,
      status: event.status || null,
      notes: event.notes || null,
      timestamp: toDate(event.timestamp),
      processingMs: toNumber(event.processingMs),
      aiLabels: mergedAiLabels || null,
      aiSummary: event.aiSummary || null,
      aiDemo: event.aiDemo !== undefined ? Boolean(event.aiDemo) : undefined,
      aiLastUpdatedAt: toDate(event.aiLastUpdatedAt),
    });
    await prisma.suspiciousEvent.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateAiAnalyses(analyses = []) {
  await migrateCollection('aiAnalyses', analyses, async (analysis) => {
    if (!analysis?.id || !analysis?.tenantId || !analysis?.suspiciousEventId) {
      console.warn('[aiAnalyses] skipped record without required id/tenantId/suspiciousEventId', analysis);
      return false;
    }
    const payload = clean({
      id: analysis.id,
      tenantId: analysis.tenantId,
      suspiciousEventId: analysis.suspiciousEventId,
      sourceType: analysis.sourceType || null,
      sourceId: analysis.sourceId || null,
      status: analysis.status || null,
      riskLevel: analysis.riskLevel || null,
      summary: analysis.summary || null,
      notes: analysis.notes || null,
      provider: analysis.provider || null,
      providerJobId: analysis.providerJobId || null,
      providerTaskId: analysis.providerTaskId || null,
      startedAt: toDate(analysis.startedAt),
      completedAt: toDate(analysis.completedAt),
      createdAt: toDate(analysis.createdAt),
      createdByUserId: analysis.createdByUserId || null,
      summaryText: analysis.summaryText || null,
      highRiskCount: toNumber(analysis.highRiskCount),
      mediumRiskCount: toNumber(analysis.mediumRiskCount),
      lowRiskCount: toNumber(analysis.lowRiskCount),
    });
    await prisma.aiAnalysis.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateAiAnalysisItems(items = []) {
  await migrateCollection('aiAnalysisItems', items, async (item) => {
    if (!item?.id || !item?.tenantId || !item?.aiAnalysisId || !item?.suspiciousEventId || !item?.eventTimestamp) {
      console.warn('[aiAnalysisItems] skipped record missing required fields', item);
      return false;
    }
    const payload = clean({
      id: item.id,
      tenantId: item.tenantId,
      aiAnalysisId: item.aiAnalysisId,
      suspiciousEventId: item.suspiciousEventId,
      cameraId: item.cameraId || null,
      registerId: item.registerId || null,
      posEventId: item.posEventId || null,
      behaviorType: item.behaviorType || 'unknown',
      riskCategory: item.riskCategory || 'unknown',
      riskLevel: item.riskLevel || null,
      label: item.label || null,
      description: item.description || null,
      riskScore: toNumber(item.riskScore),
      eventTimestamp: toDate(item.eventTimestamp),
      clipId: item.clipId || null,
      startOffsetSeconds: toNumber(item.startOffsetSeconds ?? item.startOffsetSec),
      endOffsetSeconds: toNumber(item.endOffsetSeconds ?? item.endOffsetSec),
      frameStart: toNumber(item.frameStart),
      frameEnd: toNumber(item.frameEnd),
      confidence: item.confidence !== undefined ? Number(item.confidence) : null,
      notes: item.notes || null,
      payload: parseJsonField(item.payload) || item.payload || null,
      visionCustomerPresent: item.visionCustomerPresent,
      visionCashVisible: item.visionCashVisible,
      visionDrawerOpenVisible: item.visionDrawerOpenVisible,
      visionHandToDrawerOrTill: item.visionHandToDrawerOrTill,
      visionHandToPocketOrBody: item.visionHandToPocketOrBody,
      visionHandToCustomer: item.visionHandToCustomer,
      visionNotes: item.visionNotes || null,
      visionStatus: item.visionStatus || null,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt ?? item.createdAt),
    });
    await prisma.aiAnalysisItem.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateAlertRules(rules = []) {
  await migrateCollection('alertRules', rules, async (rule) => {
    if (!rule?.id || !rule?.tenantId || !rule?.type) {
      console.warn('[alertRules] skipped record without required id/tenantId/type', rule);
      return false;
    }
    const payload = clean({
      id: rule.id,
      tenantId: rule.tenantId,
      type: rule.type,
      threshold: toNumber(rule.threshold) ?? 0,
      channels: parseJsonField(rule.channels) || rule.channels || null,
      isActive: rule.isActive !== undefined ? Boolean(rule.isActive) : true,
      severity: rule.severity || null,
      createdAt: toDate(rule.createdAt),
    });
    await prisma.alertRule.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migratePaymentRecords(records = []) {
  await migrateCollection('paymentRecords', records, async (record) => {
    if (!record?.id || !record?.tenantId || !record?.planId) {
      console.warn('[paymentRecords] skipped record without required id/tenantId/planId', record);
      return false;
    }
    const payload = clean({
      id: record.id,
      tenantId: record.tenantId,
      planId: record.planId,
      amountCents: toNumber(record.amountCents) ?? 0,
      currency: record.currency || null,
      status: record.status || null,
      type: record.type || null,
      method: record.method || null,
      reference: record.reference || null,
      notes: record.notes || null,
      createdAt: toDate(record.createdAt),
    });
    await prisma.paymentRecord.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateNotificationLogs(logs = []) {
  await migrateCollection('notificationLogs', logs, async (log) => {
    if (!log?.id || !log?.tenantId || !log?.channel) {
      console.warn('[notificationLogs] skipped record without required id/tenantId/channel', log);
      return false;
    }
    const payload = clean({
      id: log.id,
      tenantId: log.tenantId,
      channel: log.channel,
      severity: log.severity || null,
      subject: log.subject || null,
      body: log.body || null,
      providerReady: log.providerReady !== undefined ? Boolean(log.providerReady) : undefined,
      result: log.result || null,
      createdAt: toDate(log.createdAt),
    });
    await prisma.notificationLog.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateNotificationJobs(jobs = []) {
  await migrateCollection('notificationJobs', jobs, async (job) => {
    if (!job?.id || !job?.tenantId || !job?.type || !job?.channels) {
      console.warn('[notificationJobs] skipped record without required id/tenantId/type/channels', job);
      return false;
    }
    const payload = clean({
      id: job.id,
      tenantId: job.tenantId,
      alertRuleId: job.alertRuleId || null,
      eventId: job.eventId || null,
      type: job.type,
      channels: job.channels,
      status: job.status || 'pending',
      error: job.error || null,
      createdAt: toDate(job.createdAt),
      updatedAt: toDate(job.updatedAt ?? job.createdAt),
    });
    await prisma.notificationJob.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateNotificationUsage(usages = []) {
  await migrateCollection('notificationUsage', usages, async (usage) => {
    if (!usage?.id || !usage?.tenantId || !usage?.date) {
      console.warn('[notificationUsage] skipped record without required id/tenantId/date', usage);
      return false;
    }
    const payload = clean({
      id: usage.id,
      tenantId: usage.tenantId,
      date: usage.date,
      instantCount: toNumber(usage.instantCount) ?? 0,
      digestCount: toNumber(usage.digestCount) ?? 0,
      updatedAt: toDate(usage.updatedAt ?? usage.createdAt),
    });
    await prisma.notificationUsage.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateDigestLogs(logs = []) {
  await migrateCollection('digestLogs', logs, async (log) => {
    if (!log?.id || !log?.tenantId || !log?.type) {
      console.warn('[digestLogs] skipped record without required id/tenantId/type', log);
      return false;
    }
    const payload = clean({
      id: log.id,
      tenantId: log.tenantId,
      type: log.type,
      sentAt: toDate(log.sentAt ?? log.createdAt),
      meta: parseJsonField(log.meta) || log.meta || null,
    });
    await prisma.digestLog.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateClip12LabsMetas(items = []) {
  await migrateCollection('clip12LabsMetas', items, async (item) => {
    if (!item?.id || !item?.tenantId || !item?.clipUrl) {
      console.warn('[clip12LabsMetas] skipped record missing required fields', item);
      return false;
    }
    const payload = clean({
      id: item.id,
      tenantId: item.tenantId,
      clipUrl: item.clipUrl,
      indexId: item.indexId || null,
      assetId: item.assetId || null,
      taskId: item.taskId || null,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt ?? item.createdAt),
    });
    await prisma.clip12LabsMeta.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateAnalyzeRunLogs(logs = []) {
  await migrateCollection('analyzeRunLogs', logs, async (log) => {
    if (!log?.id || !log?.tenantId || !log?.suspiciousEventId) {
      console.warn('[analyzeRunLogs] skipped record missing required id/tenantId/suspiciousEventId', log);
      return false;
    }
    const payload = clean({
      id: log.id,
      tenantId: log.tenantId,
      suspiciousEventId: log.suspiciousEventId,
      clipUrl: log.clipUrl || null,
      mode: log.mode || null,
      usedPos: log.usedPos !== undefined ? Boolean(log.usedPos) : undefined,
      usedVision: log.usedVision !== undefined ? Boolean(log.usedVision) : undefined,
      usedTwelveLabs: log.usedTwelveLabs !== undefined ? Boolean(log.usedTwelveLabs) : undefined,
      posIncidentCount: toNumber(log.posIncidentCount),
      visionIncidentCount: toNumber(log.visionIncidentCount),
      twelveLabsIncidentCount: toNumber(log.twelveLabsIncidentCount),
      totalIncidentCount: toNumber(log.totalIncidentCount),
      startedAt: toDate(log.startedAt),
      completedAt: toDate(log.completedAt),
      totalDurationMs: toNumber(log.totalDurationMs),
      posPhaseDurationMs: toNumber(log.posPhaseDurationMs),
      visionPhaseDurationMs: toNumber(log.visionPhaseDurationMs),
      twelveLabsPhaseDurationMs: toNumber(log.twelveLabsPhaseDurationMs),
    });
    await prisma.analyzeRunLog.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateTwelveLabsUsageLogs(logs = []) {
  await migrateCollection('twelveLabsUsageLogs', logs, async (log) => {
    if (!log?.id || !log?.tenantId || !log?.suspiciousEventId || !log?.behaviorKey) {
      console.warn('[twelveLabsUsageLogs] skipped record missing required fields', log);
      return false;
    }
    const payload = clean({
      id: log.id,
      tenantId: log.tenantId,
      suspiciousEventId: log.suspiciousEventId,
      clipUrl: log.clipUrl || null,
      behaviorKey: log.behaviorKey,
      risk: log.risk || null,
      segmentCount: toNumber(log.segmentCount),
      startedAt: toDate(log.startedAt),
      completedAt: toDate(log.completedAt),
      durationMs: toNumber(log.durationMs),
      mode: log.mode || null,
      indexId: log.indexId || null,
      assetId: log.assetId || null,
      taskId: log.taskId || null,
    });
    await prisma.twelveLabsUsageLog.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateCameraHeartbeats(heartbeats = []) {
  await migrateCollection('cameraHeartbeats', heartbeats, async (hb) => {
    if (!hb?.id || !hb?.tenantId || !hb?.cameraId || !hb?.lastSeenAt) {
      console.warn('[cameraHeartbeats] skipped record missing required id/tenantId/cameraId/lastSeenAt', hb);
      return false;
    }
    const payload = clean({
      id: hb.id,
      tenantId: hb.tenantId,
      cameraId: hb.cameraId,
      status: hb.status || null,
      lastSeenAt: toDate(hb.lastSeenAt),
      meta: parseJsonField(hb.meta) || hb.meta || null,
      createdAt: toDate(hb.createdAt),
    });
    await prisma.cameraHeartbeat.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

async function migrateCameraDetections(detections = []) {
  await migrateCollection('cameraDetections', detections, async (det) => {
    if (!det?.id || !det?.tenantId || !det?.cameraId || !det?.timestamp) {
      console.warn('[cameraDetections] skipped record missing required id/tenantId/cameraId/timestamp', det);
      return false;
    }
    const payload = clean({
      id: det.id,
      tenantId: det.tenantId,
      cameraId: det.cameraId,
      suspiciousEventId: det.suspiciousEventId || null,
      posEventId: det.posEventId || null,
      type: det.type || null,
      confidence: det.confidence !== undefined ? Number(det.confidence) : null,
      timestamp: toDate(det.timestamp),
      payload: parseJsonField(det.payload) || det.payload || null,
      createdAt: toDate(det.createdAt),
      registerId: det.registerId || null,
    });
    await prisma.cameraDetection.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}

function warnUnmappedCollections(db, handledKeys) {
  const unknownKeys = Object.keys(db || {}).filter((key) => !handledKeys.has(key));
  unknownKeys.forEach((key) => {
    console.warn(`Skipping collection ${key}: no Prisma model found. Items: ${Array.isArray(db[key]) ? db[key].length : typeof db[key]}`);
  });
}

async function main() {
  console.log('Starting JSON -> Postgres migration...');
  const dbPath = path.join(__dirname, '..', 'data', 'db.json');
  if (!fs.existsSync(dbPath)) {
    console.error('db.json not found at', dbPath);
    process.exit(1);
  }

  const raw = fs.readFileSync(dbPath, 'utf8');
  const db = JSON.parse(raw);

  // Run in dependency-safe order
  await migratePlans(db.plans);
  await migrateTenants(db.tenants);
  await migrateUsers(db.users);
  await migrateLocations(db.locations);
  await migrateRegisters(db.registers);
  await migrateCameras(db.cameras);
  await migrateCameraMappings(db.cameraMappings);
  await migrateRegisterPosMappings(db.registerPosMappings);
  await migrateCashiers(db.cashiers);
  await migrateSubscriptions(db.subscriptions);
  await migratePosEvents(db.posEvents);
  await migrateSuspiciousEvents(db.suspiciousEvents);
  await migrateAiAnalyses(db.aiAnalyses);
  await migrateAiAnalysisItems(db.aiAnalysisItems);
  await migrateAlertRules(db.alertRules);
  await migratePaymentRecords(db.paymentRecords);
  await migrateNotificationLogs(db.notificationLogs);
  await migrateNotificationJobs(db.notificationJobs);
  await migrateNotificationUsage(db.notificationUsage);
  await migrateDigestLogs(db.digestLogs);
  await migrateClip12LabsMetas(db.clip12LabsMetas || db.clip12LabsMeta);
  await migrateAnalyzeRunLogs(db.analyzeRunLogs);
  await migrateTwelveLabsUsageLogs(db.twelveLabsUsageLogs);
  await migrateCameraHeartbeats(db.cameraHeartbeats);
  await migrateCameraDetections(db.cameraDetections);

  const handledKeys = new Set([
    'plans',
    'tenants',
    'users',
    'locations',
    'registers',
    'cameras',
    'cameraMappings',
    'registerPosMappings',
    'cashiers',
    'subscriptions',
    'posEvents',
    'suspiciousEvents',
    'aiAnalyses',
    'aiAnalysisItems',
    'alertRules',
    'paymentRecords',
    'notificationLogs',
    'notificationJobs',
    'notificationUsage',
    'digestLogs',
    'clip12LabsMetas',
    'clip12LabsMeta',
    'analyzeRunLogs',
    'twelveLabsUsageLogs',
    'cameraHeartbeats',
    'cameraDetections',
  ]);
  warnUnmappedCollections(db, handledKeys);

  console.log('Migration complete.');
}

main()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

async function migratePlans(plans = []) {
  await migrateCollection('plans', plans, async (plan) => {
    if (!plan?.id) {
      console.warn('[plans] skipped record without id', plan);
      return false;
    }

    const featuresArr = normalizeFeatures(plan.features);
    const caps = parseJsonField(plan.capabilities) || plan.capabilities || {};
    const parsedLimits = parseJsonField(plan.limits) || plan.limits || {};
    const limits = typeof parsedLimits === 'object' && parsedLimits !== null ? { ...parsedLimits } : {};

    // Preserve additional metadata inside limits so nothing is discarded.
    if (plan.currency && limits.currency === undefined) limits.currency = plan.currency;
    if (plan.maxRegistersPerLocation !== undefined && limits.registers === undefined) {
      limits.registers = plan.maxRegistersPerLocation;
    }
    if (plan.maxCamerasPerLocation !== undefined && limits.cameras === undefined) {
      limits.cameras = plan.maxCamerasPerLocation;
    }
    if (plan.maxLocations !== undefined && limits.locations === undefined) {
      limits.locations = plan.maxLocations;
    }
    if (plan.maxUsers !== undefined && limits.users === undefined) {
      limits.users = plan.maxUsers;
    }
    if (plan.monthlyAnalyzeLimit !== undefined && limits.monthlyAnalyzeLimit === undefined) {
      limits.monthlyAnalyzeLimit = plan.monthlyAnalyzeLimit;
    }
    if (plan.monthlyTwelveLabsMinutes !== undefined && limits.monthlyTwelveLabsMinutes === undefined) {
      limits.monthlyTwelveLabsMinutes = plan.monthlyTwelveLabsMinutes;
    }

    const maxCamerasPerLocation = toNumber(
      plan.maxCamerasPerLocation ?? plan.maxCameraPerLocation ?? limits.cameras,
    );
    const payload = clean({
      id: plan.id,
      name: plan.name || plan.id,
      price: toNumber(plan.price),
      features: featuresArr.length ? JSON.stringify(featuresArr) : plan.features ? String(plan.features) : null,
      limits,
      isActive: plan.isActive !== false,
      canUseAnalyze: pickBool({ plan, caps, features: featuresArr, key: 'canUseAnalyze', fallback: false }),
      canUseTwelveLabs: pickBool({
        plan,
        caps,
        features: featuresArr,
        key: 'canUseTwelveLabs',
        featureFlag: 'twelve-labs',
        fallback: false,
      }),
      canUseWhatsAppAlerts: pickBool({
        plan,
        caps,
        features: featuresArr,
        key: 'canUseWhatsAppAlerts',
        featureFlag: 'whatsapp-alerts',
        fallback: false,
      }),
      canUseKnowledgeBase: pickBool({
        plan,
        caps,
        features: featuresArr,
        key: 'canUseKnowledgeBase',
        featureFlag: 'knowledge-base-ai',
        fallback: false,
      }),
      canUseReports: pickBool({
        plan,
        caps,
        features: featuresArr,
        key: 'canUseReports',
        featureFlag: 'reports',
        fallback: false,
      }),
      canUseAiSummaries: pickBool({
        plan,
        caps,
        features: featuresArr,
        key: 'canUseAiSummaries',
        featureFlag: 'ai-summaries',
        fallback: false,
      }),
      maxLocations: toNumber(plan.maxLocations ?? limits.locations),
      maxCameraPerLocation: maxCamerasPerLocation,
      maxCamerasPerLocation,
      maxRegistersPerLocation: toNumber(plan.maxRegistersPerLocation ?? limits.registers),
      maxUsers: toNumber(plan.maxUsers ?? limits.users),
      monthlyAnalyzeLimit: toNumber(plan.monthlyAnalyzeLimit ?? limits.monthlyAnalyzeLimit),
      monthlyTwelveLabsMinutes: toNumber(
        plan.monthlyTwelveLabsMinutes ?? limits.monthlyTwelveLabsMinutes,
      ),
      createdAt: toDate(plan.createdAt),
      updatedAt: toDate(plan.updatedAt ?? plan.createdAt),
    });

    await prisma.plan.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
  });
}
