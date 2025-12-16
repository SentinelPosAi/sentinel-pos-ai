let prismaInstance = null;

function getPrisma() {
  if (prismaInstance) return prismaInstance;
  const { PrismaClient } = require('@prisma/client');
  prismaInstance = new PrismaClient();
  return prismaInstance;
}

module.exports = { getPrisma };
