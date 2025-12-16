const express = require('express');
const config = require('../config');
const { getPrisma } = require('../repos/pg/prisma');

const router = express.Router();

router.get('/health', async (req, res) => {
  try {
    if (config.persistenceDriver === 'pg') {
      const prisma = getPrisma();
      await prisma.$queryRaw`SELECT 1`;
    }
    return res.json({ status: 'ok', env: config.nodeEnv });
  } catch (err) {
    return res.status(500).json({
      status: 'error',
      env: config.nodeEnv,
      message: 'Database connectivity issue',
    });
  }
});

module.exports = router;
