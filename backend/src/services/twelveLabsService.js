const {
  getTwelveLabsConfig,
  isTwelveLabsEnabled,
  maskKey,
  preflightTwelveLabsConnectivity,
  getTwelveLabsAvailability,
  markTwelveLabsFailure,
  markTwelveLabsSuccess,
} = require('../config/twelveLabsConfig');
const { classifyFetchError, makeFetchDispatcherFromEnv } = require('../utils/networkDiagnostics');
const { logger } = require('../utils/logger');

const log = logger.child({ scope: 'twelveLabs' });
const fetchAgent = makeFetchDispatcherFromEnv();
let cooldownSkipLogged = false;

let prismaClient;
function getPrismaClient() {
  if (prismaClient !== undefined) return prismaClient;
  try {
    const { PrismaClient } = require('@prisma/client');
    prismaClient = new PrismaClient();
  } catch (err) {
    prismaClient = null;
    log.warn('Prisma unavailable for TwelveLabs meta', { error: err.message });
  }
  return prismaClient;
}

function getReadiness() {
  const cfg = getTwelveLabsConfig();
  if (!cfg.enabled) {
    const flag = (process.env.TWELVELABS_ANALYZE_ENABLED || '').toLowerCase() === 'true';
    const reason = !cfg.apiKey ? 'TWELVELABS_API_KEY missing' : !flag ? 'TWELVELABS_ANALYZE_ENABLED is not true' : 'disabled';
    return { ready: false, reason };
  }
  const availability = getTwelveLabsAvailability();
  if (availability.inCooldown) {
    return {
      ready: false,
      reason: 'NETWORK_COOLDOWN',
      availability,
    };
  }
  return { ready: true, reason: null, availability };
}

