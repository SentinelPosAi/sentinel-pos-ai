const path = require('path');
const { v4: uuid } = require('uuid');
const { db, save } = require('../data/store');
const {
  BEHAVIOR_RISK_MAP,
  behaviorLabelFor,
  getBehaviorTypes,
  normalizeRiskCategory,
} = require('../config/behaviorTypes');
const { runBehaviorDetectors, mergeDetections } = require('../detectors/runBehaviorDetectors');
const { classify12LabsEventsToBehaviorTypes } = require('../detectors/classify12LabsEvents');
const { getRiskScoreForBehavior } = require('../policies/riskScorePolicy');
const { visionConfig, visionAvailable } = require('../config/visionConfig');
const { sampleFramesAroundEvent } = require('./frameSamplingService');
const { analyzeIncidentFramesWithVision } = require('./visionAnalysisService');
const {
  generateClipArtifacts,
  DEFAULT_PRE_ROLL_MS,
  DEFAULT_POST_ROLL_MS,
} = require('./visionPipeline');
const { resolveCamera } = require('../utils/cameraResolver');
const {
  isTwelveLabsEnabled,
  ensureIndex,
  ingestClipByUrl,
  waitForAssetReady,
  searchVideoForQuery,
  getOrCreateClipMeta,
  updateClipMetaIds,
  getTwelveLabsConfig,
  submitAnalysisJob,
  parseAnalysisResult,
  preflightTwelveLabsConnectivity,
  getTwelveLabsAvailability,
} = require('./twelveLabsService');
const { TWELVE_LABS_BEHAVIOR_QUERIES } = require('../config/twelveLabsBehaviorQueries');
const {
  getAnalyzeMode,
  getTwelveLabsMaxBehaviorQueriesPerAnalyze,
  getTwelveLabsMaxAnalyzeRunsPerTenantPerDay,
  getTwelveLabsTestModeMaxBehaviors,
  getTwelveLabsTestModeMaxClipSeconds,
  getTwelveLabsMaxClipSeconds,
} = require('../config/analysisConfig');
const {
  startAnalyzeRunLog,
  updateAnalyzeRunLog,
  listAnalyzeRunLogs,
  countDailyTwelveLabsAnalyzeRuns,
  createUsageLog,
  completeUsageLog,
} = require('./analyzeLogService');
const { buildAnalysisSummary } = require('../utils/summary');
const { getMp4DurationSeconds } = require('../utils/getMp4DurationSeconds');
const { getCapabilitiesForContext, getPlanCapabilities, resolvePlan } = require('../utils/plans');
const { logger } = require('../utils/logger');
const { mergeOverlappingIncidents } = require('../utils/incidents');
const { processIncidentsForAlerts } = require('./alertsService');
const { createIncidentNotification } = require('./notificationsService');
const { evaluateSignalQuality } = require('./signalQualityEngine');
const { decideNotification } = require('./notificationPolicy');
const { buildHybridSegments, investigateSegments } = require('./hybridSegmentHelper');

const POS_WINDOW_MINUTES = parseInt(process.env.ANALYSIS_POS_WINDOW_MINUTES || '120', 10);
const POS_WINDOW_MS = POS_WINDOW_MINUTES * 60 * 1000;

const SUSPICIOUS_BEHAVIOR_MAP = {
  drawer_no_sale: 'DRAWER_OPEN_NO_SALE',
  excessive_refunds: 'EXCESSIVE_REFUNDS',
  suspicious_refund_pattern: 'SUSPICIOUS_REFUND_PATTERN',
  unscanned_item: 'SWEETHEARTING',
  void_after_customer_leaves: 'VOID_AFTER_CUSTOMER_LEAVES',
};

const TWELVE_LABS_BEHAVIOR_CAPS = Object.fromEntries(
  TWELVE_LABS_BEHAVIOR_QUERIES.map((q) => [q.behaviorKey, q.maxSegments || 3]),
);

const RISK_PRIORITY = { HIGH: 3, MEDIUM: 2, LOW: 1 };

function ensureArrays() {
  if (!Array.isArray(db.aiAnalyses)) db.aiAnalyses = [];
  if (!Array.isArray(db.aiAnalysisItems)) db.aiAnalysisItems = [];
}

async function checkAnalyzeLimits(tenantId, repos) {
  const plan = resolvePlan({ tenantId });
  const caps = getPlanCapabilities(plan);
  const limit = Number(caps.analyzeRunsPerMonth || caps.monthlyAnalyzeLimit || 0);
  if (!limit || limit <= 0) return;
  const { start, end } = getMonthWindow();
  const logs = await listAnalyzeRunLogs({ tenantId, dateFrom: start.toISOString(), dateTo: end.toISOString() }, { page: 1, limit: 10000 });
  const count = logs.items ? logs.items.length : 0;
  if (count >= limit) {
    const err = new Error('Analyze quota exceeded for your current plan.');
    err.status = 402;
    err.code = 'ANALYZE_LIMIT_REACHED';
    err.details = { tenantId, monthlyLimit: limit, used: count };
    throw err;
  }
}

async function checkTwelveLabsLimits(tenantId) {
  const plan = resolvePlan({ tenantId });
  const caps = getPlanCapabilities(plan);
  const limit = Number(caps.twelveLabsQueriesPerMonth || 0);
  if (!limit || limit <= 0) return;
  const { start, end } = getMonthWindow();
  const usage = await listTwelveLabsUsageLogs({ tenantId, dateFrom: start.toISOString(), dateTo: end.toISOString() }, { page: 1, limit: 20000 });
  const count = usage.items ? usage.items.length : 0;
  if (count >= limit) {
    const err = new Error('12Labs quota exceeded for your current plan.');
    err.status = 402;
    err.code = 'TWELVE_LABS_LIMIT_REACHED';
    err.details = { tenantId, monthlyLimit: limit, used: count };
    throw err;
  }
}

async function assertAnalyzeQuotaForTenant(tenantId) {
  if (!tenantId) return;
  let capabilities = null;
  if (typeof getCapabilitiesForContext === 'function') {
    capabilities = getCapabilitiesForContext({ tenantId });
  }
  if (!capabilities) {
    const plan = resolvePlan({ tenantId });
    capabilities = plan ? getPlanCapabilities(plan) : {};
  }
  capabilities = capabilities || {};
  const limit = Number.isFinite(Number(capabilities.monthlyAnalyzeLimit))
    ? Number(capabilities.monthlyAnalyzeLimit)
    : Infinity;
  if (!Number.isFinite(limit) || limit <= 0) return;
  const { start, end } = getMonthWindow();
  const analyzeRuns = ensureAnalyzeRunLogs().filter((run) => {
    return run.tenantId === tenantId && run.timestamp >= start && run.timestamp < end;
  });
  if (analyzeRuns.length >= limit) {
    const err = new Error('Analyze quota exceeded for your current plan.');
    err.status = 402;
    err.code = 'ANALYZE_QUOTA_EXCEEDED';
    err.details = { tenantId, monthlyLimit: limit, used: analyzeRuns.length };
    throw err;
  }
}

const baseLog = logger.child({ scope: 'analysis' });
function log(tag, meta = {}) {
  const level = String(tag).includes('ERROR') ? 'warn' : 'info';
  baseLog[level](tag, meta);
}

function pickHigherRisk(a = 'LOW', b = 'LOW') {
  return (RISK_PRIORITY[a] || 0) >= (RISK_PRIORITY[b] || 0) ? a : b;
}

function overlapRatio(segA, segB) {
  const start = Math.max(segA.startOffsetSeconds, segB.startOffsetSeconds);
  const end = Math.min(segA.endOffsetSeconds, segB.endOffsetSeconds);
  const overlap = Math.max(0, end - start);
  const shorter = Math.min(
    segA.endOffsetSeconds - segA.startOffsetSeconds,
    segB.endOffsetSeconds - segB.startOffsetSeconds,
  );
  if (shorter <= 0) return 0;
  return overlap / shorter;
}

function prepareTwelveLabsSegments(rawSegments = [], clipDurationSeconds = null, capMap = {}) {
  const cleaned = rawSegments
    .map((seg) => {
      const start = Number(seg.startOffsetSeconds);
      const end = Number(seg.endOffsetSeconds);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
      const startOffsetSeconds = Math.max(0, start);
      const cappedEnd = clipDurationSeconds !== null && clipDurationSeconds !== undefined
        ? Math.min(clipDurationSeconds, end)
        : end;
      if (!Number.isFinite(cappedEnd)) return null;
      if (cappedEnd <= startOffsetSeconds) return null;
      return {
        ...seg,
        startOffsetSeconds,
        endOffsetSeconds: cappedEnd,
        risk: normalizeRiskCategory(seg.risk || 'LOW'),
      };
    })
    .filter(Boolean);

  const grouped = cleaned.reduce((acc, seg) => {
    acc[seg.behaviorKey] = acc[seg.behaviorKey] || [];
    acc[seg.behaviorKey].push(seg);
    return acc;
  }, {});

  const merged = [];
  Object.entries(grouped).forEach(([behaviorKey, segments]) => {
    segments.sort((a, b) => a.startOffsetSeconds - b.startOffsetSeconds);
    const collapsed = [];
    segments.forEach((seg) => {
      const last = collapsed[collapsed.length - 1];
      if (last && overlapRatio(last, seg) > 0.7) {
        collapsed[collapsed.length - 1] = {
          ...last,
          startOffsetSeconds: Math.min(last.startOffsetSeconds, seg.startOffsetSeconds),
          endOffsetSeconds: Math.max(last.endOffsetSeconds, seg.endOffsetSeconds),
          risk: pickHigherRisk(last.risk, seg.risk),
          confidence: Math.max(last.confidence || 0, seg.confidence || 0) || null,
          label: last.label || seg.label || null,
          notes: seg.notes || last.notes || `12Labs: ${behaviorKey} (merged)`,
        };
      } else {
        collapsed.push(seg);
      }
    });

    const cap = Math.max(1, capMap[behaviorKey] || segments[0]?.maxSegments || 3);
    collapsed
      .sort((a, b) => {
        const riskDelta = (RISK_PRIORITY[b.risk] || 0) - (RISK_PRIORITY[a.risk] || 0);
        if (riskDelta) return riskDelta;
        const durA = (a.endOffsetSeconds - a.startOffsetSeconds);
        const durB = (b.endOffsetSeconds - b.startOffsetSeconds);
        if (durB !== durA) return durB - durA;
        return a.startOffsetSeconds - b.startOffsetSeconds;
      })
      .slice(0, cap)
      .sort((a, b) => a.startOffsetSeconds - b.startOffsetSeconds)
      .forEach((seg) => merged.push(seg));
  });

  return merged.sort((a, b) => a.startOffsetSeconds - b.startOffsetSeconds);
}

