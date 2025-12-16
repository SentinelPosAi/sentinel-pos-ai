const buckets = new Map();

function rateLimit({
  windowMs = 60000,
  max = 100,
  key = (req) => req.ip,
  message = 'Too many requests, slow down',
  code = 'RATE_LIMIT_EXCEEDED',
  statusCode = 429,
} = {}) {
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    const bucket = buckets.get(k) || [];
    const recent = bucket.filter((t) => now - t < windowMs);
    recent.push(now);
    buckets.set(k, recent);
    if (recent.length > max) {
      return res.status(statusCode).json({
        success: false,
        error: { code, message },
      });
    }
    return next();
  };
}

module.exports = { rateLimit };
