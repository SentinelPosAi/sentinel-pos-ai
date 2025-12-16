const {
  maskKey,
  applyDnsOverrideFromEnv,
  dnsLookup,
  classifyFetchError,
  makeFetchDispatcherFromEnv,
  maskProxyUrl,
} = require('../utils/networkDiagnostics');
const { logger } = require('../utils/logger');

const TWELVELABS_API_KEY = process.env.TWELVELABS_API_KEY || '';
const TWELVELABS_API_BASE = process.env.TWELVELABS_API_BASE || 'https://api.12labs.com';
const TWELVELABS_MODEL = process.env.TWELVELABS_MODEL || 'pegasus-1.1';
const TWELVELABS_INDEX_ID = process.env.TWELVELABS_INDEX_ID || '';
const TWELVELABS_ANALYZE_ENABLED = (process.env.TWELVELABS_ANALYZE_ENABLED || '').toLowerCase() === 'true';
const TWELVELABS_CONNECTIVITY_COOLDOWN_MS = Number.isFinite(Number(process.env.TWELVELABS_CONNECTIVITY_COOLDOWN_MS))
  ? Number(process.env.TWELVELABS_CONNECTIVITY_COOLDOWN_MS)
  : 300_000;
const TWELVELABS_CONNECTIVITY_TIMEOUT_MS = Number.isFinite(Number(process.env.TWELVELABS_CONNECTIVITY_TIMEOUT_MS))
  ? Number(process.env.TWELVELABS_CONNECTIVITY_TIMEOUT_MS)
  : 8_000;

const baseLog = logger.child({ scope: '12labs-config' });

let loggedConfig = false;
let bootCheckScheduled = false;
let connectivityCheckPromise = null;
const dnsServersApplied = applyDnsOverrideFromEnv();

let availability = {
  lastOk: null,
  lastError: null,
  lastStatus: null,
  lastCheckAt: null,
  cooldownUntil: null,
  lastDnsResult: null,
  proxy: null,
  lastUrl: null,
};
let cooldownLogged = false;

function isTwelveLabsEnabled() {
  return TWELVELABS_ANALYZE_ENABLED && Boolean(TWELVELABS_API_KEY);
}

function getCooldownMs() {
  return TWELVELABS_CONNECTIVITY_COOLDOWN_MS;
}

function isInCooldown() {
  return Boolean(availability.cooldownUntil && availability.cooldownUntil > Date.now());
}

function getTwelveLabsAvailability() {
  const remaining = availability.cooldownUntil ? Math.max(0, availability.cooldownUntil - Date.now()) : 0;
  return {
    ...availability,
    inCooldown: isInCooldown(),
    cooldownMsRemaining: remaining,
    cooldownMs: getCooldownMs(),
  };
}

function setAvailability(partial = {}) {
  availability = { ...availability, ...partial };
  return availability;
}

function markSuccess(meta = {}) {
  const nowIso = new Date().toISOString();
  cooldownLogged = false;
  setAvailability({
    lastOk: nowIso,
    lastCheckAt: nowIso,
    lastStatus: meta.status ?? availability.lastStatus ?? null,
    lastError: null,
    cooldownUntil: null,
    lastDnsResult: meta.dnsResult ?? availability.lastDnsResult ?? null,
    proxy: meta.proxy ?? availability.proxy ?? null,
    lastUrl: meta.url ?? availability.lastUrl ?? null,
  });
}

function markFailure(classification = {}, meta = {}) {
  const nowIso = new Date().toISOString();
  const cooldownUntil = Date.now() + getCooldownMs();
  setAvailability({
    lastError: {
      ...classification,
      status: meta.status ?? null,
      bodySnippet: meta.bodySnippet ?? null,
      at: nowIso,
    },
    lastCheckAt: nowIso,
    cooldownUntil,
    lastStatus: meta.status ?? availability.lastStatus ?? null,
    lastDnsResult: meta.dnsResult ?? availability.lastDnsResult ?? null,
    proxy: meta.proxy ?? availability.proxy ?? null,
    lastUrl: meta.url ?? availability.lastUrl ?? null,
  });
  return availability;
}