function sleep(ms = 300) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clipOffsets(eventTimestamp, event) {
  const clipDurationMs = Number(event.clipDurationSeconds || 0) * 1000;
  const preRollMs = Number(event.clipPreRollMs || 0);
  const anchorTs = new Date(event.timestamp || Date.now()).getTime();
  const clipStart = anchorTs - preRollMs;
  const incidentTs = new Date(eventTimestamp || event.timestamp || Date.now()).getTime();
  const delta = Math.max(0, incidentTs - clipStart);
  const startOffsetSeconds = parseFloat((delta / 1000).toFixed(2));
  if (!clipDurationMs) {
    return { startOffsetSeconds, endOffsetSeconds: null };
  }
  const desiredLenMs = 6000; // target ~6s segment (within requested 5-8s range)
  const endOffsetSeconds = parseFloat((Math.min(delta + desiredLenMs, clipDurationMs) / 1000).toFixed(2));
  return { startOffsetSeconds, endOffsetSeconds };
}

function clampBoundsToClip(startSeconds = 0, endSeconds = null, event = {}) {
  const duration = Number.isFinite(Number(event.clipDurationSeconds)) ? Number(event.clipDurationSeconds) : null;
  let start = Number.isFinite(Number(startSeconds)) ? Number(startSeconds) : 0;
  let end = Number.isFinite(Number(endSeconds)) ? Number(endSeconds) : null;
  if (end === null) end = start + 6;
  if (duration !== null) {
    start = Math.min(Math.max(0, start), duration);
    end = Math.min(duration, Math.max(end, start));
  }
  return {
    start: parseFloat(start.toFixed(2)),
    end: parseFloat(end.toFixed(2)),
  };
}

function detectionToIncident(detection = {}, event = {}, nowIso = new Date().toISOString()) {
  const behaviorType = detection.behaviorType || 'SUSPICIOUS_ACTIVITY';
  const riskCategory = normalizeRiskCategory(
    detection.riskCategory || BEHAVIOR_RISK_MAP[behaviorType] || 'LOW',
  );
  const ts = detection.eventTimestamp
    || detection.evidence?.timestamp
    || event.timestamp
    || nowIso;
  const bounds = clampBoundsToClip(
    detection.incidentStartSeconds ?? detection.startOffsetSeconds ?? detection.startSeconds ?? 0,
    detection.incidentEndSeconds ?? detection.endOffsetSeconds ?? detection.endSeconds ?? null,
    event,
  );
  const riskScore = detection.riskScore ?? getRiskScoreForBehavior(behaviorType, detection.confidence, detection.source);
  return {
    id: uuid(),
    tenantId: event.tenantId,
    aiAnalysisId: '',
    suspiciousEventId: event.id,
    cameraId: event.cameraId || null,
    registerId: event.registerId || null,
    posEventId: detection.evidence?.posEventId || detection.posEventId || null,
    source: detection.source || 'POS_RULE',
    behaviorType,
    riskCategory,
    riskScore,
    eventTimestamp: ts,
    clipId: null,
    startOffsetSeconds: bounds.start,
    endOffsetSeconds: bounds.end,
    incidentStartSeconds: bounds.start,
    incidentEndSeconds: bounds.end,
    confidence: detection.confidence ?? null,
    notes: detection.notes || detection.evidence?.notes || null,
    evidence: detection.evidence || null,
    createdAt: nowIso,
  };
}

async function buildMetaContext(tenantId, repos = null) {
  if (repos) {
    const [registers, locations, cameras, suspiciousEvents] = await Promise.all([
      repos.registers?.listByTenantId ? repos.registers.listByTenantId(tenantId) : [],
      repos.locations?.listByTenantId ? repos.locations.listByTenantId(tenantId) : [],
      repos.cameras?.listByTenantId ? repos.cameras.listByTenantId(tenantId) : [],
      repos.suspiciousEvents?.listByTenantId ? repos.suspiciousEvents.listByTenantId(tenantId) : [],
    ]);
    return {
      registers: registers || [],
      locations: locations || [],
      cameras: cameras || [],
      suspiciousEvents: suspiciousEvents || [],
    };
  }
  return {
    registers: db.registers || [],
    locations: db.locations || [],
    cameras: db.cameras || [],
    suspiciousEvents: db.suspiciousEvents || [],
  };
}

// Incident item enricher: represents AI-detected suspicious incidents linked to clips and timestamps.
function attachMeta(item, context = null) {
  const ctx = context || {
    registers: db.registers || [],
    locations: db.locations || [],
    cameras: db.cameras || [],
    suspiciousEvents: db.suspiciousEvents || [],
  };
  const register = ctx.registers.find((r) => r.id === item.registerId) || null;
  const location = register
    ? ctx.locations.find((l) => l.id === register.locationId)
    : (ctx.locations.find((l) => l.id === ctx.suspiciousEvents.find((e) => e.id === item.suspiciousEventId)?.locationId) || null);
  const camera = item.cameraId ? (ctx.cameras || []).find((c) => c.id === item.cameraId) : null;
  const behaviorLabel = behaviorLabelFor(item.behaviorType);
  return {
    ...item,
    status: item.status || 'NEW',
    behaviorLabel,
    registerName: register ? register.name : null,
    locationName: location ? location.name : null,
    cameraName: camera ? camera.name : null,
  };
}

function ensureNotesWithSource(item) {
  const sourceLabel = item.source || (item.visionStatus && item.visionStatus !== 'SKIPPED' ? 'POS+Vision' : 'POS');
  const existing = item.notes ? String(item.notes) : '';
  const parts = [];
  if (!existing.toLowerCase().includes('source:')) {
    parts.push(`source: ${sourceLabel}`);
  }
  if (sourceLabel === '12LABS' && item.behaviorType && !existing.toLowerCase().includes('behavior:')) {
    parts.push(`behavior: ${item.behaviorType}`);
  }
  if (existing) parts.push(existing);
  return { ...item, notes: parts.length ? parts.join('; ') : null };
}

function summarize(items = []) {
  const counts = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  items.forEach((i) => {
    const risk = normalizeRiskCategory(i.riskCategory);
    counts[risk] = (counts[risk] || 0) + 1;
  });
  return {
    counts,
    summary: buildAnalysisSummary(items),
  };
}

function deriveRiskLevelFromItems(items = []) {
  const priority = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  let highest = null;
  items.forEach((item) => {
    const risk = normalizeRiskCategory(item.riskLevel || item.riskCategory || 'LOW');
    if (!highest || (priority[risk] || 0) > (priority[highest] || 0)) {
      highest = risk;
    }
  });
  return highest;
}

function buildSummaryFromItems(items = []) {
  if (!items.length) return null;
  const labels = items
    .map((i) => i.label || i.behaviorType || null)
    .filter(Boolean);
  if (!labels.length) return null;
  const unique = Array.from(new Set(labels));
  return `AI detected: ${unique.join(', ')}`;
}

function getMonthWindow() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  end.setMilliseconds(end.getMilliseconds() - 1);
  return { start, end };
}

function ensureUsageLogs() {
  if (!Array.isArray(db.twelveLabsUsageLogs)) {
    db.twelveLabsUsageLogs = [];
  }
  return db.twelveLabsUsageLogs;
}

function ensureAnalyzeRunLogs() {
  if (!Array.isArray(db.analyzeRuns)) {
    db.analyzeRuns = [];
  }
  return db.analyzeRuns;
}

function assertTwelveLabsAllowedForTenant(tenantId, clipDurationSeconds) {
  if (!tenantId) {
    return { canUse: false, reason: 'NO_TENANT' };
  }
  const capabilities = getCapabilitiesForContext({ tenantId });
  const canUseTwelveLabs = Boolean(capabilities?.canUseTwelveLabs);
  const monthlyLimit = Number.isFinite(Number(capabilities?.monthlyTwelveLabsMinutes))
    ? Number(capabilities.monthlyTwelveLabsMinutes)
    : Infinity;

  if (!canUseTwelveLabs) {
    console.log('[12LABS_SKIPPED_PLAN] plan does not allow TwelveLabs; running Analyze with POS/Vision only.', {
      tenantId,
    });
    return { canUse: false, reason: 'PLAN_DISABLED' };
  }

  if (!Number.isFinite(monthlyLimit) || monthlyLimit <= 0) {
    console.log('[12LABS_SKIPPED_PLAN] monthly TwelveLabs minutes limit is non-positive; running Analyze with POS/Vision only.', {
      tenantId,
      monthlyLimit,
    });
    return { canUse: false, reason: 'PLAN_ZERO_LIMIT' };
  }

  const rawSeconds = Number.isFinite(Number(clipDurationSeconds)) ? Number(clipDurationSeconds) : 0;
  const clipMinutes = rawSeconds / 60;
  if (clipMinutes <= 0) {
    return { canUse: true, reason: 'NO_DURATION' };
  }

  const { start, end } = getMonthWindow();
  const usageLogs = ensureUsageLogs().filter((log) => {
    const ts = new Date(log.timestamp || log.createdAt || 0);
    return log.tenantId === tenantId && ts >= start && ts <= end;
  });

  const usedMinutes = usageLogs.reduce((sum, log) => sum + (Number(log.minutesUsed) || 0), 0);
  if (usedMinutes + clipMinutes > monthlyLimit) {
    console.log('[12LABS_SKIPPED_QUOTA] monthly TwelveLabs minutes exceeded; running Analyze with POS/Vision only.', {
      tenantId,
      usedMinutes,
      clipMinutes,
      monthlyLimit,
    });
    return {
      canUse: false,
      reason: 'QUOTA_EXCEEDED',
      usedMinutes,
      clipMinutes,
      monthlyLimit,
    };
  }

  return {
    canUse: true,
    reason: 'OK',
    usedMinutes,
    clipMinutes,
    monthlyLimit,
  };
}

function recordTwelveLabsUsage(tenantId, eventId, clipDurationSeconds) {
  const rawSeconds = Number.isFinite(Number(clipDurationSeconds)) ? Number(clipDurationSeconds) : 0;
  const minutesUsed = rawSeconds / 60;
  if (!tenantId || minutesUsed <= 0) return;
  const now = new Date().toISOString();
  ensureUsageLogs().push({
    id: uuid(),
    tenantId,
    eventId,
    clipDurationSeconds: rawSeconds,
    minutesUsed,
    timestamp: now,
    createdAt: now,
  });
  save();
}

function recordAnalyzeRun(tenantId, suspiciousEventId) {
  if (!tenantId || !suspiciousEventId) return;
  ensureAnalyzeRunLogs().push({
    id: uuid(),
    tenantId,
    suspiciousEventId,
    timestamp: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  });
}

const DEFAULT_ON_DEMAND_CAPTURE_SECONDS = 10;

