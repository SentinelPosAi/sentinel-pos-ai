const path = require('path');
const fs = require('fs-extra');
const { execFile } = require('child_process');
const os = require('os');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getFfmpegBinary } = require('../utils/ffmpegResolver');

const DEFAULT_TIMEOUT_MS = Number(process.env.FFMPEG_TIMEOUT_MS || 15000);
const FFMPEG_BIN = getFfmpegBinary();
const STORAGE_DRIVER = process.env.STORAGE_DRIVER || 'local';
const S3_BUCKET = process.env.S3_BUCKET;
const S3_REGION = process.env.S3_REGION;
const GCS_BUCKET = process.env.GCS_BUCKET;
const GCS_PREFIX = process.env.GCS_PREFIX || '';

function getS3Client() {
  if (STORAGE_DRIVER !== 's3') return null;
  if (!S3_BUCKET || !S3_REGION) return null;
  return new S3Client({
    region: S3_REGION,
    credentials: process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
      ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
      : undefined,
  });
}

async function uploadToS3IfNeeded({ filePath, key }) {
  const client = getS3Client();
  if (!client) return key;
  try {
    const body = await fs.readFile(filePath);
    const s3Key = key.replace(/^local:\/\//, '');
    await client.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      Body: body,
      ContentType: filePath.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg',
    }));
    return `s3://${S3_BUCKET}/${s3Key}`;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[capture] s3 upload failed', err?.message || err);
    return key;
  }
}

async function uploadToGcsIfNeeded({ filePath, key }) {
  if (STORAGE_DRIVER !== 'gcs') return key;
  // Lightweight placeholder: store path prefix to indicate target bucket; real upload can be wired later.
  const prefix = GCS_PREFIX ? `${GCS_PREFIX.replace(/\/+$/, '')}/` : '';
  return `gcs://${GCS_BUCKET || 'bucket'}/${prefix}${key.replace(/^local:\/\//, '')}`;
}

function runFfmpeg(args, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const proc = execFile(FFMPEG_BIN, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        return reject(err);
      }
      return resolve({ stdout, stderr });
    });
    if (proc.stderr) {
      proc.stderr.on('data', () => {});
    }
  });
}

async function ensureDir(dir) {
  await fs.ensureDir(dir);
}

async function writeFramesToDir({ frames = [], dir, detectionId }) {
  await ensureDir(dir);
  const written = [];
  let index = 1;
  for (const frame of frames) {
    const target = path.join(dir, `${detectionId}-frame-${String(index).padStart(3, '0')}.jpg`);
    await fs.writeFile(target, frame);
    written.push(target);
    index += 1;
  }
  return written;
}

