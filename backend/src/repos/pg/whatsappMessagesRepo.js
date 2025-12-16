// Prisma schema does not yet include WhatsApp message logging. Fall back to the memory
// implementation to preserve logging behaviour.
module.exports = require('../memory/whatsappMessagesRepo');