async function ensureShortClipForEvent(event, repos = null) {
  const hasStoredClip = event.clipStorageKey && Number.isFinite(Number(event.clipDurationSeconds));
  if (hasStoredClip) return event;

  let camera = null;
  if (event.cameraId) {
    camera = await resolveCamera(event.cameraId, repos);
    if (!camera) return event;
  } else if (event.registerId) {
    if (repos?.cameras?.listByTenantId) {
      const cams = await repos.cameras.listByTenantId(event.tenantId);
      camera = cams.find((c) => c.registerId === event.registerId) || null;
    } else {
      camera = (db.cameras || []).find((c) => c.registerId === event.registerId) || null;
    }
  } else if (event.locationId) {
    if (repos?.cameras?.listByTenantId) {
      const cams = await repos.cameras.listByTenantId(event.tenantId);
      camera = cams.find((c) => c.locationId === event.locationId) || null;
    } else {
      camera = (db.cameras || []).find((c) => c.locationId === event.locationId) || null;
    }
  }
  if (camera && !event.cameraId) {
    event.cameraId = camera.id;
  }
  const sourceUrl = camera?.streamUrl || event.videoClipUrl || null;

  const detectionId = event.id || uuid();
  const requestedDuration = Math.max(
    3,
    Math.min(30, Number(event.clipDurationSeconds || camera?.clipDurationSeconds || DEFAULT_ON_DEMAND_CAPTURE_SECONDS)),
  );
  const preRollMs = Number(event.clipPreRollMs ?? camera?.preRollMs ?? DEFAULT_PRE_ROLL_MS);
  const postRollMs = Number(event.clipPostRollMs ?? camera?.postRollMs ?? DEFAULT_POST_ROLL_MS);

  const artifacts = await generateClipArtifacts({
    tenantId: event.tenantId,
    cameraId: camera?.id || event.cameraId || 'unmapped',
    detectionId,
    timestamp: event.timestamp || new Date().toISOString(),
    clipDurationSeconds: requestedDuration,
    preRollMs,
    postRollMs,
    detectionType: event.type || 'analysis',
    sourceUrl,
  });
  if (artifacts.clipStorageKey) event.clipStorageKey = artifacts.clipStorageKey;
  if (Number.isFinite(Number(artifacts.clipDurationSeconds))) {
    event.clipDurationSeconds = artifacts.clipDurationSeconds;
  } else {
    event.clipDurationSeconds = requestedDuration;
  }
  event.thumbnailStorageKey = artifacts.thumbnailStorageKey || event.thumbnailStorageKey || null;
  if (Array.isArray(artifacts.stillFrameStorageKeys)) {
    event.stillFrameStorageKeys = artifacts.stillFrameStorageKeys;
  } else if (!Array.isArray(event.stillFrameStorageKeys)) {
    event.stillFrameStorageKeys = [];
  }
  event.clipPreRollMs = preRollMs;
  event.clipPostRollMs = postRollMs;
  if (repos?.suspiciousEvents?.update) {
    const updates = {
      clipStorageKey: event.clipStorageKey,
      thumbnailStorageKey: event.thumbnailStorageKey,
      videoClipUrl: event.videoClipUrl,
      clipPreRollMs: event.clipPreRollMs,
      clipPostRollMs: event.clipPostRollMs,
      clipDurationSeconds: event.clipDurationSeconds,
    };
    try {
      await repos.suspiciousEvents.update(event.id, updates);
    } catch (err) {
      // ignore update failures for optional fields
    }
  } else {
    save();
  }
  return event;
}

function mapSuspiciousToBehavior(suspiciousType) {
  if (!suspiciousType) return null;
  const key = String(suspiciousType).toLowerCase();
  return SUSPICIOUS_BEHAVIOR_MAP[key] || null;
}

function detectIncidents(event, posEvents, nowIso) {
  const items = [];
  const pushIncidentLog = (item) => {
    log('INCIDENT', {
      id: item.id,
      behaviorType: item.behaviorType,
      riskCategory: item.riskCategory,
      startOffsetSeconds: item.startOffsetSeconds,
      endOffsetSeconds: item.endOffsetSeconds,
      eventTimestamp: item.eventTimestamp,
    });
    items.push(item);
  };
  const pushIncident = ({
    behaviorType,
    riskCategory,
    posEvent,
    eventTimestamp,
    notes,
    riskScore = null,
    startOffsetSeconds: overrideStart = null,
    endOffsetSeconds: overrideEnd = null,
  }) => {
    const ts = eventTimestamp || posEvent?.timestamp || event.timestamp;
    const tsIso = ts ? new Date(ts).toISOString() : nowIso;
    const offsets = overrideStart !== null
      ? { startOffsetSeconds: overrideStart, endOffsetSeconds: overrideEnd }
      : clipOffsets(tsIso, event);
    // Enforce 5-8s window for playback
    if (offsets.endOffsetSeconds !== null && offsets.startOffsetSeconds !== null) {
      const maxLen = 8;
      const minLen = 5;
      const currentLen = offsets.endOffsetSeconds - offsets.startOffsetSeconds;
      let end = offsets.endOffsetSeconds;
      if (currentLen > maxLen) {
        end = offsets.startOffsetSeconds + 6;
      } else if (currentLen < minLen) {
        end = offsets.startOffsetSeconds + minLen;
      }
      const clipDur = event.clipDurationSeconds ? Number(event.clipDurationSeconds) : null;
      if (clipDur && end > clipDur) end = clipDur;
      offsets.endOffsetSeconds = parseFloat(end.toFixed(2));
    }
    const incident = {
      id: uuid(),
      tenantId: event.tenantId,
      aiAnalysisId: '',
      suspiciousEventId: event.id,
      cameraId: event.cameraId || null,
      registerId: event.registerId || null,
      posEventId: posEvent?.id || null,
      source: 'POS',
      behaviorType,
      riskCategory: normalizeRiskCategory(riskCategory || BEHAVIOR_RISK_MAP[behaviorType] || 'LOW'),
      riskScore: riskScore === undefined
        ? getRiskScoreForBehavior(behaviorType, null, 'POS_RULE')
        : riskScore,
      eventTimestamp: tsIso,
      clipId: null,
      startOffsetSeconds: offsets.startOffsetSeconds,
      endOffsetSeconds: offsets.endOffsetSeconds,
      incidentStartSeconds: offsets.startOffsetSeconds,
      incidentEndSeconds: offsets.endOffsetSeconds,
      notes: notes || null,
      createdAt: nowIso,
    };
    pushIncidentLog(incident);
  };

  const lowerType = String(event.type || '').toLowerCase();
  const lowerPos = (posEvents || []).map((p) => ({ ...p, eventType: String(p.eventType || '').toLowerCase() }));
  const refundEvents = lowerPos.filter((p) => p.eventType.includes('refund'));
  const drawerEvents = lowerPos.filter((p) => p.eventType.includes('drawer'));
  const voidEvents = lowerPos.filter((p) => p.eventType.includes('void'));
  const overrideEvents = lowerPos.filter((p) => p.eventType.includes('override'));
  const cashEvents = lowerPos.filter((p) => p.eventType.includes('cash') || p.eventType.includes('payout') || p.eventType.includes('drop'));
  const saleEvents = lowerPos.filter((p) => p.eventType === 'sale');
  const noSaleEvents = lowerPos.filter((p) => p.eventType.includes('no_sale') || p.eventType.includes('nosale'));

  drawerEvents.forEach((p) => {
    const hasNearbySale = saleEvents.some((s) => Math.abs(new Date(s.timestamp) - new Date(p.timestamp)) < 2 * 60 * 1000);
    pushIncident({
      behaviorType: hasNearbySale ? 'UNUSUAL_DRAWER_OPEN_PATTERN' : 'DRAWER_OPEN_NO_SALE',
      posEvent: p,
      notes: p.metadata?.reason || null,
    });
  });

  refundEvents.forEach((p) => {
    pushIncident({
      behaviorType: 'EXCESSIVE_REFUNDS',
      posEvent: p,
      riskScore: Math.min(100, Math.round(Math.abs(p.amount || 0) * 10)),
      notes: p.metadata?.reason ? `Refund reason: ${p.metadata.reason}` : null,
    });
  });
  if (refundEvents.length >= 3 || (refundEvents.length >= 2 && Math.abs(new Date(refundEvents[refundEvents.length - 1].timestamp) - new Date(refundEvents[0].timestamp)) < 15 * 60 * 1000)) {
    pushIncident({
      behaviorType: 'SUSPICIOUS_REFUND_PATTERN',
      eventTimestamp: refundEvents[refundEvents.length - 1].timestamp,
      notes: `Detected ${refundEvents.length} refunds within ${POS_WINDOW_MINUTES} minutes`,
      riskScore: Math.min(100, 60 + refundEvents.length * 8),
    });
  }

  voidEvents.forEach((p) => {
    pushIncident({
      behaviorType: 'VOID_AFTER_CUSTOMER_LEAVES',
      posEvent: p,
      notes: p.metadata?.reason || null,
    });
  });

  overrideEvents.forEach((p) => {
    pushIncident({
      behaviorType: 'MANUAL_PRICE_OVERRIDE_ABUSE',
      posEvent: p,
      notes: p.metadata?.reason || null,
    });
  });

  cashEvents.forEach((p) => {
    pushIncident({
      behaviorType: 'UNACCOUNTED_CASH_REMOVAL',
      posEvent: p,
      notes: p.metadata?.reason || null,
    });
  });

  if (noSaleEvents.length) {
    noSaleEvents.forEach((p) => pushIncident({
      behaviorType: 'DRAWER_OPEN_NO_SALE',
      posEvent: p,
      notes: p.metadata?.reason || 'No-sale drawer activity',
    }));
  }

  if (drawerEvents.length >= 2 && saleEvents.length === 0) {
    const last = drawerEvents[drawerEvents.length - 1];
    pushIncident({
      behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN',
      posEvent: last,
      notes: `Detected ${drawerEvents.length} drawer openings with no sales in window`,
      riskCategory: 'MEDIUM',
    });
  }

  if (!items.length) {
    const behaviorType = mapSuspiciousToBehavior(lowerType) || 'SUSPICIOUS_ACTIVITY';
    const clipDuration = Number(event.clipDurationSeconds || 10);
    const midOffset = Math.max(0, clipDuration / 2);
    const fallbackTs = event.timestamp || nowIso;
    pushIncident({
      behaviorType,
      eventTimestamp: fallbackTs,
      notes: 'Fallback detection for demo event.',
      riskCategory: BEHAVIOR_RISK_MAP[behaviorType] || 'MEDIUM',
      startOffsetSeconds: midOffset,
      endOffsetSeconds: clipDuration ? Math.min(clipDuration, midOffset + 4) : null,
    });
  }

  return items;
}

