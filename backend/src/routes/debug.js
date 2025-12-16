const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { getClipUrlsForEvent } = require('../storage/clips');
const { checkFfmpegAvailable } = require('../utils/ffmpegResolver');
const {
  getTwelveLabsConfig,
  maskKey,
  getTwelveLabsAvailability,
  preflightTwelveLabsConnectivity,
  dnsServersApplied,
} = require('../config/twelveLabsConfig');
const { dnsLookup, makeFetchDispatcherFromEnv, classifyFetchError } = require('../utils/networkDiagnostics');

const router = express.Router();
const LOCAL_DEBUG_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function isLocalDebugBypass(req) {
  const host = String(req.hostname || '').toLowerCase();
  return process.env.NODE_ENV !== 'production'
    && process.env.DEBUG_CLIP_URLS === '1'
    && LOCAL_DEBUG_HOSTS.has(host);
}

router.get('/clip-url/:clipId', (req, res, next) => {
  const allowBypass = isLocalDebugBypass(req);

  const handler = async () => {
    const clipId = req.params.clipId;
    const tenantId = req.user?.tenantId || null;
    const clip = await req.repos.suspiciousEvents.getById(clipId);
    if (!clip) {
      return res.status(404).json({ error: 'CLIP_NOT_FOUND' });
    }
    if (tenantId && clip.tenantId && clip.tenantId !== tenantId) {
      return res.status(404).json({ error: 'CLIP_NOT_FOUND' });
    }

    const originalUrl = clip.clipStorageKey || clip.videoClipUrl || null;
    const urls = await getClipUrlsForEvent(clip);
    const resolvedUrl = urls?.videoUrl || null;
    const isDropbox = Boolean((resolvedUrl || originalUrl || '').includes('dropbox.com'));
    const hasRaw1 = resolvedUrl ? /[?&]raw=1\b/.test(resolvedUrl) : false;

    return res.json({
      clipId: clip.id,
      originalUrl,
      resolvedUrl,
      isDropbox,
      hasRaw1,
    });
  };

  if (allowBypass) {
    handler().catch(next);
    return;
  }

  requireAuth(req, res, (authErr) => {
    if (authErr) return next(authErr);
    requireRole('business_user')(req, res, (roleErr) => {
      if (roleErr) return next(roleErr);
      handler().catch(next);
    });
  });
});

router.get('/ffmpeg', async (_req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  try {
    const status = await checkFfmpegAvailable();
    return res.json({
      ffmpegAvailable: Boolean(status?.ffmpegAvailable),
      ffprobeAvailable: Boolean(status?.ffprobeAvailable),
      ffmpegPathUsed: status?.ffmpegPathUsed || null,
      ffprobePathUsed: status?.ffprobePathUsed || null,
      versionLine: status?.ffmpegVersionLine || null,
      ffprobeVersionLine: status?.ffprobeVersionLine || null,
    });
  } catch (err) {
    return res.json({
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      ffmpegPathUsed: null,
      ffprobePathUsed: null,
      error: err?.message || 'UNKNOWN_ERROR',
    });
  }
});

router.get('/twelvelabs', async (_req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  const cfg = getTwelveLabsConfig();
  const apiKeyMasked = maskKey(cfg.apiKey);
  const base = cfg.apiBase;
  const model = cfg.model;
  const indexIdPresent = Boolean(cfg.indexId);
  const enabled = cfg.enabled;
  const availability = getTwelveLabsAvailability();
  const connectivity = await preflightTwelveLabsConnectivity().catch((err) => ({
    ok: false,
    error: err?.message || String(err),
  }));
  let dnsResult = null;
  try {
    const host = new URL(base).hostname;
    dnsResult = await dnsLookup(host);
  } catch (_err) {
    dnsResult = { error: 'BASE_URL_INVALID' };
  }
  const proxyInfo = makeFetchDispatcherFromEnv();
  return res.json({
    enabled,
    base,
    model,
    indexIdPresent,
    apiKeyMasked,
    connectivity,
    availability,
    dnsResult,
    proxy: {
      enabled: proxyInfo.proxyEnabled,
      url: proxyInfo.proxyUrlMasked,
      error: proxyInfo.proxyError || null,
    },
    dnsServersApplied: dnsServersApplied || null,
  });
});

router.get('/network', async (_req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  const proxyInfo = makeFetchDispatcherFromEnv();
  const targets = ['api.12labs.com', 'www.google.com'];
  const dnsResults = {};
  await Promise.all(targets.map(async (host) => {
    dnsResults[host] = await dnsLookup(host).catch((err) => ({ hostname: host, error: err?.message || String(err) }));
  }));

  const fetchChecks = {};
  async function safeFetch(url) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeout = setTimeout(() => controller?.abort(), 5000);
      const resPing = await fetch(url, {
        method: 'GET',
        dispatcher: proxyInfo.dispatcher,
        signal: controller ? controller.signal : undefined,
      });
      clearTimeout(timeout);
      const snippet = await resPing.text().then((t) => (t ? t.slice(0, 200) : null)).catch(() => null);
      return {
        ok: resPing.ok,
        status: resPing.status,
        statusText: resPing.statusText,
        snippet,
      };
    } catch (err) {
      const classification = classifyFetchError(err, null, { usingProxy: proxyInfo.proxyEnabled, proxyError: proxyInfo.proxyError });
      return {
        ok: false,
        status: null,
        error: err?.message || String(err),
        classification,
      };
    }
  }

  fetchChecks.api12labs = await safeFetch('https://api.12labs.com/v1/indexes');
  fetchChecks.google = await safeFetch('https://www.google.com');

  const connectivity = await preflightTwelveLabsConnectivity().catch((err) => ({
    ok: false,
    error: err?.message || String(err),
  }));
  const availability = getTwelveLabsAvailability();

  return res.json({
    dnsServersApplied: dnsServersApplied || null,
    dnsResults,
    fetchChecks,
    proxy: {
      enabled: proxyInfo.proxyEnabled,
      url: proxyInfo.proxyUrlMasked,
      error: proxyInfo.proxyError || null,
    },
    availability,
    connectivity,
  });
});

module.exports = router;
