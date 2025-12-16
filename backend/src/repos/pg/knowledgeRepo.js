const { v4: uuid } = require('uuid');
const memoryRepo = require('../memory/knowledgeRepo');
const { getPrisma } = require('./prisma');

function getModels() {
  try {
    const prisma = getPrisma();
    const docModel = prisma.knowledgeDoc || null;
    const embModel = prisma.knowledgeEmbedding || null;
    if (docModel && embModel) {
      return { docModel, embModel, prisma };
    }
  } catch (err) {
    // ignore
  }
  return { docModel: null, embModel: null, prisma: null };
}

module.exports = {
  async listByTenantId(tenantId) {
    const { docModel } = getModels();
    if (docModel) {
      return docModel.findMany({ where: { tenantId } });
    }
    return memoryRepo.listByTenantId(tenantId);
  },
  async getById(id) {
    const { docModel } = getModels();
    if (docModel) {
      return docModel.findUnique({ where: { id } });
    }
    return memoryRepo.getById(id);
  },
  async create(tenantId, data = {}) {
    const { docModel } = getModels();
    if (docModel) {
      const payload = {
        ...data,
        id: data.id || uuid(),
        tenantId,
      };
      return docModel.create({ data: payload });
    }
    return memoryRepo.create(tenantId, data);
  },
  async update(id, updates = {}) {
    const { docModel } = getModels();
    if (docModel) {
      try {
        return await docModel.update({ where: { id }, data: updates });
      } catch (err) {
        return null;
      }
    }
    return memoryRepo.update(id, updates);
  },
  async delete(id) {
    const { docModel, embModel, prisma } = getModels();
    if (docModel && prisma) {
      if (embModel) {
        await embModel.deleteMany({ where: { docId: id } });
      }
      try {
        await docModel.delete({ where: { id } });
        return true;
      } catch (err) {
        return false;
      }
    }
    return memoryRepo.delete(id);
  },
  async listEmbeddingsByTenantId(tenantId, opts = {}) {
    const { embModel } = getModels();
    if (embModel) {
      const where = { tenantId };
      if (opts.docIds) where.docId = { in: opts.docIds };
      return embModel.findMany({ where });
    }
    return memoryRepo.listEmbeddingsByTenantId(tenantId, opts);
  },
  async replaceEmbeddingsForDoc(docId, tenantId, embeddings = []) {
    const { embModel } = getModels();
    if (embModel) {
      await embModel.deleteMany({ where: { docId, tenantId } });
      if (embeddings.length) {
        await embModel.createMany({
          data: embeddings.map((e) => ({
            id: e.id || uuid(),
            tenantId,
            docId,
            chunkIndex: e.chunkIndex ?? 0,
            text: e.text || '',
            vector: e.vector || [],
            createdAt: e.createdAt || new Date(),
          })),
        });
      }
      return embModel.findMany({ where: { docId, tenantId } });
    }
    return memoryRepo.replaceEmbeddingsForDoc(docId, tenantId, embeddings);
  },
  async deleteEmbeddingsForDoc(docId, tenantId) {
    const { embModel } = getModels();
    if (embModel) {
      await embModel.deleteMany({ where: { docId, tenantId: tenantId || undefined } });
      return;
    }
    return memoryRepo.deleteEmbeddingsForDoc(docId, tenantId);
  },
};
