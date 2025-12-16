const { db, save, ensureId, clone } = require('./base');

function ensureArrays() {
  db.knowledgeDocs = db.knowledgeDocs || [];
  db.knowledgeEmbeddings = db.knowledgeEmbeddings || [];
}

function cloneDocs(items = []) {
  return clone(items);
}

async function listByTenantId(tenantId) {
  ensureArrays();
  return cloneDocs(db.knowledgeDocs.filter((d) => d.tenantId === tenantId));
}

async function getById(id) {
  ensureArrays();
  return cloneDocs(db.knowledgeDocs.find((d) => d.id === id) || null);
}

async function create(tenantId, data = {}) {
  ensureArrays();
  const now = new Date().toISOString();
  const doc = {
    ...data,
    id: ensureId(data),
    tenantId,
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  };
  db.knowledgeDocs.push(doc);
  save();
  return cloneDocs(doc);
}

async function update(id, updates = {}) {
  ensureArrays();
  const doc = db.knowledgeDocs.find((d) => d.id === id);
  if (!doc) return null;
  Object.assign(doc, updates, { updatedAt: updates.updatedAt || new Date().toISOString() });
  save();
  return cloneDocs(doc);
}

async function remove(id) {
  ensureArrays();
  const before = db.knowledgeDocs.length;
  db.knowledgeDocs = db.knowledgeDocs.filter((d) => d.id !== id);
  db.knowledgeEmbeddings = db.knowledgeEmbeddings.filter((e) => e.docId !== id);
  save();
  return before !== db.knowledgeDocs.length;
}

async function listEmbeddingsByTenantId(tenantId, { docIds } = {}) {
  ensureArrays();
  const allowedIds = docIds ? new Set(docIds) : null;
  const items = db.knowledgeEmbeddings.filter((e) => {
    if (tenantId && e.tenantId !== tenantId) return false;
    if (allowedIds && !allowedIds.has(e.docId)) return false;
    return true;
  });
  return clone(items);
}

async function replaceEmbeddingsForDoc(docId, tenantId, embeddings = []) {
  ensureArrays();
  db.knowledgeEmbeddings = db.knowledgeEmbeddings.filter((e) => e.docId !== docId && (!tenantId || e.tenantId !== tenantId));
  const now = new Date().toISOString();
  const payloads = embeddings.map((e) => ({
    id: ensureId(e),
    tenantId,
    docId,
    chunkIndex: e.chunkIndex ?? 0,
    text: e.text || '',
    vector: e.vector || [],
    createdAt: e.createdAt || now,
  }));
  db.knowledgeEmbeddings.push(...payloads);
  save();
  return clone(payloads);
}

async function deleteEmbeddingsForDoc(docId, tenantId) {
  ensureArrays();
  db.knowledgeEmbeddings = db.knowledgeEmbeddings.filter((e) => !(e.docId === docId && (!tenantId || e.tenantId === tenantId)));
  save();
}

module.exports = {
  listAllDocs: async () => {
    ensureArrays();
    return cloneDocs(db.knowledgeDocs);
  },
  listDocs: listByTenantId,
  getDoc: getById,
  createDoc: create,
  updateDoc: update,
  deleteDoc: remove,
  upsertEmbedding: async (data) => {
    ensureArrays();
    const existing = db.knowledgeEmbeddings.find((e) => e.docId === data.docId && e.chunkIndex === data.chunkIndex);
    if (existing) {
      Object.assign(existing, data);
      save();
      return clone(existing);
    }
    const created = { id: ensureId(data), ...data };
    db.knowledgeEmbeddings.push(created);
    save();
    return clone(created);
  },
  listByTenantId,
  getById,
  create,
  update,
  delete: remove,
  listEmbeddingsByTenantId,
  replaceEmbeddingsForDoc,
  deleteEmbeddingsForDoc,
};