async function runTwelveLabsAugmentation({ event, clipUrl, mode = 'FULL', behaviorQueries = TWELVE_LABS_BEHAVIOR_QUERIES, clipDurationLimitSeconds = null }) {
  const cfg = getTwelveLabsConfig();
  const logBoth = (tag, meta = {}) => {
    log(tag, meta);
    // eslint-disable-next-line no-console
    console.log(`[${tag}]`, meta);
  };
  const hardSkip = (reason, meta = {}) => {
    const payload = { reason, eventId: event.id, clipUrl, mode, ...meta };
    logBoth('12LABS_SKIPPED_HARD', payload);
    return {
      incidents: [],
      detections: [],
      attempted: false,
      usageCount: 0,
      hybridSegments: [],
      investigatorMeta: [],
      skipReason: reason,
      skipHint: meta?.hint || null,
    };
  };

  if (mode === 'OFF') {
    return hardSkip('MODE_OFF');
  }
  if (!isTwelveLabsEnabled()) {
    return hardSkip('DISABLED_OR_KEY_MISSING', { TWELVELABS_ANALYZE_ENABLED: process.env.TWELVELABS_ANALYZE_ENABLED });
  }
  if (!clipUrl) return hardSkip('NO_CLIP_URL');
  const rawClipDuration = Number.isFinite(Number(event.clipDurationSeconds))
    ? Number(event.clipDurationSeconds)
    : null;
  const entryMeta = {
    behaviorQueriesCount: (behaviorQueries || []).length,
    clipDurationSeconds: rawClipDuration,
    eventId: event.id,
    clipUrl,
    tenantId: event.tenantId,
    mode,
  };
  const globalMaxClipSeconds = getTwelveLabsMaxClipSeconds();
  if (!rawClipDuration) {
    logBoth('12LABS_ENTERED', entryMeta);
    const err = new Error('clipDurationSeconds missing for TwelveLabs hybrid path');
    err.code = 'HYBRID_NO_CLIP_DURATION';
    err.details = entryMeta;
    logBoth('12LABS_SKIPPED_HARD', { ...entryMeta, severity: 'ERROR', reason: 'MISSING_CLIP_DURATION' });
    throw err;
  }
  logBoth('12LABS_ENTERED', entryMeta);
  if (rawClipDuration > globalMaxClipSeconds) {
    return hardSkip('CLIP_TOO_LONG', {
      ...entryMeta,
      globalMaxClipSeconds,
    });
  }
  const effectiveClipDuration = clipDurationLimitSeconds && rawClipDuration
    ? Math.min(rawClipDuration, clipDurationLimitSeconds)
    : rawClipDuration;
  const tenantId = event.tenantId || event.tenantID || null;
  const quotaResult = assertTwelveLabsAllowedForTenant(tenantId, rawClipDuration);
  if (!quotaResult.canUse) {
    return hardSkip(quotaResult.reason || 'PLAN_OR_QUOTA_BLOCK', { ...entryMeta, quota: quotaResult });
  }
  const availability = getTwelveLabsAvailability();
  if (availability.inCooldown) {
    const reason = availability.lastError?.kind || 'NETWORK_COOLDOWN';
    const hint = availability.lastError?.hint || null;
    const cooldownUntil = availability.cooldownUntil ? new Date(availability.cooldownUntil).toISOString() : null;
    logBoth('12LABS_SKIPPED_NETWORK', { ...entryMeta, reason, hint, cooldownUntil });
    return hardSkip(reason, { hint, cooldownUntil });
  }
  const preflight = await preflightTwelveLabsConnectivity().catch((err) => ({ ok: false, error: err }));
  const availabilityAfterPreflight = getTwelveLabsAvailability();
  if (!preflight?.ok) {
    const reason = preflight?.classification?.kind || availabilityAfterPreflight.lastError?.kind || 'NETWORK_UNREACHABLE';
    const hint = preflight?.classification?.hint || availabilityAfterPreflight.lastError?.hint || null;
    const cooldownUntil = availabilityAfterPreflight.cooldownUntil ? new Date(availabilityAfterPreflight.cooldownUntil).toISOString() : null;
    logBoth('12LABS_SKIPPED_NETWORK', { ...entryMeta, reason, hint, cooldownUntil, status: preflight?.status || null });
    return hardSkip(reason, { hint, cooldownUntil, status: preflight?.status || null });
  }
  let clipMeta;
  try {
    clipMeta = await getOrCreateClipMeta(event.tenantId, clipUrl);
  } catch (err) {
    const errMeta = { stage: 'META_FETCH', error: err.message, clipUrl, eventId: event.id };
    log('ERROR', errMeta);
    logBoth('12LABS_SKIPPED_HARD', { ...entryMeta, ...errMeta, reason: 'META_FETCH_FAILED' });
    return {
      incidents: [],
      detections: [],
      attempted: false,
      usageCount: 0,
      hybridSegments: [],
      investigatorMeta: [],
    };
  }

  let attempted = false;
  let usageCount = 0;
  let hybridSegments = [];
  let investigatorMeta = [];

  try {
    attempted = true;
    let indexId = clipMeta.indexId || cfg.indexId || null;
    if (cfg.indexId && !clipMeta.indexId) {
      await updateClipMetaIds(event.tenantId, clipUrl, { indexId: cfg.indexId }).catch(() => {});
      indexId = cfg.indexId;
    }
    if (!indexId) {
      indexId = await ensureIndex();
      if (indexId) {
        await updateClipMetaIds(event.tenantId, clipUrl, { indexId }).catch(() => {});
      } else {
        log('DISABLED', { reason: 'index_unavailable', clipUrl, eventId: event.id });
        logBoth('12LABS_SKIPPED_HARD', { ...entryMeta, reason: 'INDEX_UNAVAILABLE', clipUrl, eventId: event.id });
        return {
          incidents: [],
          detections: [],
        attempted: true,
        usageCount,
        hybridSegments: [],
        investigatorMeta: [],
        skipReason: 'INDEX_UNAVAILABLE',
      };
    }
  }

    let assetId = clipMeta.assetId || null;
    let taskId = clipMeta.taskId || null;
    if (assetId && (taskId || assetId)) {
      const ready = await waitForAssetReady(taskId || assetId);
      if (ready === false) {
        assetId = null;
        taskId = null;
      }
    }

    if (!assetId) {
      const ingest = await ingestClipByUrl(indexId, clipUrl, { suspiciousEventId: event.id, tenantId: event.tenantId });
      assetId = ingest?.assetId || null;
      taskId = ingest?.taskId || null;
      if (assetId || taskId) {
        await updateClipMetaIds(event.tenantId, clipUrl, { assetId, taskId }).catch(() => {});
      }
    } else {
      log('ASSET_REUSE', { assetId, indexId, clipUrl });
    }

    logBoth('12LABS_ASSET_CONTEXT', {
      ...entryMeta,
      indexId,
      assetId,
      taskId,
      effectiveClipDuration,
    });

    if (!assetId) {
      log('ERROR', { stage: 'NO_ASSET', clipUrl, eventId: event.id });
      logBoth('12LABS_SKIPPED_HARD', { ...entryMeta, reason: 'NO_ASSET', clipUrl, eventId: event.id });
      return {
        incidents: [],
        detections: [],
        attempted: true,
        usageCount,
        hybridSegments: [],
        investigatorMeta: [],
        skipReason: 'NO_ASSET',
      };
    }

    if (taskId) await waitForAssetReady(taskId);

    /** @type {Array<{behaviorKey: string; risk: string; startOffsetSeconds: number; endOffsetSeconds: number; notes: string; confidence?: number; label?: string; maxSegments?: number}>} */
    const rawSegments = [];

    for (const queryCfg of behaviorQueries) {
      const usageStart = Date.now();
      let usageLog = null;
      let usageError = null;
      try {
        usageLog = await createUsageLog({
          tenantId: event.tenantId,
          suspiciousEventId: event.id,
          clipUrl,
          behaviorKey: queryCfg.behaviorKey,
          risk: queryCfg.risk || 'MEDIUM',
          segmentCount: 0,
          status: 'PENDING',
          mode,
          indexId,
          assetId,
          taskId,
          startedAt: new Date(),
        });
      } catch (_err) {
        // ignore logging errors
      }

      let segments = [];
      try {
        segments = await searchVideoForQuery(indexId, assetId, queryCfg.queryText);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.log('[12LABS_ERROR]', {
          tenantId: event.tenantId,
          suspiciousEventId: event.id,
          behaviorKey: queryCfg.behaviorKey,
          error: err.message,
        });
        usageError = err;
        segments = [];
      }
      usageCount += 1;
      const durationMs = Date.now() - usageStart;
      if (usageLog?.id) {
        await completeUsageLog(usageLog.id, {
          segmentCount: segments.length,
          completedAt: new Date(),
          durationMs,
          status: usageError ? 'FAILED' : 'SUCCESS',
          errorMessage: usageError ? usageError.message : undefined,
        }).catch(() => {});
      }

      segments.forEach((seg) => {
        const startSeconds = Number(seg.startSeconds ?? seg.start ?? seg.start_time_sec ?? 0);
        const endSecondsRaw = seg.endSeconds ?? seg.end ?? seg.end_time_sec;
        const endSeconds = endSecondsRaw !== undefined ? Number(endSecondsRaw) : startSeconds + 6;
        rawSegments.push({
          behaviorKey: queryCfg.behaviorKey,
          risk: queryCfg.risk || 'MEDIUM',
          startOffsetSeconds: startSeconds,
          endOffsetSeconds: endSeconds,
          confidence: seg.confidence || null,
          label: seg.label || null,
          notes: seg.label ? `12Labs: ${queryCfg.behaviorKey} - ${seg.label}` : `12Labs: ${queryCfg.behaviorKey}`,
          maxSegments: queryCfg.maxSegments || 3,
        });
      });
    }

    const mergedSegments = prepareTwelveLabsSegments(rawSegments, effectiveClipDuration, TWELVE_LABS_BEHAVIOR_CAPS);
    hybridSegments = buildHybridSegments(mergedSegments, effectiveClipDuration);
    logBoth('HYBRID_SEGMENTS', { rawCount: rawSegments.length, mergedCount: hybridSegments.length, eventId: event.id, clipUrl });
    const hybridSegmentSummaries = hybridSegments.map((seg) => ({
      startSeconds: seg.startOffsetSeconds,
      endSeconds: seg.endOffsetSeconds,
      duration: Number.isFinite(Number(seg.endOffsetSeconds)) && Number.isFinite(Number(seg.startOffsetSeconds))
        ? Number(seg.endOffsetSeconds) - Number(seg.startOffsetSeconds)
        : null,
      behaviorKey: seg.behaviorKey,
      source: 'HYBRID',
    }));
    hybridSegmentSummaries.forEach((summary) => logBoth('HYBRID_SEGMENT_DETAIL', { eventId: event.id, clipUrl, ...summary }));
    if (!hybridSegments.length) {
      logBoth('HYBRID_ZERO_SEGMENTS', { rawHitCount: rawSegments.length, eventId: event.id, clipUrl });
      const reasonGuess = rawSegments.length ? 'MERGE_OR_DURATION_FILTER' : 'NO_12LABS_RESULTS';
      logBoth('HYBRID_ZERO_HITS', {
        behaviorQueriesCount: behaviorQueries?.length || 0,
        searchHitsTotal: rawSegments.length,
        reasonGuess,
        eventId: event.id,
        clipUrl,
      });
    }

    const investigatedSegments = await investigateSegments({ clipUrl, segments: hybridSegments, eventId: event.id }).catch(() => hybridSegments);
    const classifiedDetections = classify12LabsEventsToBehaviorTypes({ segments: investigatedSegments });
    const baseDetections = investigatedSegments.map((seg, idx) => {
      const inv = seg.investigator || {};
      const incidentStartSeconds = Number.isFinite(Number(inv.refinedStartSeconds))
        ? Number(inv.refinedStartSeconds)
        : seg.startOffsetSeconds;
      const incidentEndSeconds = Number.isFinite(Number(inv.refinedEndSeconds))
        ? Number(inv.refinedEndSeconds)
        : seg.endOffsetSeconds;
      const cues = Array.isArray(inv.cues) ? inv.cues.filter(Boolean).slice(0, 3) : [];
      const evidenceNotes = inv.summary || seg.notes || null;
      return {
        behaviorType: seg.behaviorKey,
        incidentStartSeconds,
        incidentEndSeconds,
        confidence: seg.confidence || null,
        source: '12LABS',
        investigatorMeta: {
          used: Boolean(inv),
          refinedStartSeconds: inv.refinedStartSeconds ?? null,
          refinedEndSeconds: inv.refinedEndSeconds ?? null,
          cuesCount: cues.length,
          summaryLength: inv.summary ? String(inv.summary).length : 0,
        },
        evidence: {
          id: seg.id || `segment-${idx}`,
          behaviorKey: seg.behaviorKey,
          label: seg.label || inv.summary || null,
          notes: evidenceNotes,
          matchedCues: cues,
          drawerOpen: (seg.behaviorKey || '').toLowerCase().includes('drawer'),
        },
        notes: evidenceNotes,
        label: inv.summary || seg.label || null,
      };
    });
    const combinedDetections = mergeDetections(baseDetections.concat(classifiedDetections));
    const nowIso = new Date().toISOString();
    investigatorMeta = [];
    const tlIncidents = combinedDetections.map((det) => {
      const incident = detectionToIncident(det, event, nowIso);
      if (det.investigatorMeta) {
        investigatorMeta.push({
          incidentId: incident.id,
          used: Boolean(det.investigatorMeta.used),
          refinedStartSeconds: det.investigatorMeta.refinedStartSeconds ?? null,
          refinedEndSeconds: det.investigatorMeta.refinedEndSeconds ?? null,
          cuesCount: det.investigatorMeta.cuesCount ?? 0,
          summaryLength: det.investigatorMeta.summaryLength ?? 0,
          originalStartSeconds: det.incidentStartSeconds ?? incident.startOffsetSeconds ?? incident.incidentStartSeconds ?? null,
          originalEndSeconds: det.incidentEndSeconds ?? incident.endOffsetSeconds ?? incident.incidentEndSeconds ?? null,
        });
      }
      return incident;
    });
    if (hybridSegments.length && !tlIncidents.length) {
      const errMeta = { eventId: event.id, clipUrl, hybridSegments: hybridSegments.length, detections: combinedDetections.length };
      logBoth('HYBRID_SEGMENTS_UNUSED', errMeta);
      const err = new Error('Hybrid segments were built but no incidents were produced.');
      err.code = 'HYBRID_SEGMENTS_UNUSED';
      err.details = errMeta;
      throw err;
    }
    logBoth('SEGMENTS', {
      count: tlIncidents.length,
      eventId: event.id,
      clipUrl,
      mode,
      hybridSegments: hybridSegments.length,
      detections: combinedDetections.length,
    });
    recordTwelveLabsUsage(tenantId, event.id, rawClipDuration);
    return {
      incidents: tlIncidents,
      detections: combinedDetections,
      attempted: true,
      usageCount,
      hybridSegments,
      investigatorMeta,
    };
  } catch (err) {
    log('ERROR', { stage: 'PIPELINE', error: err.message, eventId: event.id });
    logBoth('12LABS_FAILURE', { eventId: event.id, clipUrl, error: err.message });
    const skipReason = err?.classification?.kind || err?.code || 'PIPELINE_ERROR';
    const skipHint = err?.classification?.hint || null;
    if (skipReason && skipReason !== 'PIPELINE_ERROR') {
      logBoth('12LABS_SKIPPED_NETWORK', { eventId: event.id, clipUrl, reason: skipReason, hint: skipHint });
    }
    return {
      incidents: [],
      detections: [],
      attempted,
      usageCount,
      hybridSegments: [],
      investigatorMeta: [],
      skipReason,
      skipHint,
    };
  }
}

