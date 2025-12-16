const express = require('express');
const { v4: uuid } = require('uuid');
const { requireAuth, requireRole } = require('../middleware/auth');
const { aiRateLimit } = require('../middleware/aiRateLimit');
const { callChatModel, embedTexts, AI_CONFIGURED } = require('../services/aiService');
const { logAudit } = require('../utils/audit');
const { getPlanForTenant } = require('../utils/tenantPlans');
const { fail, ok } = require('../utils/apiResponse');
const { analyzeSuspiciousEvent } = require('../services/analysisService');

const router = express.Router();

function chunkText(text, chunkSize = 800) {
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + chunkSize));
    i += chunkSize;
  }
  return chunks;
}

async function guardKnowledgeBase(req, res) {
  const isSuperAdmin = req.user?.role === 'super_admin' || req.user?.isSuperAdmin;
  if (isSuperAdmin) return true;
  const { capabilities } = await getPlanForTenant(req.user.tenantId || null, { repos: req.repos });
  if (!capabilities.canUseKnowledgeBase) {
    fail(res, 'KNOWLEDGE_LOCKED', 'Knowledge Base is locked on your current plan. Upgrade to access it.', 403);
    return false;
  }
  return true;
}

router.get('/knowledge-docs', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!(await guardKnowledgeBase(req, res))) return;
    const tenantId = req.user.tenantId || null;
    const scope = (req.query.scope || '').toLowerCase();
    const knowledgeRepo = req.repos.knowledge;
    const docs = await knowledgeRepo.listByTenantId(tenantId);
    const filtered = scope === 'official' ? docs.filter((d) => d.isOfficialPolicy) : docs;
    const shaped = filtered.map((d) => ({ ...d, official: Boolean(d.isOfficialPolicy) }));
    return ok(res, shaped);
  } catch (err) {
    return next(err);
  }
});

router.get('/knowledge-docs/has-official', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!(await guardKnowledgeBase(req, res))) return;
    const tenantId = req.user.tenantId || null;
    const knowledgeRepo = req.repos.knowledge;
    const docs = await knowledgeRepo.listByTenantId(tenantId);
    const hasOfficial = docs.some((d) => d.isOfficialPolicy);
    return ok(res, { hasOfficial });
  } catch (err) {
    return next(err);
  }
});

router.post('/knowledge-docs', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!(await guardKnowledgeBase(req, res))) return;
    const tenantId = req.user.tenantId || null;
    const {
      title,
      content,
      protocolCategory = '',
      severityLevel = '',
      isOfficialPolicy = false,
      appliesToRoles = [],
    } = req.body || {};
    if (!title || !content) return fail(res, 'INVALID_INPUT', 'title and content required', 400);
    const now = new Date().toISOString();
    const knowledgeRepo = req.repos.knowledge;
    const docPayload = {
      id: uuid(),
      tenantId,
      title,
      content,
      createdAt: now,
      updatedAt: now,
      protocolCategory,
      severityLevel,
      lastUpdatedByUserId: req.user.id,
      isOfficialPolicy: Boolean(isOfficialPolicy),
      appliesToRoles: Array.isArray(appliesToRoles) ? appliesToRoles : String(appliesToRoles || '').split(',').map((r) => r.trim()).filter(Boolean),
    };
    const doc = await knowledgeRepo.create(tenantId, docPayload);
    const chunks = chunkText(content, 800);
    const emb = await embedTexts({ texts: chunks });
    if (emb.ok && knowledgeRepo.replaceEmbeddingsForDoc) {
      await knowledgeRepo.replaceEmbeddingsForDoc(doc.id, tenantId, chunks.map((chunk, idx) => ({
        id: uuid(),
        tenantId,
        docId: doc.id,
        chunkIndex: idx,
        text: chunk,
        vector: emb.data[idx],
        createdAt: now,
      })));
    }
    return ok(res, doc, 201);
  } catch (err) {
    return next(err);
  }
});

router.put('/knowledge-docs/:id', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!guardKnowledgeBase(req, res)) return;
    const tenantId = req.user.tenantId || null;
    const knowledgeRepo = req.repos.knowledge;
    const doc = await knowledgeRepo.getById(req.params.id);
    if (!doc || doc.tenantId !== tenantId) return fail(res, 'NOT_FOUND', 'Doc not found', 404);
    const now = new Date().toISOString();
    const updates = {};
    if (req.body.title) updates.title = req.body.title;
    if (req.body.content) updates.content = req.body.content;
    if (req.body.protocolCategory !== undefined) updates.protocolCategory = req.body.protocolCategory;
    if (req.body.severityLevel !== undefined) updates.severityLevel = req.body.severityLevel;
    if (req.body.isOfficialPolicy !== undefined) updates.isOfficialPolicy = Boolean(req.body.isOfficialPolicy);
    if (req.body.appliesToRoles !== undefined) {
      updates.appliesToRoles = Array.isArray(req.body.appliesToRoles)
        ? req.body.appliesToRoles
        : String(req.body.appliesToRoles || '').split(',').map((r) => r.trim()).filter(Boolean);
    }
    updates.lastUpdatedByUserId = req.user.id;
    updates.updatedAt = now;
    const updatedDoc = await knowledgeRepo.update(doc.id, updates);
    const chunks = chunkText(updatedDoc.content, 800);
    const emb = await embedTexts({ texts: chunks });
    if (emb.ok && knowledgeRepo.replaceEmbeddingsForDoc) {
      await knowledgeRepo.replaceEmbeddingsForDoc(updatedDoc.id, tenantId, chunks.map((chunk, idx) => ({
        id: uuid(),
        tenantId,
        docId: updatedDoc.id,
        chunkIndex: idx,
        text: chunk,
        vector: emb.data[idx],
        createdAt: now,
      })));
    }
    return ok(res, updatedDoc);
  } catch (err) {
    return next(err);
  }
});

