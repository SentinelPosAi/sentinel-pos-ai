const fs = require('fs');
const path = require('path');
const Mp4Parser = require('mp4-parser');
const { logger } = require('./logger');

const log = logger.child({ scope: 'mp4-duration' });

async function getMp4DurationSeconds(filePath) {
  if (!filePath) return null;
  const absPath = path.resolve(filePath);
  try {
    const stats = await fs.promises.stat(absPath);
    if (!stats.isFile()) {
      log.warn('MP4_DURATION_INVALID', { filePath: absPath, reason: 'NOT_A_FILE' });
      return null;
    }
  } catch (err) {
    log.warn('MP4_DURATION_STAT_FAILED', { filePath: absPath, error: err.message });
    return null;
  }

  return new Promise((resolve) => {
    let duration = null;
    const stream = fs.createReadStream(absPath);
    const parser = new Mp4Parser();

    parser.on('data', (tag) => {
      if (tag && tag.type === 'duration' && Number.isFinite(Number(tag.value))) {
        duration = Number(tag.value);
      }
    });

    const finalize = () => resolve(duration || null);

    parser.on('error', (err) => {
      log.warn('MP4_DURATION_PARSE_FAILED', { filePath: absPath, error: err.message });
      finalize();
    });
    stream.on('error', (err) => {
      log.warn('MP4_DURATION_STREAM_FAILED', { filePath: absPath, error: err.message });
      finalize();
    });
    parser.on('end', finalize);

    stream.pipe(parser);
  });
}

module.exports = {
  getMp4DurationSeconds,
};
