// Prisma schema does not yet include WhatsApp configs. Use the in-memory implementation
// to maintain behaviour parity across drivers.
module.exports = require('../memory/whatsappConfigsRepo');
