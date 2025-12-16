const { checkFfmpegAvailable } = require('./ffmpegResolver');

async function isFfmpegAvailable() {
  const status = await checkFfmpegAvailable().catch(() => null);
  return Boolean(status?.ffmpegAvailable);
}

module.exports = { isFfmpegAvailable };