router.delete('/knowledge-docs/:id', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    if (!guardKnowledgeBase(req, res)) return;
    const tenantId = req.user.tenantId || null;
    const knowledgeRepo = req.repos.knowledge;
    const doc = await knowledgeRepo.getById(req.params.id);
    if (doc && doc.tenantId === tenantId) {
      await knowledgeRepo.deleteEmbeddingsForDoc(doc.id, tenantId);
      await knowledgeRepo.delete(doc.id);
    }
    return ok(res, { success: true });
  } catch (err) {
    return next(err);
  }
});

function cosine(a = [], b = []) {
  if (!a.length || !b.length) return 0;
  const dot = a.reduce((sum, v, i) => sum + v * (b[i] || 0), 0);
  const normA = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
  const normB = Math.sqrt(b.reduce((s, v) => s + v * v, 0));
  if (!normA || !normB) return 0;
  return dot / (normA * normB);
}

// Deprecated FAQ path: returns disabled to avoid customer-facing use
router.post('/faq/answer', requireAuth, requireRole(['business_user', 'super_admin']), aiRateLimit(), async (_req, res, next) => {
  try {
    return fail(res, 'FEATURE_DISABLED', 'FAQ AI is disabled. Use /api/ai/protocol/answer for security protocols.', 410);
  } catch (err) {
    return next(err);
  }
});

router.post('/protocol/answer', requireAuth, requireRole(['business_user', 'super_admin']), aiRateLimit(), async (req, res, next) => {
  try {
    if (!guardKnowledgeBase(req, res)) return;
    const tenantId = req.user.tenantId || null;
    const { question, topK = 3 } = req.body || {};
    if (!question) return fail(res, 'INVALID_INPUT', 'question required', 400);
    if (!AI_CONFIGURED) return fail(res, 'AI_CONFIG_MISSING', 'AI is not configured for this system. Please contact support.', 503);
    const knowledgeRepo = req.repos.knowledge;
    const docs = await knowledgeRepo.listByTenantId(tenantId);
    const officialDocs = docs.filter((d) => d.isOfficialPolicy);
    if (!officialDocs.length) {
      return ok(res, { success: false, error: { code: 'NO_OFFICIAL_PROTOCOLS', message: 'No security protocols configured yet.' } });
    }
    const allowedDocIds = officialDocs.map((d) => d.id);
    const embeddings = await knowledgeRepo.listEmbeddingsByTenantId(tenantId, { docIds: allowedDocIds });
    if (!embeddings.length) {
      return ok(res, { success: false, error: { code: 'NO_OFFICIAL_PROTOCOLS', message: 'No security protocols configured yet.' } });
    }
    const qEmb = await embedTexts({ texts: [question] });
    if (!qEmb.ok) {
      const status = qEmb.error.code === 'AI_RATE_LIMIT' ? 429 : 503;
      return fail(res, qEmb.error.code || 'AI_CALL_FAILED', qEmb.error.message || 'AI unavailable', status);
    }
    const vector = qEmb.data[0];
    const scored = embeddings.map((e) => ({ ...e, score: cosine(vector, e.vector || []) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(10, topK)));
    const context = scored.map((s) => {
      const doc = officialDocs.find((d) => d.id === s.docId);
      const category = doc?.protocolCategory ? `Category: ${doc.protocolCategory}\n` : '';
      const severity = doc?.severityLevel ? `Severity: ${doc.severityLevel}\n` : '';
      return `${category}${severity}Doc: ${doc?.title || s.docId}\n${s.text}`;
    }).join('\n---\n');
    const systemPrompt = 'You are Sentinel Protocol AI. Answer only with internal security procedures from the provided context. Do not provide customer support or marketing responses. If the answer is not in context, say you do not have that information.';
    const chat = await callChatModel({
      tenantId,
      systemPrompt,
      messages: [
        { role: 'user', content: `Context:\n${context}\n\nQuestion: ${question}` },
      ],
      tool: 'protocol_ai',
    });
    if (!chat.ok) {
      const status = chat.error.code === 'AI_RATE_LIMIT' ? 429 : 502;
      return fail(res, chat.error.code || 'AI_CALL_FAILED', chat.error.message || 'AI failed', status);
    }
    logAudit('ai.protocol.answer', { tenantId, userId: req.user.id, meta: { question } });
    const sources = scored.map((s) => ({
      docId: s.docId,
      title: officialDocs.find((d) => d.id === s.docId)?.title || 'Doc',
      snippet: s.text.slice(0, 200),
    }));
    return ok(res, { success: true, answer: chat.data.content, sources });
  } catch (err) {
    return next(err);
  }
});

router.post('/suspicious/analyze', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    const { suspiciousEventId, forceReanalyze = false } = req.body || {};
    if (!suspiciousEventId) return fail(res, 'INVALID_INPUT', 'suspiciousEventId required', 400);
    const tenantId = req.user.tenantId || null;
    const result = await analyzeSuspiciousEvent(suspiciousEventId, {
      tenantId,
      forceReanalyze: Boolean(forceReanalyze),
      triggeredByUserId: req.user.id,
      repos: req.repos,
    });
    return ok(res, result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
