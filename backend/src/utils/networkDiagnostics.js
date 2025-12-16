const dns = require('dns');
const { URL } = require('url');
const { logger } = require('./logger');

const baseLog = logger.child({ scope: 'network-diagnostics' });

let dnsServersApplied = null;
let dnsServersLogged = false;

function maskKey(key) {
  if (!key) return 'MISSING';
  const str = String(key);
  if (str.length <= 8) return `${str.slice(0, 2)}...${str.slice(-2)} (len=${str.length})`;
  return `${str.slice(0, 4)}...${str.slice(-4)} (len=${str.length})`;
}

function maskProxyUrl(proxyUrl) {
  if (!proxyUrl) return null;
  try {
    const u = new URL(proxyUrl);
    const host = u.hostname || '';
    const port = u.port ? `:${u.port}` : '';
    const proto = u.protocol || '';
    const path = u.pathname && u.pathname !== '/' ? u.pathname : '';
    return `${proto}//${host}${port}${path}`;
  } catch (_err) {
    return proxyUrl.includes('@') ? proxyUrl.replace(/\/\/[^@]+@/, '//***@') : proxyUrl;
  }
}

function applyDnsOverrideFromEnv() {
  if (dnsServersApplied || dnsServersLogged) return dnsServersApplied;
  const raw = process.env.TWELVELABS_DNS_SERVERS || '';
  const list = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!list.length) {
    dnsServersLogged = true;
    return null;
  }
  try {
    dns.setServers(list);
    dnsServersApplied = list;
    baseLog.info('[DNS_SERVERS_SET]', { servers: list });
    // eslint-disable-next-line no-console
    console.log('[DNS_SERVERS_SET]', { servers: list });
  } catch (err) {
    baseLog.warn('[DNS_SERVERS_SET_FAIL]', { error: err?.message || String(err) });
    // eslint-disable-next-line no-console
    console.warn('[DNS_SERVERS_SET_FAIL]', { error: err?.message || String(err) });
  } finally {
    dnsServersLogged = true;
  }
  return dnsServersApplied;
}

async function dnsLookup(hostname) {
  if (!hostname) return { hostname: null, error: 'MISSING_HOST' };
  const result = { hostname, lookup: null, resolve4: null, error: null };
  result.lookup = await new Promise((resolve) => {
    dns.lookup(hostname, { all: true }, (err, addresses) => {
      if (err) return resolve({ error: err.message, code: err.code || null });
      return resolve({ addresses });
    });
  });
  result.resolve4 = await new Promise((resolve) => {
    dns.resolve4(hostname, (err, addresses) => {
      if (err) return resolve({ error: err.message, code: err.code || null });
      return resolve({ addresses });
    });
  });
  if (result.lookup?.error || result.resolve4?.error) {
    result.error = result.lookup?.error || result.resolve4?.error;
  }
  return result;
}

function classifyFetchError(err = null, responseMeta = {}, context = {}) {
  const proxyHint = context.usingProxy ? ' Proxy detected; verify proxy reachability/credentials.' : '';
  const proxyError = context.proxyError ? ` Proxy error: ${context.proxyError}` : '';
  const status = responseMeta?.status;
  if (status === 401 || status === 403) {
    return {
      kind: 'AUTH_FAILED',
      code: `HTTP_${status}`,
      message: 'TwelveLabs API authentication failed',
      hint: 'Verify TWELVELABS_API_KEY and account permissions.',
    };
  }
  if (status === 404) {
    return {
      kind: 'BASE_URL_INVALID',
      code: 'HTTP_404',
      message: 'TwelveLabs endpoint not found',
      hint: 'Check TWELVELABS_API_BASE or endpoint path.',
    };
  }
  if (status === 429) {
    return {
      kind: 'RATE_LIMIT',
      code: 'HTTP_429',
      message: 'Rate limited by TwelveLabs',
      hint: 'Slow down requests or check account limits.',
    };
  }
  if (status >= 500 && status < 600) {
    return {
      kind: 'SERVER_ERROR',
      code: `HTTP_${status}`,
      message: 'TwelveLabs server error',
      hint: 'Provider returned a 5xx; retry later.',
    };
  }
  const code = err?.code || err?.cause?.code || null;
  const message = err?.message || responseMeta?.statusText || 'Unknown error';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return {
      kind: 'DNS',
      code,
      message,
      hint: 'DNS lookup failed. Check VPN/hosts or set TWELVELABS_DNS_SERVERS.',
    };
  }
  if (code === 'CERT_HAS_EXPIRED' || code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
    return {
      kind: 'TLS',
      code,
      message,
      hint: 'TLS handshake failed. Verify corporate MITM certs or proxy TLS config.',
    };
  }
  if (err?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT' || /timeout/i.test(message)) {
    return {
      kind: 'TIMEOUT',
      code: code || 'TIMEOUT',
      message,
      hint: 'Connection timed out. Check firewall/proxy allowlist and latency.' + proxyHint,
    };
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EHOSTUNREACH') {
    return {
      kind: 'NETWORK',
      code,
      message,
      hint: 'Network connection failed. Check outbound HTTPS and firewall rules.' + proxyHint + proxyError,
    };
  }
  if (context.proxyError) {
    return {
      kind: 'PROXY',
      code: 'PROXY_ERROR',
      message: context.proxyError,
      hint: 'Proxy rejected the connection. Verify proxy URL/creds and TLS settings.',
    };
  }
  if (status) {
    return {
      kind: 'HTTP_ERROR',
      code: `HTTP_${status}`,
      message: responseMeta?.statusText || `HTTP ${status}`,
      hint: 'Request failed. Check API base URL and credentials.',
    };
  }
  return {
    kind: 'NETWORK',
    code: code || 'UNKNOWN',
    message,
    hint: 'Fetch failed. Check DNS/proxy/firewall configuration.' + proxyHint + proxyError,
  };
}

function makeFetchDispatcherFromEnv() {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || null;
  if (!proxyUrl) {
    return {
      dispatcher: undefined,
      proxyEnabled: false,
      proxyUrlMasked: null,
      proxyError: null,
    };
  }
  let ProxyAgent = null;
  try {
    ({ ProxyAgent } = require('undici'));
  } catch (_err) {
    return {
      dispatcher: undefined,
      proxyEnabled: true,
      proxyUrlMasked: maskProxyUrl(proxyUrl),
      proxyError: 'ProxyAgent unavailable; install undici >=5 or use Node 18+.',
    };
  }
  try {
    const dispatcher = new ProxyAgent(proxyUrl);
    return {
      dispatcher,
      proxyEnabled: true,
      proxyUrlMasked: maskProxyUrl(proxyUrl),
      proxyError: null,
    };
  } catch (err) {
    return {
      dispatcher: undefined,
      proxyEnabled: true,
      proxyUrlMasked: maskProxyUrl(proxyUrl),
      proxyError: err?.message || 'Proxy initialization failed',
    };
  }
}

function describeProxyEnv() {
  return {
    httpsProxy: maskProxyUrl(process.env.HTTPS_PROXY || null),
    httpProxy: maskProxyUrl(process.env.HTTP_PROXY || null),
  };
}

module.exports = {
  maskKey,
  maskProxyUrl,
  applyDnsOverrideFromEnv,
  dnsLookup,
  classifyFetchError,
  makeFetchDispatcherFromEnv,
  describeProxyEnv,
};