async function captureFromFrames({
  frames = [],
  outputDir,
  storageKeyPrefix,
  detectionId,
  frameRate = 3,
  stillCount = 3,
  clipDurationSeconds,
}) {
  if (!frames.length) {
    return writeFallbackArtifacts({
      outputDir,
      detectionId,
      storageKeyPrefix,
      stillCount,
      detectionType: 'detection',
      timestamp: new Date().toISOString(),
      preRollMs: 0,
      postRollMs: 0,
      clipDurationSeconds: clipDurationSeconds || Math.max(3, Math.min(30, Number(process.env.VISION_MAX_CLIP_SECONDS || 12))),
    });
  }
  const safeStillCount = Math.max(1, Math.min(10, stillCount || 3));
  const tmpDir = path.join(outputDir, '..', '..', 'tmp', detectionId);
  await ensureDir(tmpDir);
  const files = await writeFramesToDir({ frames, dir: tmpDir, detectionId });
  const clipPath = path.join(outputDir, `${detectionId}.mp4`);
  const thumbnailPath = path.join(outputDir, `${detectionId}.jpg`);
  const relPrefix = `${storageKeyPrefix}/${detectionId}`;
  const stillFrameStorageKeys = [];
  const stillPaths = [];
  try {
    const ffArgs = [
      '-y',
      '-framerate',
      String(frameRate),
      '-i',
      path.join(tmpDir, `${detectionId}-frame-%03d.jpg`),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      clipPath,
    ];
    await runFfmpeg(ffArgs, DEFAULT_TIMEOUT_MS * 2);
    const thumbSource = files[Math.min(files.length - 1, Math.floor(files.length / 2))];
    await fs.copy(thumbSource, thumbnailPath);
    const step = Math.max(1, Math.floor(files.length / safeStillCount));
    for (let i = 0; i < files.length && stillFrameStorageKeys.length < safeStillCount; i += step) {
      const target = path.join(outputDir, `${detectionId}-still-${String(stillFrameStorageKeys.length + 1).padStart(2, '0')}.jpg`);
      await fs.copy(files[i], target);
      stillPaths.push(target);
      stillFrameStorageKeys.push(`${relPrefix}-still-${String(stillFrameStorageKeys.length + 1).padStart(2, '0')}.jpg`);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[capture] captureFromFrames failed', err?.message || err);
    return writeFallbackArtifacts({
      outputDir,
      detectionId,
      storageKeyPrefix,
      stillCount: safeStillCount,
      detectionType: 'detection',
      timestamp: new Date().toISOString(),
      preRollMs: 0,
      postRollMs: 0,
      clipDurationSeconds: clipDurationSeconds || Math.max(3, Math.min(30, Number(process.env.VISION_MAX_CLIP_SECONDS || 12))),
    });
  } finally {
    fs.remove(tmpDir).catch(() => {});
  }
  let clipStorageKey = await uploadToS3IfNeeded({ filePath: clipPath, key: `${relPrefix}.mp4` });
  clipStorageKey = await uploadToGcsIfNeeded({ filePath: clipPath, key: clipStorageKey });
  let thumbnailStorageKey = await uploadToS3IfNeeded({ filePath: thumbnailPath, key: `${relPrefix}.jpg` });
  thumbnailStorageKey = await uploadToGcsIfNeeded({ filePath: thumbnailPath, key: thumbnailStorageKey });
  const uploadedStills = [];
  for (let i = 0; i < stillFrameStorageKeys.length; i += 1) {
    let next = await uploadToS3IfNeeded({ filePath: stillPaths[i], key: stillFrameStorageKeys[i] });
    next = await uploadToGcsIfNeeded({ filePath: stillPaths[i], key: next });
    uploadedStills.push(next);
  }
  return {
    clipStorageKey,
    thumbnailStorageKey,
    stillFrameStorageKeys: uploadedStills,
    clipDurationSeconds: clipDurationSeconds || Math.round(frames.length / frameRate),
    clipPreRollMs: 0,
    clipPostRollMs: 0,
  };
}

async function writeFallbackArtifacts({
  outputDir,
  detectionId,
  storageKeyPrefix,
  stillCount,
  detectionType,
  timestamp,
  preRollMs,
  postRollMs,
  clipDurationSeconds,
}) {
  await ensureDir(outputDir);
  const clipPath = path.join(outputDir, `${detectionId}.mp4`);
  const thumbPath = path.join(outputDir, `${detectionId}.jpg`);
  const stillFramePaths = Array.from({ length: stillCount }, (_v, idx) => path.join(outputDir, `${detectionId}-still-${String(idx + 1).padStart(2, '0')}.jpg`));
  const marker = `Placeholder artifact for ${detectionType || 'detection'} at ${timestamp || new Date().toISOString()} preRoll=${preRollMs} postRoll=${postRollMs} duration=${clipDurationSeconds}`;
  const blankPixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');
  await fs.writeFile(clipPath, marker);
  await fs.writeFile(thumbPath, blankPixel);
  await Promise.all(stillFramePaths.map((fp) => fs.writeFile(fp, blankPixel)));
  return {
    clipStorageKey: `${storageKeyPrefix}/${detectionId}.mp4`,
    thumbnailStorageKey: `${storageKeyPrefix}/${detectionId}.jpg`,
    stillFrameStorageKeys: stillFramePaths.map((_fp, idx) => `${storageKeyPrefix}/${detectionId}-still-${String(idx + 1).padStart(2, '0')}.jpg`),
  };
}

async function captureClipAndStills({
  sourceUrl,
  outputDir,
  storageKeyPrefix,
  detectionId,
  clipDurationSeconds = 10,
  stillCount = 3,
  stillGapMs = 500,
  preRollMs = 0,
  postRollMs = 0,
  detectionType = 'detection',
  timestamp = new Date().toISOString(),
}) {
  const safeDuration = Math.max(3, Math.min(30, Number(clipDurationSeconds) || 10));
  const safeStillCount = Math.max(1, Math.min(10, Number(stillCount) || 3));
  await ensureDir(outputDir);
  const clipPath = path.join(outputDir, `${detectionId}.mp4`);
  const thumbnailPath = path.join(outputDir, `${detectionId}.jpg`);
  const stillPattern = path.join(outputDir, `${detectionId}-still-%02d.jpg`);
  let stillPaths = [];

  if (!sourceUrl) {
    return {
      ...(await writeFallbackArtifacts({
        outputDir,
        detectionId,
        storageKeyPrefix,
        stillCount: safeStillCount,
        detectionType,
        timestamp,
        preRollMs,
        postRollMs,
        clipDurationSeconds: safeDuration,
      })),
      clipDurationSeconds: safeDuration,
      clipPreRollMs: preRollMs,
      clipPostRollMs: postRollMs,
      fallback: true,
    };
  }

  try {
    // Capture a short clip from the source stream
    const clipArgs = [
      '-y',
      '-i',
      sourceUrl,
      '-t',
      String(safeDuration),
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      clipPath,
    ];
    await runFfmpeg(clipArgs);

    // Generate thumbnail
    const thumbArgs = ['-y', '-i', clipPath, '-vframes', '1', '-q:v', '3', thumbnailPath];
    await runFfmpeg(thumbArgs);

    // Extract stills evenly spaced
    const fps = 1000 / stillGapMs;
    const stillArgs = ['-y', '-i', clipPath, '-vf', `fps=${fps}`, '-vframes', String(safeStillCount), stillPattern];
    await runFfmpeg(stillArgs);
    stillPaths = Array.from({ length: safeStillCount }, (_v, idx) => path.join(outputDir, `${detectionId}-still-${String(idx + 1).padStart(2, '0')}.jpg`));
    let stillFrameStorageKeys = Array.from({ length: safeStillCount }, (_v, idx) => `${storageKeyPrefix}/${detectionId}-still-${String(idx + 1).padStart(2, '0')}.jpg`);
    let clipStorageKey = await uploadToS3IfNeeded({ filePath: clipPath, key: `${storageKeyPrefix}/${detectionId}.mp4` });
    clipStorageKey = await uploadToGcsIfNeeded({ filePath: clipPath, key: clipStorageKey });
    let thumbnailStorageKey = await uploadToS3IfNeeded({ filePath: thumbnailPath, key: `${storageKeyPrefix}/${detectionId}.jpg` });
    thumbnailStorageKey = await uploadToGcsIfNeeded({ filePath: thumbnailPath, key: thumbnailStorageKey });
    const uploadedStills = [];
    for (let i = 0; i < stillFrameStorageKeys.length; i += 1) {
      let next = await uploadToS3IfNeeded({ filePath: stillPaths[i], key: stillFrameStorageKeys[i] });
      next = await uploadToGcsIfNeeded({ filePath: stillPaths[i], key: next });
      uploadedStills.push(next);
    }
    stillFrameStorageKeys = uploadedStills;

    return {
      clipStorageKey,
      thumbnailStorageKey,
      stillFrameStorageKeys,
      clipDurationSeconds: safeDuration,
      clipPreRollMs: preRollMs,
      clipPostRollMs: postRollMs,
      fallback: false,
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[capture] ffmpeg failed, falling back to placeholders', err?.stderr || err?.message || err);
    return {
      ...(await writeFallbackArtifacts({
        outputDir,
        detectionId,
        storageKeyPrefix,
        stillCount: safeStillCount,
        detectionType,
        timestamp,
        preRollMs,
        postRollMs,
        clipDurationSeconds: safeDuration,
      })),
      clipDurationSeconds: safeDuration,
      clipPreRollMs: preRollMs,
      clipPostRollMs: postRollMs,
      fallback: true,
    };
  }
}

module.exports = {
  captureClipAndStills,
  captureFromFrames,
};
