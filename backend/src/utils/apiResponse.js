function ok(res, data = null, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data });
}

function fail(res, code, message, statusCode = 400, details = null) {
  return res.status(statusCode).json({ success: false, error: { code, message, details } });
}

module.exports = { ok, fail };