function logConfigOnce(cfg) {
  if (loggedConfig) return;
  const meta = {
    enabled: cfg.enabled,
    base: cfg.apiBase,
    model: cfg.model,
    indexIdPresent: Boolean(cfg.indexId),
    apiKey: maskKey(cfg.apiKey),
    connectivityCooldownMs: getCooldownMs(),
    proxy: maskProxyUrl(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || null) || null,
    dnsServersApplied: dnsServersApplied || null,
  };
  baseLog.info('[12LABS_CONFIG]', meta);
  // eslint-disable-next-line no-console
  console.log('[12LABS_CONFIG]', meta);
  if (process.env.NODE_ENV !== 'production' && TWELVELABS_ANALYZE_ENABLED && !TWELVELABS_API_KEY) {
    const warnMeta = { apiKey: maskKey(cfg.apiKey), base: cfg.apiBase };
    baseLog.warn('[12LABS_MISCONFIGURED]', warnMeta);
    // eslint-disable-next-line no-console
    console.warn('[12LABS_MISCONFIGURED]', warnMeta);
  }
  loggedConfig = true;
}

function getTwelveLabsConfig() {
  const cfg = {
    apiKey: TWELVELABS_API_KEY,
    apiBase: TWELVELABS_API_BASE,
    model: TWELVELABS_MODEL,
    indexId: TWELVELABS_INDEX_ID,
    enabled: isTwelveLabsEnabled(),
    connectivityCooldownMs: getCooldownMs(),
  };
  logConfigOnce(cfg);
  return cfg;
}

