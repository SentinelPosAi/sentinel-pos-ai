const fs = require('fs');
const path = require('path');

function normalizeDemoClips() {
  const demoDir = path.join(__dirname, '..', '..', 'storage', 'demo');
  try {
    if (!fs.existsSync(demoDir)) return;
    const files = fs.readdirSync(demoDir);
    files.forEach((file) => {
      if (file.endsWith('.mp4.mp4')) {
        const from = path.join(demoDir, file);
        const to = path.join(demoDir, file.replace(/\.mp4\.mp4$/, '.mp4'));
        try {
          fs.renameSync(from, to);
          // eslint-disable-next-line no-console
          console.log('[demo] Renamed', file, '→', path.basename(to));
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[demo] Failed to rename', file, err?.message || err);
        }
      }
    });
    if (process.env.NODE_ENV !== 'production') {
      try {
        const finalFiles = fs.readdirSync(demoDir);
        // eslint-disable-next-line no-console
        console.log('[demo] final files', finalFiles);
      } catch (_err) {
        /* ignore */
      }
    }
  } catch (_err) {
    // swallow errors to avoid startup crash
  }
}

module.exports = { normalizeDemoClips };
