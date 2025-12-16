const { logError } = require('../utils/logger');
const { fail } = require('../utils/apiResponse');

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const status = err.status || 500;
  const code = err.code || (status === 404 ? 'RESOURCE_NOT_FOUND' : 'INTERNAL_SERVER_ERROR');
  const message = err.message || 'Unexpected error';
  logError(message, {
    code,
    status,
    path: req.path,
    method: req.method,
    tenantId: req.user?.tenantId || null,
    userId: req.user?.id || null,
    stack: err.stack,
  });
  return fail(res, code, message, status);
}

module.exports = { errorHandler };