async function performConnectivityCheck({ force = false } = {}) {
  const cfg = getTwelveLabsConfig();
  if (!cfg.enabled) {
    markFailure({ kind: 'DISABLED', code: 'DISABLED', message: 'TwelveLabs disabled' });
    return { ok: false, reason: 'DISABLED', availability: getTwelveLabsAvailability() };
  }
  if (!force && isInCooldown()) {
    if (!cooldownLogged) {
      const meta = {
        reason: availability.lastError?.kind || 'UNKNOWN',
        cooldownUntil: availability.cooldownUntil ? new Date(availability.cooldownUntil).toISOString() : null,
      };
      baseLog.warn('[12LABS_CONNECTIVITY_COOLDOWN]', meta);
      // eslint-disable-next-line no-console
      console.warn('[12LABS_CONNECTIVITY_COOLDOWN]', meta);
      cooldownLogged = true;
    }
    return { ok: false, reason: 'COOLDOWN', availability: getTwelveLabsAvailability() };
  }

  let targetUrl;
  let host;
  try {
    const parsed = new URL(cfg.apiBase);
    host = parsed.hostname;
    targetUrl = `${cfg.apiBase}/v1/indexes`;
  } catch (_err) {
    const classification = {
      kind: 'BASE_URL_INVALID',
      code: 'INVALID_URL',
      message: 'TWELVELABS_API_BASE is invalid',
      hint: 'Set TWELVELABS_API_BASE to https://api.12labs.com',
    };
    markFailure(classification, { url: cfg.apiBase });
    return { ok: false, classification, availability: getTwelveLabsAvailability() };
  }

  const proxyInfo = makeFetchDispatcherFromEnv();
  const dnsResult = await dnsLookup(host).catch((err) => ({ hostname: host, error: err?.message || String(err) }));

  let status = null;
  let bodyText = '';
  let classification = null;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = setTimeout(() => controller?.abort(), Math.max(1_000, TWELVELABS_CONNECTIVITY_TIMEOUT_MS));
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
      },
      dispatcher: proxyInfo.dispatcher,
      signal: controller ? controller.signal : undefined,
    });
    clearTimeout(timeout);
    status = res.status;
    bodyText = await res.text().catch(() => '');
    if (res.ok) {
      markSuccess({ status: res.status, dnsResult, proxy: proxyInfo, url: targetUrl });
      const okMeta = {
        status: res.status,
        base: cfg.apiBase,
        model: cfg.model,
        proxyEnabled: proxyInfo.proxyEnabled,
        proxyUrl: proxyInfo.proxyUrlMasked,
        apiKey: maskKey(cfg.apiKey),
      };
      baseLog.info('[12LABS_CONNECTIVITY_OK]', okMeta);
      // eslint-disable-next-line no-console
      console.log('[12LABS_CONNECTIVITY_OK]', okMeta);
      return {
        ok: true,
        status: res.status,
        availability: getTwelveLabsAvailability(),
        dnsResult,
        proxy: proxyInfo,
      };
    }
    classification = classifyFetchError(null, { status: res.status, statusText: res.statusText, body: bodyText, url: targetUrl }, { usingProxy: proxyInfo.proxyEnabled, proxyError: proxyInfo.proxyError });
  } catch (err) {
    classification = classifyFetchError(err, null, { usingProxy: proxyInfo.proxyEnabled, proxyError: proxyInfo.proxyError });
  }

  const effectiveClassification = classification || {
    kind: 'NETWORK',
    code: 'UNKNOWN',
    message: 'Unknown TwelveLabs connectivity failure',
    hint: 'Check DNS, firewall, or proxy configuration.',
  };

  markFailure(effectiveClassification, {
    status,
    bodySnippet: bodyText ? bodyText.slice(0, 400) : null,
    dnsResult,
    proxy: proxyInfo,
    url: targetUrl,
  });
  const failMeta = {
    kind: effectiveClassification?.kind || 'NETWORK',
    code: effectiveClassification?.code || null,
    hint: effectiveClassification?.hint || null,
    status,
    base: cfg.apiBase,
    cooldownMs: getCooldownMs(),
    proxyEnabled: proxyInfo.proxyEnabled,
    proxyUrl: proxyInfo.proxyUrlMasked,
    apiKey: maskKey(cfg.apiKey),
  };
  baseLog.warn('[12LABS_CONNECTIVITY_FAIL]', failMeta);
  // eslint-disable-next-line no-console
  console.warn('[12LABS_CONNECTIVITY_FAIL]', failMeta);
  cooldownLogged = true;
  return {
    ok: false,
    status,
    classification: effectiveClassification,
    availability: getTwelveLabsAvailability(),
    dnsResult,
    proxy: proxyInfo,
  };
}

async function preflightTwelveLabsConnectivity(options = {}) {
  const { force = false } = options;
  if (connectivityCheckPromise) return connectivityCheckPromise;
  connectivityCheckPromise = performConnectivityCheck({ force })
    .catch((err) => {
      const classification = classifyFetchError(err);
      markFailure(classification);
      return { ok: false, classification, availability: getTwelveLabsAvailability() };
    })
    .finally(() => {
      connectivityCheckPromise = null;
    });
  return connectivityCheckPromise;
}

function scheduleBootConnectivityCheck() {
  if (bootCheckScheduled || process.env.NODE_ENV === 'test') return;
  bootCheckScheduled = true;
  setTimeout(() => {
    preflightTwelveLabsConnectivity().catch(() => {});
  }, 50);
}

scheduleBootConnectivityCheck();

module.exports = {
  isTwelveLabsEnabled,
  getTwelveLabsConfig,
  maskKey,
  getTwelveLabsAvailability,
  preflightTwelveLabsConnectivity,
  getTwelveLabsCooldownMs: getCooldownMs,
  markTwelveLabsFailure: markFailure,
  markTwelveLabsSuccess: markSuccess,
  dnsServersApplied,
};