async function apiFetch(path, options = {}) {
  const cfg = getTwelveLabsConfig();
  const readiness = getReadiness();
  if (!readiness.ready) {
    const err = new Error(`12Labs not ready: ${readiness.reason}`);
    err.code = readiness.reason || 'TWELVE_LABS_NOT_READY';
    err.twelveLabs = { availability: readiness.availability || getTwelveLabsAvailability() };
    throw err;
  }
  if (!readiness.availability?.lastCheckAt) {
    await preflightTwelveLabsConnectivity().catch(() => {});
  }
  const availabilityAfterPreflight = getTwelveLabsAvailability();
  if (availabilityAfterPreflight.inCooldown) {
    const meta = {
      reason: availabilityAfterPreflight.lastError?.kind || 'NETWORK_COOLDOWN',
      cooldownUntil: availabilityAfterPreflight.cooldownUntil ? new Date(availabilityAfterPreflight.cooldownUntil).toISOString() : null,
    };
    if (!cooldownSkipLogged) {
      log.warn('12LABS_SKIP_COOLDOWN', meta);
      // eslint-disable-next-line no-console
      console.warn('[12LABS_SKIP_COOLDOWN]', meta);
      cooldownSkipLogged = true;
    }
    const err = new Error('12Labs connectivity in cooldown');
    err.code = 'TWELVE_LABS_COOLDOWN';
    err.twelveLabs = { availability: availabilityAfterPreflight };
    throw err;
  }
  const url = `${cfg.apiBase}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': cfg.apiKey,
    ...(options.headers || {}),
  };
  let res;
  let bodyText = '';
  try {
    res = await fetch(url, { ...options, headers, dispatcher: fetchAgent.dispatcher });
  } catch (err) {
    const classification = classifyFetchError(err, null, { usingProxy: fetchAgent.proxyEnabled, proxyError: fetchAgent.proxyError });
    const meta = {
      url,
      method: options.method || 'GET',
      base: cfg.apiBase,
      status: null,
      statusText: err?.name || 'FETCH_ERROR',
      errorSnippet: (err?.message || '').slice(0, 300) || null,
      apiKeyMasked: maskKey(cfg.apiKey),
      classification,
      proxyUrl: fetchAgent.proxyUrlMasked || null,
    };
    log.warn('12LABS_FETCH_ERROR', meta);
    // eslint-disable-next-line no-console
    console.warn('[12LABS_FETCH_ERROR]', meta);
    markTwelveLabsFailure(classification, { status: null, bodySnippet: meta.errorSnippet, proxy: fetchAgent, url });
    err.classification = classification;
    err.code = err.code || classification?.kind || 'TWELVE_LABS_FETCH_ERROR';
    throw err;
  }
  try {
    bodyText = await res.text();
  } catch (_err) {
    bodyText = '';
  }
  let data = null;
  try {
    data = bodyText ? JSON.parse(bodyText) : null;
  } catch (_err) {
    data = null;
  }
  if (!res.ok) {
    const classification = classifyFetchError(null, { status: res.status, statusText: res.statusText, body: bodyText, url }, { usingProxy: fetchAgent.proxyEnabled, proxyError: fetchAgent.proxyError });
    const meta = {
      url,
      method: options.method || 'GET',
      status: res.status,
      statusText: res.statusText,
      bodySnippet: bodyText ? bodyText.slice(0, 300) : null,
      base: cfg.apiBase,
      apiKeyMasked: maskKey(cfg.apiKey),
      classification,
      proxyUrl: fetchAgent.proxyUrlMasked || null,
    };
    log.warn('12LABS_FETCH_ERROR', meta);
    // eslint-disable-next-line no-console
    console.warn('[12LABS_FETCH_ERROR]', meta);
    markTwelveLabsFailure(classification, {
      status: res.status,
      bodySnippet: bodyText ? bodyText.slice(0, 400) : null,
      proxy: fetchAgent,
      url,
    });
    const err = new Error(data?.error?.message || data?.message || `12Labs request failed (${res.status})`);
    err.status = res.status;
    err.data = data || bodyText;
    err.classification = classification;
    throw err;
  }
  markTwelveLabsSuccess({ status: res.status, proxy: fetchAgent, url });
  cooldownSkipLogged = false;
  return data;
}

async function getOrCreateClipMeta(tenantId, clipUrl) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error('Prisma client unavailable for Clip12LabsMeta');
  const cfg = getTwelveLabsConfig();
  return prisma.clip12LabsMeta.upsert({
    where: { tenantId_clipUrl: { tenantId, clipUrl } },
    create: {
      tenantId,
      clipUrl,
      indexId: cfg.indexId || null,
    },
    update: {},
  });
}

async function updateClipMetaIds(tenantId, clipUrl, partial = {}) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error('Prisma client unavailable for Clip12LabsMeta update');
  const data = {};
  if (partial.indexId !== undefined) data.indexId = partial.indexId;
  if (partial.assetId !== undefined) data.assetId = partial.assetId;
  if (partial.taskId !== undefined) data.taskId = partial.taskId;
  if (!Object.keys(data).length) return null;
  return prisma.clip12LabsMeta.upsert({
    where: { tenantId_clipUrl: { tenantId, clipUrl } },
    create: { tenantId, clipUrl, ...data },
    update: data,
  });
}

let sharedIndexId = null;

async function ensureIndex(preferredIndexId = null) {
  const readiness = getReadiness();
  if (!readiness.ready) {
    log.info('12Labs disabled', { reason: readiness.reason });
    return null;
  }
  const cfg = getTwelveLabsConfig();
  if (preferredIndexId) return preferredIndexId;
  if (cfg.indexId) return cfg.indexId;
  if (sharedIndexId) return sharedIndexId;
  try {
    const payload = { name: 'sentinel-shared', engine: cfg.model };
    const data = await apiFetch('/v1/indexes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    sharedIndexId = data?.id || null;
    if (sharedIndexId) log.info('12Labs index created', { indexId: sharedIndexId, model: cfg.model });
    return sharedIndexId;
  } catch (err) {
    log.warn('12Labs index creation failed', { error: err.message });
    return null;
  }
}

async function ingestClipByUrl(indexId, clipUrl, metadata = {}) {
  const readiness = getReadiness();
  const cfg = getTwelveLabsConfig();
  if (!readiness.ready) {
    log.info('12Labs ingest skipped', { reason: readiness.reason });
    return null;
  }
  if (!indexId || !clipUrl) return null;
  try {
    const payload = {
      index_id: indexId,
      sources: [{ url: clipUrl }],
      engine: cfg.model,
      metadata,
    };
    const data = await apiFetch('/v1/indexes/upload/url', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const assetId = data?.videos?.[0]?.id || data?.id || null;
    const taskId = data?.task_id || null;
    log.info('12Labs ingest submitted', { indexId, assetId, taskId });
    return { assetId, taskId };
  } catch (err) {
    log.warn('12Labs ingest failed', { error: err.message });
    return null;
  }
}

async function pollTask(taskId, { maxAttempts = 10, delayMs = 2000 } = {}) {
  if (!taskId) return null;
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      const data = await apiFetch(`/v1/tasks/${taskId}`, { method: 'GET' });
      const status = data?.status || '';
      if (['completed', 'ready', 'succeeded', 'success'].includes(status)) return data;
      if (['failed', 'error'].includes(status)) throw new Error(`12Labs task failed: ${status}`);
    } catch (err) {
      if (i === maxAttempts - 1) throw err;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return null;
}

async function waitForAssetReady(taskIdOrAssetId) {
  if (!taskIdOrAssetId) return null;
  try {
    await pollTask(taskIdOrAssetId);
    return true;
  } catch (err) {
    log.warn('12Labs wait for asset failed', { error: err.message });
    return false;
  }
}

async function searchVideoForQuery(indexId, assetId, query) {
  if (!indexId || !assetId || !query) return [];
  const readiness = getReadiness();
  if (!readiness.ready) {
    log.info('12Labs disabled', { reason: readiness.reason });
    return [];
  }
  try {
    const payload = {
      index_id: indexId,
      query,
      video_ids: [assetId],
    };
    const data = await apiFetch('/v1/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const segments = [];
    const hits = data?.hits || data?.results || [];
    hits.forEach((hit) => {
      const start = hit?.start || hit?.start_time || hit?.start_time_sec;
      const end = hit?.end || hit?.end_time || hit?.end_time_sec;
      if (start === undefined || end === undefined) return;
      segments.push({
        startSeconds: Number(start),
        endSeconds: Number(end),
        confidence: hit?.score || hit?.confidence || null,
        label: hit?.label || hit?.description || null,
      });
    });
    log.info('12Labs search completed', { assetId, segmentsCount: segments.length });
    return segments;
  } catch (err) {
    log.warn('12Labs search failed', { error: err.message, assetId });
    return [];
  }
}

async function submitAnalysisJob({
  tenantId,
  sourceType,
  sourceId,
  videoUrl,
  metadata = {},
}) {
  const readiness = getReadiness();
  if (!readiness.ready || !videoUrl) {
    const providerJobId = `stub-job-${sourceType || 'unknown'}-${sourceId || 'unknown'}-${Date.now()}`;
    log.info('12Labs stub job created', { tenantId, providerJobId, reason: readiness.reason || 'no_video' });
    return {
      providerJobId,
      providerTaskId: null,
      rawResponse: { stub: true, metadata },
    };
  }
  // TODO: integrate with real TwelveLabs analysis submission when available
  const providerJobId = `job-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  log.info('12Labs job submitted (placeholder)', { tenantId, providerJobId, sourceType, sourceId });
  return { providerJobId, providerTaskId: null, rawResponse: { submitted: true } };
}

