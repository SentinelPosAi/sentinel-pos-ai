const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yauzl = require('yauzl');

const HASH_ALG = 'SHA-256';

function assertFileExists(filePath) {
  if (!fs.existsSync(filePath)) {
    const err = new Error(`File not found: ${filePath}`);
    err.code = 'FILE_NOT_FOUND';
    throw err;
  }
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function readZipEntry(zipPath, entryNamePatterns = []) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr) return reject(openErr);
      let found = false;
      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        const name = entry.fileName;
        const matches = entryNamePatterns.some((p) => name === p || name.endsWith(`/${p}`));
        if (!matches) {
          zipfile.readEntry();
          return;
        }
        found = true;
        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr) {
            zipfile.close();
            return reject(streamErr);
          }
          const chunks = [];
          readStream.on('data', (c) => chunks.push(c));
          readStream.on('end', () => {
            zipfile.close();
            resolve(Buffer.concat(chunks));
          });
          readStream.on('error', (err) => {
            zipfile.close();
            reject(err);
          });
        });
      });
      zipfile.on('end', () => {
        if (!found) resolve(null);
      });
      zipfile.on('error', reject);
    });
  });
}

async function verifyZipEvidence(filePath) {
  assertFileExists(filePath);
  const actualHash = await hashFile(filePath);

  const manifestBuffer = await readZipEntry(filePath, ['manifest.json', 'evidence/manifest.json']);
  if (!manifestBuffer) {
    return {
      verified: false,
      expectedHash: null,
      actualHash,
      algorithm: HASH_ALG,
      incidentFolderId: null,
      exportedAtUtc: null,
      reason: 'manifest.json missing',
    };
  }

  let manifestJson = null;
  try {
    manifestJson = JSON.parse(manifestBuffer.toString('utf-8'));
  } catch (_err) {
    return {
      verified: false,
      expectedHash: null,
      actualHash,
      algorithm: HASH_ALG,
      incidentFolderId: null,
      exportedAtUtc: null,
      reason: 'manifest.json parse failed',
    };
  }

  const sentinel = manifestJson.sentinel || {};
  const expectedHash = sentinel.evidenceHash || manifestJson.evidenceHash || null;
  if (!expectedHash) {
    return {
      verified: false,
      expectedHash: null,
      actualHash,
      algorithm: HASH_ALG,
      incidentFolderId: sentinel.incidentFolderId || manifestJson.folderId || null,
      exportedAtUtc: sentinel.exportedAtUtc || manifestJson.exportedAt || null,
      reason: 'evidence hash missing in manifest',
    };
  }

  return {
    verified: actualHash === expectedHash,
    expectedHash,
    actualHash,
    algorithm: HASH_ALG,
    incidentFolderId: sentinel.incidentFolderId || manifestJson.folderId || null,
    exportedAtUtc: sentinel.exportedAtUtc || manifestJson.exportedAt || null,
  };
}

async function verifyPdfEvidence(filePath, expectedHash) {
  assertFileExists(filePath);
  const actualHash = await hashFile(filePath);
  return {
    verified: Boolean(expectedHash) && actualHash === expectedHash,
    expectedHash: expectedHash || null,
    actualHash,
    algorithm: HASH_ALG,
  };
}

module.exports = {
  verifyZipEvidence,
  verifyPdfEvidence,
};
