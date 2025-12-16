// Prisma schema does not yet include POS integrations. Fall back to the in-memory implementation
// to preserve behaviour while keeping the same interface.
module.exports = require('../memory/posIntegrationsRepo');