async function fetchAnalysisResult({ providerJobId }) {
  const readiness = getReadiness();
  if (!readiness.ready) {
    return {
      status: 'COMPLETE',
      rawResult: {
        stub: true,
        providerJobId,
      },
    };
  }
  // Placeholder polling result; integrate with real provider when ready
  return {
    status: 'PENDING',
    rawResult: null,
  };
}

function parseAnalysisResult(rawResult) {
  if (!rawResult) return [];
  if (rawResult.stub) {
    return [{
      riskLevel: 'MEDIUM',
      label: 'stub-suspicious-activity',
      description: 'Stub AI suggests reviewing this event.',
      startOffsetSec: 10,
      endOffsetSec: 20,
      confidence: 0.5,
      notes: 'Stub result; configure 12Labs for real insights.',
      payload: rawResult,
    }];
  }
  if (Array.isArray(rawResult?.items)) {
    return rawResult.items.map((i) => ({
      riskLevel: i.risk || i.riskLevel || null,
      label: i.label || null,
      description: i.description || null,
      startOffsetSec: i.startOffsetSec ?? i.startOffsetSeconds ?? null,
      endOffsetSec: i.endOffsetSec ?? i.endOffsetSeconds ?? null,
      frameStart: i.frameStart ?? null,
      frameEnd: i.frameEnd ?? null,
      confidence: i.confidence ?? null,
      notes: i.notes || null,
      payload: i,
    }));
  }
  return [];
}

module.exports = {
  isTwelveLabsEnabled,
  getTwelveLabsConfig,
  ensureIndex,
  ingestClipByUrl,
  waitForAssetReady,
  searchVideoForQuery,
  getOrCreateClipMeta,
  updateClipMetaIds,
  submitAnalysisJob,
  fetchAnalysisResult,
  parseAnalysisResult,
  preflightTwelveLabsConnectivity,
  getTwelveLabsAvailability,
};
