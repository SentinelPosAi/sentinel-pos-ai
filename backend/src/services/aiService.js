const OPENAI_API_KEY = process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '';
const DEFAULT_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const EMBEDDING_MODEL = process.env.OPENAI_EMBED_MODEL || 'text-embedding-3-small';
const DEFAULT_TIMEOUT_MS = 20000;
const MAX_RETRIES = 2;

async function logAi(tenantId, tool, success, errorCode, latencyMs, meta = {}) {
  try {
    if (!global.__AI_LOG_PUSH__) {
      const { buildRepos } = require('../repos');
      const repos = buildRepos();
      global.__AI_LOG_PUSH__ = async (log) => {
        if (repos.aiLogs?.create) {
          await repos.aiLogs.create(log.tenantId || tenantId, {
            tool: log.tool || tool,
            success: log.success,
            errorCode: log.errorCode,
            latencyMs: log.latencyMs,
            meta: log.meta,
            createdAt: log.createdAt || new Date().toISOString(),
          });
        }
      };
    }
    await global.__AI_LOG_PUSH__({
      tenantId,
      tool,
      success,
      errorCode,
      latencyMs,
      meta,
    });
  } catch (err) {
    // ignore logging errors
  }
}

function missingConfig() {
  return {
    ok: false,
    error: {
      code: 'AI_CONFIG_MISSING',
      message: 'AI is not configured for this system. Please contact support.',
    },
  };
}

async function withTimeout(promise, ms) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    const res = await promise(controller.signal);
    clearTimeout(timeout);
    return res;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function callChatModel({
  tenantId,
  messages,
  systemPrompt,
  modelOverride,
  maxTokens = 512,
  temperature = 0.2,
  tool = 'generic',
}) {
  if (typeof fetch !== 'function') {
    return { ok: false, error: { code: 'AI_CONFIG_MISSING', message: 'Fetch is unavailable in this runtime.' } };
  }
  if (!OPENAI_API_KEY) return missingConfig();
  const payload = {
    model: modelOverride || DEFAULT_MODEL,
    messages: [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
      ...(messages || []),
    ],
    max_tokens: maxTokens,
    temperature,
  };
  let attempt = 0;
  while (attempt <= MAX_RETRIES) {
    try {
      const res = await withTimeout(
        (signal) => fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${OPENAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal,
        }),
        DEFAULT_TIMEOUT_MS,
      );
      const data = await res.json();
      if (!res.ok) {
        const code = data?.error?.type === 'rate_limit_exceeded' ? 'AI_RATE_LIMIT' : 'AI_CALL_FAILED';
        return {
          ok: false,
          error: {
            code,
            message: data?.error?.message || 'AI request failed',
            details: data?.error || null,
          },
        };
      }
      const content = data.choices?.[0]?.message?.content || '';
      return { ok: true, data: { content, raw: data } };
    } catch (err) {
      attempt += 1;
      if (err.name === 'AbortError') {
        logAi(tenantId, tool, false, 'AI_TIMEOUT', Date.now() - start, { reason: 'timeout' });
        return { ok: false, error: { code: 'AI_TIMEOUT', message: 'AI request timed out' } };
      }
      if (attempt > MAX_RETRIES) {
        logAi(tenantId, tool, false, 'AI_CALL_FAILED', Date.now() - start, { reason: err.message });
        return { ok: false, error: { code: 'AI_CALL_FAILED', message: err.message || 'AI call failed', details: { tenantId } } };
      }
    }
  }
  return { ok: false, error: { code: 'AI_CALL_FAILED', message: 'AI call failed' } };
}

async function embedTexts({ texts }) {
  if (typeof fetch !== 'function') {
    return { ok: false, error: { code: 'AI_CONFIG_MISSING', message: 'Fetch is unavailable in this runtime.' } };
  }
  if (!OPENAI_API_KEY) return missingConfig();
  if (!Array.isArray(texts) || !texts.length) return { ok: true, data: [] };
  const payload = { model: EMBEDDING_MODEL, input: texts };
  try {
    const res = await withTimeout(
      (signal) => fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      }),
      DEFAULT_TIMEOUT_MS,
    );
    const data = await res.json();
    if (!res.ok) {
      const code = data?.error?.type === 'rate_limit_exceeded' ? 'AI_RATE_LIMIT' : 'AI_CALL_FAILED';
      return { ok: false, error: { code, message: data?.error?.message || 'Embedding failed', details: data?.error || null } };
    }
    const vectors = (data.data || []).map((d) => d.embedding);
    return { ok: true, data: vectors };
  } catch (err) {
    if (err.name === 'AbortError') return { ok: false, error: { code: 'AI_TIMEOUT', message: 'AI request timed out' } };
    return { ok: false, error: { code: 'AI_CALL_FAILED', message: err.message || 'Embedding failed' } };
  }
}

module.exports = {
  callChatModel,
  embedTexts,
  AI_CONFIGURED: Boolean(OPENAI_API_KEY),
};
