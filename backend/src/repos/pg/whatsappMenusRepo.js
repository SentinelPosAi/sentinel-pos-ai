// Prisma schema does not yet include WhatsApp menu tables. Reuse the memory repo to keep
// behaviour consistent for both drivers.
module.exports = require('../memory/whatsappMenusRepo');
