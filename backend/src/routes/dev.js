const express = require('express');
const { runPlanSimulation } = require('../dev/planSimulation');

const router = express.Router();

router.get('/plan-simulation', async (req, res) => {
  try {
    const results = await runPlanSimulation(req.app);
    return res.json({ ok: true, results });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[dev] plan simulation error', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
