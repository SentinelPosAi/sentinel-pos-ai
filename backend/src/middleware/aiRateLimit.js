const buckets = new Map();

function aiRateLimit({
  windowMs = 60 * 60 * 1000,
  max = Number(process.env.AI_RATE_LIMIT_PER_TENANT || 60),
} = {}) {
  return (req, res, next) => {
    const tenantId = req.user?.tenantId || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(tenantId) || [];
    const recent = bucket.filter((t) => now - t < windowMs);
    recent.push(now);
    buckets.set(tenantId, recent);
    if (recent.length > max) {
      return res.status(429).json({
        success: false,
        error: { code: 'AI_RATE_LIMIT_EXCEEDED', message: 'You have reached the AI usage limit. Please try again later.' },
      });
    }
    return next();
  };
}

module.exports = { aiRateLimit };
