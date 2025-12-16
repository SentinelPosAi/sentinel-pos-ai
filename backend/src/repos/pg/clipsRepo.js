const memoryRepo = require('../memory/clipsRepo');
const { getPrisma } = require('./prisma');

function getModel() {
  try {
    const prisma = getPrisma();
    return prisma.suspiciousEvent || null;
  } catch (err) {
    return null;
  }
}

function matchesKey(event, key) {
  if (!event || !key) return false;
  const stills = event.stillFrameStorageKeys || [];
  return [event.clipStorageKey, event.thumbnailStorageKey, ...(stills || [])].includes(key);
}

module.exports = {
  async getById(id) {
    const model = getModel();
    if (model) {
      return model.findUnique({ where: { id } });
    }
    return memoryRepo.getById(id);
  },
  async findByStorageKey(key) {
    const model = getModel();
    if (model) {
      const match = await model.findFirst({
        where: {
          OR: [
            { clipStorageKey: key },
            { thumbnailStorageKey: key },
          ],
        },
      });
      if (match) return match;
    }
    // Prisma schema may not include still frame arrays; fallback to memory implementation to cover legacy fields.
    return memoryRepo.findByStorageKey(key);
  },
};