async function getLatestAnalysisWithItems(suspiciousEventId, tenantId, { repos = null } = {}) {
  if (repos) {
    const event = await repos.suspiciousEvents.getByIdForTenant
      ? await repos.suspiciousEvents.getByIdForTenant(suspiciousEventId, tenantId)
      : await repos.suspiciousEvents.getById(suspiciousEventId);
    if (!event || (tenantId && event.tenantId !== tenantId)) return null;
    const analysis = await repos.aiAnalyses.getLatestBySuspiciousEvent(suspiciousEventId);
    if (!analysis || (tenantId && analysis.tenantId !== tenantId)) return null;
    const items = await repos.aiAnalysisItems.listByAnalysisId(analysis.id);
    const context = await buildMetaContext(event.tenantId, repos);
    return { analysis, items: items.map((i) => attachMeta(i, context)) };
  }

  ensureArrays();
  const analyses = db.aiAnalyses
    .filter((a) => a.suspiciousEventId === suspiciousEventId && (!tenantId || a.tenantId === tenantId))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (!analyses.length) return null;
  const analysis = analyses[0];
  const items = (db.aiAnalysisItems || []).filter((i) => i.aiAnalysisId === analysis.id);
  return { analysis, items: items.map((i) => attachMeta(i)) };
}

async function listIncidentsForTenant({ tenantId, filters = {}, repos = null }) {
  const {
    from,
    to,
    riskCategory,
    riskLevel,
    behaviorType,
    registerId,
    cameraId,
    locationId,
    status,
  } = filters;

  let items = [];
  if (repos?.aiAnalysisItems?.listByTenantId) {
    items = await repos.aiAnalysisItems.listByTenantId(tenantId, {
      from,
      to,
      registerId,
      cameraId,
      behaviorType,
      riskCategory: riskCategory || riskLevel,
    });
  } else {
    ensureArrays();
    items = (db.aiAnalysisItems || []).filter((i) => i.tenantId === tenantId);
  }

  let suspiciousEvents = [];
  if (repos?.suspiciousEvents?.listByTenantId) {
    suspiciousEvents = await repos.suspiciousEvents.listByTenantId(tenantId);
  } else {
    suspiciousEvents = db.suspiciousEvents || [];
  }

  const filtered = items
    .filter((i) => {
      if (riskCategory && normalizeRiskCategory(i.riskCategory) !== normalizeRiskCategory(riskCategory)) return false;
      if (behaviorType && i.behaviorType !== behaviorType) return false;
      if (registerId && i.registerId !== registerId) return false;
      if (cameraId && i.cameraId !== cameraId) return false;
      if (from && new Date(i.eventTimestamp) < new Date(from)) return false;
      if (to && new Date(i.eventTimestamp) > new Date(to)) return false;
      if (status && i.status && String(i.status).toUpperCase() !== String(status).toUpperCase()) return false;
      if (locationId) {
        const event = suspiciousEvents.find((e) => e.id === i.suspiciousEventId);
        if (!event || event.locationId !== locationId) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.eventTimestamp) - new Date(a.eventTimestamp));

  const context = repos ? await buildMetaContext(tenantId, repos) : null;
  return filtered.map((i) => attachMeta(i, context));
}

async function analyzeSuspiciousEvent(suspiciousEventId, {
  tenantId = null,
  forceReanalyze = false,
  triggeredByUserId = null,
  repos = null,
} = {}) {
  if (!repos) ensureArrays();
  const event = repos
    ? await (repos.suspiciousEvents.getByIdForTenant
      ? repos.suspiciousEvents.getByIdForTenant(suspiciousEventId, tenantId)
      : repos.suspiciousEvents.getById(suspiciousEventId))
    : db.suspiciousEvents.find((e) => e.id === suspiciousEventId);
  if (!event) throw new Error('Suspicious event not found');
  if (tenantId && event.tenantId !== tenantId) throw new Error('Forbidden');

  if (!forceReanalyze) {
    const existing = await getLatestAnalysisWithItems(suspiciousEventId, tenantId, { repos });
    if (existing) return existing;
  }

  const actualTenantId = tenantId || event.tenantId || null;
  await assertAnalyzeQuotaForTenant(actualTenantId);
  await checkAnalyzeLimits(actualTenantId, repos);

  let clipCaptureError = null;
  try {
    await ensureShortClipForEvent(event, repos);
  } catch (err) {
    clipCaptureError = err;
  }
  const clipUrl = event.clipStorageKey || event.videoClipUrl || null;
  if (!clipUrl) {
    const missingClipError = new Error('No short suspicious clip is available for this event. Please configure camera clipping before running Analyze.');
    missingClipError.status = 400;
    throw missingClipError;
  }
  if (clipCaptureError) {
    log('CLIP_CAPTURE_FAILED', { eventId: event.id, tenantId: event.tenantId, error: clipCaptureError.message });
  }

  const demoClipId = String(event.id || '').startsWith('clip-demo-');
  const demoUrlDetected = (clipUrl && clipUrl.includes('/api/storage/demo/'))
    || (event.resolvedUrlPreview && String(event.resolvedUrlPreview).includes('/api/storage/demo/'));
  const needsDuration = !Number.isFinite(Number(event.clipDurationSeconds)) || Number(event.clipDurationSeconds) <= 0;
  if (needsDuration) {
    if (demoClipId || demoUrlDetected) {
      const filename = demoClipId ? `${event.id}.mp4` : (clipUrl ? path.basename(String(clipUrl).split('?')[0]) : `${event.id}.mp4`);
      const demoPath = path.join(__dirname, '..', '..', 'storage', 'demo', filename);
      const computedDuration = await getMp4DurationSeconds(demoPath);
      if (Number.isFinite(Number(computedDuration)) && Number(computedDuration) > 0) {
        event.clipDurationSeconds = Number(computedDuration);
        const durationMeta = { eventId: event.id, clipDurationSeconds: event.clipDurationSeconds, clipUrl, source: 'LOCAL_MP4' };
        log('DURATION_COMPUTED', durationMeta);
        // eslint-disable-next-line no-console
        console.log('[DURATION_COMPUTED]', durationMeta);
        if (repos?.suspiciousEvents?.update) {
          try {
            await repos.suspiciousEvents.update(event.id, { clipDurationSeconds: event.clipDurationSeconds });
          } catch (_err) {
            // ignore persistence failure
          }
        } else {
          save();
        }
      } else {
        log('DURATION_COMPUTE_FAILED', { eventId: event.id, filePath: demoPath });
      }
    } else {
      log('DURATION_REMOTE_UNSUPPORTED', { eventId: event.id, clipUrl });
    }
  }

  log('START', { suspiciousEventId, tenantId, triggeredByUserId });
  const mode = getAnalyzeMode();
  const rawClipDuration = Number.isFinite(Number(event.clipDurationSeconds))
    ? Number(event.clipDurationSeconds)
    : null;
  const globalMaxClipSeconds = getTwelveLabsMaxClipSeconds();
  const runStartedAt = Date.now();
  const runLog = await startAnalyzeRunLog({
    tenantId: event.tenantId,
    suspiciousEventId: event.id,
    clipUrl,
    mode,
    usedPos: false,
    usedVision: false,
    usedTwelveLabs: false,
    posIncidentCount: 0,
    visionIncidentCount: 0,
    twelveLabsIncidentCount: 0,
    totalIncidentCount: 0,
    startedAt: new Date(runStartedAt),
  });

  const investigatorEnabled = Boolean(process.env.OPENAI_API_KEY || process.env.AI_API_KEY);
  const demoMode = Boolean(process.env.DEMO_MODE === 'true' || String(event.id || '').toLowerCase().includes('demo'));
  const entryMeta = {
    analyzeRunId: runLog?.id || null,
    tenantId: event.tenantId,
    clipId: suspiciousEventId,
    clipDurationSeconds: rawClipDuration,
    clipUrl,
    TWELVELABS_ANALYZE_ENABLED: process.env.TWELVELABS_ANALYZE_ENABLED,
    investigatorEnabled,
    demoMode,
    mode,
  };
  log('ANALYZE_ENTRY', entryMeta);
  // eslint-disable-next-line no-console
  console.log('[ANALYZE_ENTRY]', entryMeta);
  if (!rawClipDuration) {
    log('ANALYZE_ENTRY_ERROR', { ...entryMeta, reason: 'MISSING_CLIP_DURATION' });
    // eslint-disable-next-line no-console
    console.error('[ANALYZE_ENTRY_ERROR]', { ...entryMeta, reason: 'MISSING_CLIP_DURATION' });
  }

  const nowIso = new Date().toISOString();
  const windowStart = new Date(new Date(event.timestamp).getTime() - POS_WINDOW_MS);
  const windowEnd = new Date(new Date(event.timestamp).getTime() + POS_WINDOW_MS);
  const posEvents = repos?.posEvents?.listByTenantId
    ? await repos.posEvents.listByTenantId(event.tenantId, {
      from: windowStart.toISOString(),
      to: windowEnd.toISOString(),
      registerId: event.registerId || undefined,
    })
    : (db.posEvents || [])
      .filter((p) => p.tenantId === event.tenantId)
      .filter((p) => !event.registerId || p.registerId === event.registerId)
      .filter((p) => new Date(p.timestamp) >= windowStart && new Date(p.timestamp) <= windowEnd)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const posPhaseStart = Date.now();
  const incidents = detectIncidents(event, posEvents, nowIso);
  const posPhaseDurationMs = Date.now() - posPhaseStart;
  if (runLog?.id) {
    await updateAnalyzeRunLog(runLog.id, {
      usedPos: true,
      posIncidentCount: incidents.length,
      posPhaseDurationMs,
    }).catch(() => {});
  }

  const visionPhaseStart = Date.now();
  const clipStartTimestamp = event.timestamp || null;
  const refinedIncidents = [];
  for (const incident of incidents) {
    let updated = { ...incident };
    if (visionAvailable() && clipUrl) {
      try {
        const frames = await sampleFramesAroundEvent({
          clipUrl,
          eventTimestamp: incident.eventTimestamp,
          clipStartTimestamp,
          maxFrames: visionConfig.maxFramesPerItem,
          windowSeconds: visionConfig.frameWindowSeconds,
        });
        const signals = await analyzeIncidentFramesWithVision(frames, {
          behaviorType: incident.behaviorType,
          posEventType: incident.posEventId ? (posEvents.find((p) => p.id === incident.posEventId)?.eventType || '') : null,
          riskCategory: incident.riskCategory,
          timestamp: incident.eventTimestamp,
        });
        if (signals) {
          updated = {
            ...updated,
            source: 'POS+VISION',
            visionCustomerPresent: signals.customerPresent ?? null,
            visionCashVisible: signals.cashVisible ?? null,
            visionDrawerOpenVisible: signals.drawerOpenVisible ?? null,
            visionHandToDrawerOrTill: signals.handToDrawerOrTill ?? null,
            visionHandToPocketOrBody: signals.handToPocketOrBody ?? null,
            visionHandToCustomer: signals.handToCustomer ?? null,
            visionNotes: signals.notes || null,
            visionStatus: 'SUCCESS',
          };

          const raiseRisk = () => normalizeRiskCategory('HIGH');
          if (signals.customerPresent === false && incident.behaviorType.includes('REFUND')) {
            updated.riskCategory = raiseRisk();
          }
          if (signals.handToPocketOrBody === true && signals.cashVisible !== false) {
            updated.riskCategory = raiseRisk();
          }
          if (signals.customerPresent === true && signals.handToCustomer === true && signals.cashVisible === true && incident.behaviorType === 'DRAWER_OPEN_NO_SALE') {
            updated.riskCategory = normalizeRiskCategory('MEDIUM');
          }
        } else {
          updated.visionStatus = visionAvailable() ? 'FAILED' : 'SKIPPED';
        }
      } catch (err) {
        log('VISION_ANALYSIS_ERROR', { error: err.message, incidentId: incident.id });
        updated.visionStatus = 'FAILED';
      }
    }
    refinedIncidents.push(updated);
  }
  const visionPhaseDurationMs = Date.now() - visionPhaseStart;
  const visionCount = refinedIncidents.filter((i) => i.visionStatus && i.visionStatus !== 'SKIPPED').length;
  if (runLog?.id) {
    await updateAnalyzeRunLog(runLog.id, {
      usedVision: visionCount > 0,
      visionIncidentCount: visionCount,
      visionPhaseDurationMs,
    }).catch(() => {});
  }

  const maxBehaviorQueries = getTwelveLabsMaxBehaviorQueriesPerAnalyze();
  const testBehaviorLimit = getTwelveLabsTestModeMaxBehaviors();
  const testClipSeconds = getTwelveLabsTestModeMaxClipSeconds();
  const clipDurationLimitSeconds = mode === 'TEST'
    ? Math.min(testClipSeconds, globalMaxClipSeconds)
    : globalMaxClipSeconds;
  const effectiveBehaviors = TWELVE_LABS_BEHAVIOR_QUERIES
    .slice(0, mode === 'TEST' ? testBehaviorLimit : TWELVE_LABS_BEHAVIOR_QUERIES.length)
    .slice(0, maxBehaviorQueries);

  let allowTwelveLabs = mode !== 'OFF' && isTwelveLabsEnabled();
  if (!rawClipDuration) {
    console.log('[12LABS_SKIPPED] missing clipDurationSeconds; running Analyze with POS/Vision only.', {
      suspiciousEventId: event.id,
      tenantId: event.tenantId,
      mode,
    });
    allowTwelveLabs = false;
  } else if (rawClipDuration > globalMaxClipSeconds) {
    console.log('[12LABS_SKIPPED] clip too long for 12Labs; running Analyze with POS/Vision only.', {
      suspiciousEventId: event.id,
      tenantId: event.tenantId,
      rawClipDuration,
      globalMaxClipSeconds,
      mode,
    });
    allowTwelveLabs = false;
  }
  if (allowTwelveLabs && !effectiveBehaviors.length) {
    allowTwelveLabs = false;
    console.log('[12LABS_SKIPPED] No behavior queries selected for this run; skipping 12Labs.', { mode, tenantId: event.tenantId }); // eslint-disable-line no-console
  }
  if (!allowTwelveLabs) {
    // eslint-disable-next-line no-console
    console.log('[12LABS_SKIPPED] mode=OFF or configuration missing; running Analyze with POS/Vision only.', { mode, tenantId: event.tenantId });
  }
  let twelveLabsSkipReason = null;
  if (!allowTwelveLabs) {
    if (!rawClipDuration) twelveLabsSkipReason = 'MISSING_CLIP_DURATION';
    else if (rawClipDuration > globalMaxClipSeconds) twelveLabsSkipReason = 'CLIP_TOO_LONG';
    else if (!effectiveBehaviors.length) twelveLabsSkipReason = 'NO_BEHAVIORS';
    else if (mode === 'OFF') twelveLabsSkipReason = 'MODE_OFF';
    else if (!isTwelveLabsEnabled()) twelveLabsSkipReason = 'DISABLED';
  }
  if (!allowTwelveLabs) {
    const skipMeta = { suspiciousEventId, tenantId: event.tenantId, reason: twelveLabsSkipReason || 'UNKNOWN', mode, rawClipDuration };
    log('12LABS_SKIPPED_HARD', skipMeta);
    // eslint-disable-next-line no-console
    console.log('[12LABS_SKIPPED_HARD]', skipMeta);
  }
  if (allowTwelveLabs) {
    const runsToday = await countDailyTwelveLabsAnalyzeRuns(event.tenantId);
    const runLimit = getTwelveLabsMaxAnalyzeRunsPerTenantPerDay();
    if (runsToday >= runLimit) {
      allowTwelveLabs = false;
      // eslint-disable-next-line no-console
      console.log('[12LABS_SKIPPED_LIMIT] tenantId reached daily 12Labs Analyze limit; skipping 12Labs for this run.', { tenantId: event.tenantId, runsToday, runLimit });
      twelveLabsSkipReason = 'DAILY_LIMIT';
    }
    if (allowTwelveLabs) {
      await checkTwelveLabsLimits(event.tenantId);
    }
  }

  const twelveLabsPhaseStart = Date.now();
  const tlResult = allowTwelveLabs
    ? await runTwelveLabsAugmentation({
      event,
      clipUrl,
      mode,
      behaviorQueries: effectiveBehaviors,
      clipDurationLimitSeconds,
    })
    : {
      incidents: [],
      detections: [],
      attempted: false,
      usageCount: 0,
      hybridSegments: [],
      investigatorMeta: [],
      skipReason: twelveLabsSkipReason,
    };
  const skipReasonFromRun = tlResult.skipReason || null;
  if (skipReasonFromRun && !twelveLabsSkipReason) {
    twelveLabsSkipReason = skipReasonFromRun;
  }
  if (allowTwelveLabs && skipReasonFromRun && !tlResult.attempted) {
    twelveLabsSkipReason = skipReasonFromRun;
  }
  if ((!allowTwelveLabs || !tlResult.attempted)) {
    try {
      await createUsageLog({
        tenantId: event.tenantId,
        suspiciousEventId: event.id,
        clipUrl,
        behaviorKey: 'SKIPPED',
        risk: twelveLabsSkipReason || 'SKIPPED',
        segmentCount: 0,
        status: 'SKIPPED',
        skipReason: twelveLabsSkipReason || skipReasonFromRun || 'SKIPPED',
        mode,
        indexId: null,
        assetId: null,
        taskId: null,
        startedAt: new Date(),
        completedAt: new Date(),
        durationMs: 0,
      });
    } catch (_err) {
      // ignore logging failures
    }
  }
  const twelveLabsPhaseDurationMs = Date.now() - twelveLabsPhaseStart;

  if (runLog?.id) {
    await updateAnalyzeRunLog(runLog.id, {
      usedTwelveLabs: tlResult.attempted,
      twelveLabsIncidentCount: tlResult.incidents?.length || 0,
      twelveLabsPhaseDurationMs: tlResult.attempted ? twelveLabsPhaseDurationMs : null,
      skipReason: !tlResult.attempted ? twelveLabsSkipReason || null : undefined,
    }).catch(() => {});
  }

  const hybridSegments = Array.isArray(tlResult.hybridSegments) ? tlResult.hybridSegments : [];
  const investigatorMetaMap = new Map();
  (tlResult.investigatorMeta || []).forEach((meta) => {
    if (meta?.incidentId) investigatorMetaMap.set(meta.incidentId, meta);
  });
  const hybridIncidentIds = new Set((tlResult.incidents || []).map((inc) => inc.id));
  const dominanceMeta = {
    suspiciousEventId,
    hybridSegments: hybridSegments.length,
    twelveLabsIncidents: tlResult.incidents?.length || 0,
    twelveLabsAttempted: tlResult.attempted,
  };
  // eslint-disable-next-line no-console
  console.log(hybridSegments.length > 0 ? '[HYBRID_DOMINANT = TRUE]' : '[LEGACY_FALLBACK_ALLOWED]', dominanceMeta);
  log(hybridSegments.length > 0 ? 'HYBRID_DOMINANT' : 'LEGACY_FALLBACK_ALLOWED', dominanceMeta);
  let behaviorDetections = [];
  let behaviorIncidents = [];
  if (!hybridSegments.length) {
    behaviorDetections = runBehaviorDetectors({
      clip: event,
      posEvents,
      twelveLabs: tlResult.detections || [],
    });
    behaviorIncidents = behaviorDetections.map((det) => detectionToIncident(det, event, nowIso));
  }

  if (tlResult.attempted) {
    try {
      if (repos?.toolUsage?.increment) {
        await repos.toolUsage.increment(event.tenantId, 'vision', 1);
      } else {
        db.toolUsage = db.toolUsage || [];
        db.toolUsage.push({
          id: uuid(),
          tenantId: event.tenantId,
          toolKey: 'vision',
          count: 1,
          lastUsedAt: new Date().toISOString(),
        });
        save();
      }
    } catch (_err) {
      // ignore usage logging failures
    }
  }

  const twelveLabsIncidents = tlResult.incidents || [];

  const incidentAssembly = hybridSegments.length
    ? twelveLabsIncidents.concat(refinedIncidents)
    : refinedIncidents.concat(behaviorIncidents).concat(twelveLabsIncidents);
  const allIncidents = incidentAssembly
    .map((i) => ({
      ...i,
      tenantId: event.tenantId,
      suspiciousEventId,
      eventTimestamp: i.eventTimestamp || event.timestamp,
    }));
  const merged = mergeOverlappingIncidents(allIncidents);
  const mergedHybridIds = new Set(merged.map((i) => i.id));
  const lostHybridIds = [...hybridIncidentIds].filter((id) => !mergedHybridIds.has(id));
  if (hybridSegments.length && hybridIncidentIds.size && lostHybridIds.length) {
    const errMeta = { suspiciousEventId, lostHybridIds, hybridIncidentCount: hybridIncidentIds.size, mergedCount: merged.length };
    log('HYBRID_INCIDENTS_DROPPED', errMeta);
    // eslint-disable-next-line no-console
    console.error('[HYBRID_INCIDENTS_DROPPED]', errMeta);
    const err = new Error('Hybrid incidents were merged away');
    err.code = 'HYBRID_DROPPED';
    err.details = errMeta;
    throw err;
  }
  const ordered = merged
    .map((i) => {
      const existingStart = Number.isFinite(Number(i.startOffsetSeconds))
        ? Number(i.startOffsetSeconds)
        : Number.isFinite(Number(i.incidentStartSeconds)) ? Number(i.incidentStartSeconds) : null;
      const existingEnd = Number.isFinite(Number(i.endOffsetSeconds))
        ? Number(i.endOffsetSeconds)
        : Number.isFinite(Number(i.incidentEndSeconds)) ? Number(i.incidentEndSeconds) : null;
      const offsets = existingStart === null
        ? clipOffsets(i.eventTimestamp, event)
        : { startOffsetSeconds: existingStart, endOffsetSeconds: existingEnd };
      return {
        ...i,
        startOffsetSeconds: offsets.startOffsetSeconds,
        endOffsetSeconds: offsets.endOffsetSeconds,
        incidentStartSeconds: offsets.startOffsetSeconds,
        incidentEndSeconds: offsets.endOffsetSeconds,
      };
    })
    .sort((a, b) => {
      const aStart = a.startOffsetSeconds ?? Number.MAX_SAFE_INTEGER;
      const bStart = b.startOffsetSeconds ?? Number.MAX_SAFE_INTEGER;
      return aStart - bStart;
    });

  const normalizedIncidents = ordered.map((i) => {
    const duration = Number.isFinite(Number(event.clipDurationSeconds)) ? Number(event.clipDurationSeconds) : null;
    const start = Number.isFinite(Number(i.startOffsetSeconds)) ? Number(i.startOffsetSeconds) : 0;
    const defaultEnd = start + 6;
    let end = Number.isFinite(Number(i.endOffsetSeconds)) ? Number(i.endOffsetSeconds) : defaultEnd;
    let clampedStart = start;
    if (duration) {
      clampedStart = Math.max(0, Math.min(start, duration));
      end = Math.min(duration, Math.max(end, clampedStart));
    }
    const withOffsets = {
      ...i,
      startOffsetSeconds: parseFloat(clampedStart.toFixed(2)),
      endOffsetSeconds: parseFloat(end.toFixed(2)),
      incidentStartSeconds: parseFloat(clampedStart.toFixed(2)),
      incidentEndSeconds: parseFloat(end.toFixed(2)),
    };
    return ensureNotesWithSource(withOffsets);
  });

  if (hybridSegments.length && hybridIncidentIds.size && !normalizedIncidents.some((i) => hybridIncidentIds.has(i.id))) {
    const errMeta = { suspiciousEventId, stage: 'NORMALIZED', hybridIncidentCount: hybridIncidentIds.size };
    log('HYBRID_INCIDENTS_REMOVED', errMeta);
    // eslint-disable-next-line no-console
    console.error('[HYBRID_INCIDENTS_REMOVED]', errMeta);
    const err = new Error('Hybrid incidents were removed during normalization');
    err.code = 'HYBRID_NORMALIZATION_LOSS';
    err.details = errMeta;
    throw err;
  }

  normalizedIncidents.forEach((incident) => {
    const meta = investigatorMetaMap.get(incident.id);
    if (meta?.used && Number.isFinite(Number(meta.refinedStartSeconds)) && Number.isFinite(Number(meta.refinedEndSeconds))) {
      const clampStart = Math.max(0, Number(meta.refinedStartSeconds));
      const boundedDuration = Number.isFinite(rawClipDuration) ? Number(rawClipDuration) : null;
      const clampEndRaw = Number(meta.refinedEndSeconds);
      const clampEnd = boundedDuration !== null ? Math.min(boundedDuration, Math.max(clampEndRaw, clampStart)) : Math.max(clampEndRaw, clampStart);
      const overwritten = Math.abs(Number(incident.startOffsetSeconds) - clampStart) > 0.25
        || Math.abs(Number(incident.endOffsetSeconds) - clampEnd) > 0.25;
      if (overwritten) {
        const errMeta = {
          incidentId: incident.id,
          clampStart,
          clampEnd,
          finalStart: incident.startOffsetSeconds,
          finalEnd: incident.endOffsetSeconds,
        };
        log('INVESTIGATOR_BOUNDS_OVERWRITTEN', errMeta);
        // eslint-disable-next-line no-console
        console.error('[INVESTIGATOR_BOUNDS_OVERWRITTEN]', errMeta);
        const err = new Error('Investigator bounds overwritten later in pipeline');
        err.code = 'INVESTIGATOR_BOUNDS_OVERWRITTEN';
        err.details = errMeta;
        throw err;
      }
    }
  });

  // Signal quality enrichment (tiering/dedupe/fallback suppression)
  let qualityIncidents = normalizedIncidents;
  try {
    const planContext = resolvePlan({ tenantId: actualTenantId }) || {};
    const planCode = planContext?.id || planContext?.planId || planContext?.code || null;
    const windowSeconds = Number(require('../config/signalQualityPolicy').DEFAULT_POLICY?.dedupe?.windowSeconds || 0);
    let recentIncidents = [];
    const since = windowSeconds
      ? new Date(Date.now() - windowSeconds * 1000).toISOString()
      : null;
    if (repos?.aiAnalysisItems?.listByTenantId && since) {
      recentIncidents = await repos.aiAnalysisItems.listByTenantId(actualTenantId, {
        from: since,
        cameraId: event.cameraId || undefined,
      });
    } else if (db.aiAnalysisItems) {
      recentIncidents = (db.aiAnalysisItems || [])
        .filter((ri) => ri.tenantId === actualTenantId)
        .filter((ri) => !since || new Date(ri.eventTimestamp || ri.createdAt || 0) >= new Date(since))
        .filter((ri) => !event.cameraId || ri.cameraId === event.cameraId);
    }
    const qualityResult = evaluateSignalQuality({
      tenantId: actualTenantId,
      planCode,
      clipId: suspiciousEventId,
      cameraId: event.cameraId || null,
      incidents: normalizedIncidents,
      recentIncidents,
    });
    qualityIncidents = qualityResult.incidents || normalizedIncidents;
  } catch (err) {
    log('QUALITY_ENRICHMENT_FAILED', { error: err.message });
  }

  if (hybridSegments.length && hybridIncidentIds.size && !qualityIncidents.some((i) => hybridIncidentIds.has(i.id))) {
    const errMeta = { suspiciousEventId, stage: 'QUALITY', hybridIncidentCount: hybridIncidentIds.size };
    log('HYBRID_INCIDENTS_REMOVED', errMeta);
    // eslint-disable-next-line no-console
    console.error('[HYBRID_INCIDENTS_REMOVED]', errMeta);
    const err = new Error('Hybrid incidents removed during quality enrichment');
    err.code = 'HYBRID_QUALITY_LOSS';
    err.details = errMeta;
    throw err;
  }

  qualityIncidents.forEach((incident) => {
    const cuesCount = Array.isArray(incident.evidence?.matchedCues) ? incident.evidence.matchedCues.length : 0;
    const investigatorUsed = Boolean(investigatorMetaMap.get(incident.id)?.used || cuesCount > 0);
    const duration = Number.isFinite(Number(incident.endOffsetSeconds)) && Number.isFinite(Number(incident.startOffsetSeconds))
      ? Number(incident.endOffsetSeconds) - Number(incident.startOffsetSeconds)
      : null;
    const payload = {
      incidentId: incident.id,
      source: incident.source || (hybridIncidentIds.has(incident.id) ? 'HYBRID' : 'LEGACY'),
      startOffsetSeconds: incident.startOffsetSeconds,
      endOffsetSeconds: incident.endOffsetSeconds,
      duration,
      summary: incident.summary || incident.notes || null,
      matchedCuesCount: cuesCount,
      investigatorUsed,
    };
    log('INCIDENT_PERSISTING', payload);
    // eslint-disable-next-line no-console
    console.log('[INCIDENT_PERSISTING]', payload);
    const legacyWindow = (payload.startOffsetSeconds === 0 && payload.endOffsetSeconds === 10)
      || (payload.startOffsetSeconds !== null
        && payload.endOffsetSeconds !== null
        && Math.abs(Number(payload.endOffsetSeconds) - Number(payload.startOffsetSeconds) - 6) < 0.01);
    if (legacyWindow) {
      const legacyMeta = { ...payload, stack: (new Error().stack || '').split('\n').slice(0, 4).join(' | ') };
      log('LEGACY_WINDOW_USED', legacyMeta);
      // eslint-disable-next-line no-console
      console.warn('[LEGACY_WINDOW_USED]', legacyMeta);
    }
  });

  const totalDurationMs = Date.now() - runStartedAt;
  if (runLog?.id) {
    await updateAnalyzeRunLog(runLog.id, {
      totalIncidentCount: normalizedIncidents.length,
      completedAt: new Date(),
      totalDurationMs,
    }).catch(() => {});
  }

  const { counts, summary } = summarize(normalizedIncidents);
  const derivedRiskLevel = deriveRiskLevelFromItems(normalizedIncidents);
  const completedAt = new Date().toISOString();
  const sourceType = event.cameraId ? 'CAMERA_DETECTION' : 'POS_EVENT';

  const analysis = {
    id: uuid(),
    tenantId: event.tenantId,
    suspiciousEventId: event.id,
    sourceType,
    sourceId: event.id,
    status: 'COMPLETE',
    riskLevel: derivedRiskLevel,
    summary: summary,
    createdAt: nowIso,
    completedAt,
    createdByUserId: triggeredByUserId,
    summaryText: summary,
    highRiskCount: counts.HIGH || 0,
    mediumRiskCount: counts.MEDIUM || 0,
    lowRiskCount: counts.LOW || 0,
  };

  const items = qualityIncidents.map((i) => ({ ...i, aiAnalysisId: analysis.id }));
  const processingMs = Math.min(8000, 1200 + (items.length * 400) + (posEvents.length * 60));
  await sleep(processingMs);
  recordAnalyzeRun(actualTenantId, suspiciousEventId);

  let storedAnalysis = analysis;
  if (repos?.aiAnalyses?.create && repos?.aiAnalysisItems?.createMany) {
    storedAnalysis = await repos.aiAnalyses.create(analysis);
    await repos.aiAnalysisItems.createMany(items);
  } else {
    db.aiAnalyses.push(analysis);
    db.aiAnalysisItems.push(...items);
    save();
  }

  try {
    await processIncidentsForAlerts({
      tenantId: event.tenantId,
      incidents: items,
      suspiciousEvent: event,
      analysis: storedAnalysis,
      repos,
    });
  } catch (err) {
    log('ALERT_PROCESSING_FAILED', { error: err.message, suspiciousEventId });
  }

  if (runLog?.id) {
    await updateAnalyzeRunLog(runLog.id, {
      totalDurationMs: Date.now() - runStartedAt,
      completedAt: new Date(),
      status: 'SUCCESS',
    }).catch(() => {});
  }

  log('COMPLETE', {
    suspiciousEventId,
    high: analysis.highRiskCount,
    medium: analysis.mediumRiskCount,
    low: analysis.lowRiskCount,
    items: items.length,
  });

  // Record clip processing metric for admin performance dashboard
  try {
    const durationMs = Date.now() - runStartedAt;
    const clipMetric = {
      tenantId: event.tenantId,
      suspiciousEventId,
      durationMs,
      totalIncidentCount: items.length,
      analysisId: analysis.id,
      timestamp: new Date().toISOString(),
    };
    if (repos?.metrics?.recordClipProcessing) {
      await repos.metrics.recordClipProcessing(clipMetric);
    } else if (db.metrics) {
      db.metrics.clipProcessing = db.metrics.clipProcessing || [];
      db.metrics.clipProcessing.push(clipMetric);
      save();
    }
  } catch (_err) {
    // ignore metric failures
  }

  // Increment tool usage for analyze visibility in admin dashboards
  try {
    if (repos?.toolUsage?.increment) {
      await repos.toolUsage.increment(event.tenantId, 'analyze', 1);
    } else {
      db.toolUsage = db.toolUsage || [];
      db.toolUsage.push({
        id: uuid(),
        tenantId: event.tenantId,
        toolKey: 'analyze',
        count: 1,
        lastUsedAt: new Date().toISOString(),
      });
      save();
    }
  } catch (_err) {
    // ignore usage logging errors
  }

  const context = repos ? await buildMetaContext(event.tenantId, repos) : null;
  return { analysis: storedAnalysis, items: items.map((i) => attachMeta(i, context)) };
}

async function createAndQueueAnalysis({
  tenantId,
  sourceType,
  sourceId,
  videoUrl = null,
  metadata = {},
  repos,
}) {
  if (!repos?.aiAnalyses) {
    throw new Error('aiAnalyses repo is required to queue analysis');
  }
  const log = baseLog.child({ tenantId, sourceType, sourceId });
  let analysis = await repos.aiAnalyses.create(tenantId, {
    tenantId,
    sourceType,
    sourceId,
    status: 'PENDING',
    riskLevel: null,
    summary: null,
    notes: null,
    provider: '12LABS',
    providerJobId: null,
    providerTaskId: null,
    startedAt: null,
    completedAt: null,
    metadata,
  });

  try {
    log.info('AI analysis queued', { analysisId: analysis.id });
    const job = await submitAnalysisJob({
      tenantId,
      sourceType,
      sourceId,
      videoUrl,
      metadata,
    });
    analysis = await repos.aiAnalyses.update(tenantId, analysis.id, {
      provider: '12LABS',
      providerJobId: job.providerJobId,
      providerTaskId: job.providerTaskId || null,
      status: 'QUEUED',
      startedAt: new Date(),
    });
    log.info('AI job submitted', {
      analysisId: analysis.id,
      providerJobId: job.providerJobId,
    });
    return analysis || { ...analysis, status: 'QUEUED' };
  } catch (err) {
    await repos.aiAnalyses.update(tenantId, analysis.id, {
      status: 'FAILED',
      notes: err.message || 'Analysis job submission failed',
      completedAt: new Date(),
    });
    log.warn('AI analysis failed to queue', { analysisId: analysis.id, error: err.message });
    throw err;
  }
}

async function findAnalysisByProviderJob({ tenantId, provider, providerJobId, repos }) {
  if (!repos?.aiAnalyses) return null;
  if (repos.aiAnalyses.findByProviderJobId) {
    return repos.aiAnalyses.findByProviderJobId(tenantId, providerJobId, provider);
  }
  if (repos.aiAnalyses.listByTenantId) {
    const list = await repos.aiAnalyses.listByTenantId(tenantId, { limit: 500 });
    return list.find((a) => a.provider === provider && a.providerJobId === providerJobId) || null;
  }
  return null;
}

async function handleAnalysisResult({
  tenantId,
  provider = '12LABS',
  providerJobId,
  rawResult,
  repos,
}) {
  if (!repos?.aiAnalyses || !repos?.aiAnalysisItems) {
    throw new Error('AI repos are required to handle analysis results');
  }
  const log = baseLog.child({ tenantId, provider, providerJobId });
  const analysis = await findAnalysisByProviderJob({ tenantId, provider, providerJobId, repos });
  if (!analysis) {
    log.warn('AI analysis not found for provider job');
    return null;
  }

  const itemsInput = parseAnalysisResult(rawResult) || [];
  const itemsWithTenant = itemsInput.map((item) => ({
    tenantId,
    aiAnalysisId: analysis.id,
    riskLevel: item.riskLevel || null,
    riskScore: item.riskScore ?? null,
    label: item.label || null,
    description: item.description || null,
    startOffsetSec: item.startOffsetSec ?? item.startOffsetSeconds ?? null,
    endOffsetSec: item.endOffsetSec ?? item.endOffsetSeconds ?? null,
    frameStart: item.frameStart ?? null,
    frameEnd: item.frameEnd ?? null,
    confidence: item.confidence ?? null,
    notes: item.notes || null,
    payload: item.payload || rawResult || null,
  }));

  let createdItems = [];
  try {
    createdItems = await repos.aiAnalysisItems.createMany(tenantId, analysis.id, itemsWithTenant);
  } catch (err) {
    await repos.aiAnalyses.update(tenantId, analysis.id, {
      status: 'FAILED',
      notes: `Item persistence failed: ${err.message || 'unknown error'}`,
      completedAt: new Date(),
    });
    log.warn('AI analysis item persistence failed', { analysisId: analysis.id, error: err.message });
    throw err;
  }

  const derivedRisk = deriveRiskLevelFromItems(createdItems) || analysis.riskLevel || null;
  const summary = buildSummaryFromItems(createdItems) || analysis.summary || analysis.summaryText || null;
  const updated = await repos.aiAnalyses.update(tenantId, analysis.id, {
    status: 'COMPLETE',
    riskLevel: derivedRisk,
    summary,
    completedAt: new Date(),
  });
  log.info('AI analysis completed', { analysisId: analysis.id, itemsCount: createdItems.length, riskLevel: derivedRisk });

  // Notify on high-risk incidents when supported by plan capabilities.
  try {
    const context = await buildMetaContext(tenantId, repos);
    const enriched = (createdItems || []).map((i) => attachMeta(i, context));
    const caps = getCapabilitiesForContext({ tenantId });
    await Promise.all(
      enriched
        .map((i) => ({ ...i, tenantId }))
        .map((incident) => {
          const decision = decideNotification({ incident, plan: { capabilities: caps } });
          if (!decision.shouldNotify) return null;
          return createIncidentNotification(incident, { repos });
        })
        .filter(Boolean),
    );
  } catch (notifyErr) {
    log.warn('incident notification creation failed', { error: notifyErr?.message });
  }

  return updated || analysis;
}

async function markAnalysisFailed({ tenantId, analysisId, reason, repos }) {
  if (!repos?.aiAnalyses) return;
  await repos.aiAnalyses.update(tenantId, analysisId, {
    status: 'FAILED',
    notes: reason || null,
    completedAt: new Date(),
  });
}

module.exports = {
  analyzeSuspiciousEvent,
  getLatestAnalysisWithItems,
  listIncidentsForTenant,
  createAndQueueAnalysis,
  handleAnalysisResult,
  markAnalysisFailed,
  detectionToIncident,
};
