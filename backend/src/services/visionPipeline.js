const path = require('path');
const fs = require('fs-extra');
const { execFile } = require('child_process');
const { v4: uuid } = require('uuid');
const { db, save, liveEmitter } = require('../data/store');
const { recordClipProcessing } = require('../middleware/metrics');
const { logAudit } = require('../utils/audit');
const { logger } = require('../utils/logger');
const { captureClipAndStills, captureFromFrames } = require('../storage/capture');
const { createAndQueueAnalysis } = require('./analysisService');
const { resolveCamera: resolveCameraRecord } = require('../utils/cameraResolver');
const { getFfmpegBinary } = require('../utils/ffmpegResolver');

const DEFAULT_CLIP_SECONDS = Math.max(6, Math.min(20, Number(process.env.CLIP_SECONDS || 10)));
const DEFAULT_PRE_ROLL_MS = Number(process.env.CLIP_PRE_ROLL_MS || 2500);
const DEFAULT_POST_ROLL_MS = Number(process.env.CLIP_POST_ROLL_MS || 6500);
const DEFAULT_STILL_COUNT = Math.max(3, Number(process.env.STILL_BURST_COUNT || 3));
const STILL_GAP_MS = Number(process.env.STILL_FRAME_GAP_MS || 500);
const POS_MATCH_WINDOW_MS = Number(process.env.VISION_POS_MATCH_WINDOW_SECONDS ? Number(process.env.VISION_POS_MATCH_WINDOW_SECONDS) * 1000 : 15000);

function recordCameraHeartbeat(cameraId, status = 'online') {
  const heartbeat = {
    id: uuid(),
    cameraId,
    status,
    timestamp: new Date().toISOString(),
  };
  db.cameraHeartbeats = db.cameraHeartbeats || [];
  db.cameraHeartbeats.push(heartbeat);
  if (db.cameraHeartbeats.length > 2000) db.cameraHeartbeats = db.cameraHeartbeats.slice(-2000);
  save();
  return heartbeat;
}

async function getMappedRegister({
  tenantId,
  cameraId,
  fallbackRegisterId,
  repos = null,
  cameraMappings = null,
  registers = null,
}) {
  const mappings = cameraMappings || (repos?.cameraMappings?.listByTenantId
    ? await repos.cameraMappings.listByTenantId(tenantId)
    : (db.cameraMappings || []));
  const registersList = registers || (repos?.registers?.listByTenantId
    ? await repos.registers.listByTenantId(tenantId)
    : (db.registers || []));

  const mapping = mappings.find((m) => m.tenantId === tenantId && m.cameraId === cameraId);
  if (mapping && mapping.registerId) {
    const reg = registersList.find((r) => r.id === mapping.registerId);
    if (reg) return { register: reg, mappingStatus: 'MAPPED_CAMERA', mapping };
  }
  const fallback = registersList.find((r) => r.id === fallbackRegisterId);
  if (fallback) return { register: fallback, mappingStatus: mapping ? 'MAPPED_LABEL_ONLY' : 'REGISTER_FALLBACK', mapping };
  return { register: null, mappingStatus: mapping ? 'CAMERA_UNMAPPED_REGISTER_MISSING' : 'CAMERA_UNMAPPED', mapping };
}

async function matchPosEventByTime({
  tenantId,
  registerId,
  locationId,
  timestamp,
  cameraId,
  repos = null,
  cameraMappings = null,
  posEvents = null,
}) {
  const ts = new Date(timestamp).getTime();
  if (Number.isNaN(ts)) return { posEvent: null, mappingStatus: 'NO_TIMESTAMP' };
  const mappings = cameraMappings || (repos?.cameraMappings?.listByTenantId
    ? await repos.cameraMappings.listByTenantId(tenantId)
    : (db.cameraMappings || []));
  const allowedRegisters = mappings
    .filter((m) => m.tenantId === tenantId && m.cameraId === cameraId)
    .map((m) => m.registerId)
    .filter(Boolean);
  let events = posEvents;
  if (!events) {
    if (repos?.posEvents?.listByTenantId) {
      const from = new Date(ts - POS_MATCH_WINDOW_MS).toISOString();
      const to = new Date(ts + POS_MATCH_WINDOW_MS).toISOString();
      events = await repos.posEvents.listByTenantId(tenantId, { from, to, registerId: allowedRegisters.length ? null : registerId });
    } else {
      events = db.posEvents || [];
    }
  }
  const filtered = events.filter((e) => {
    if (e.tenantId !== tenantId) return false;
    if (allowedRegisters.length) {
      return allowedRegisters.includes(e.registerId);
    }
    if (registerId && e.registerId && e.registerId !== registerId) return false;
    if (!registerId && locationId && e.locationId !== locationId) return false;
    return true;
  });
  const scored = filtered
    .map((event) => ({ event, delta: Math.abs(new Date(event.timestamp).getTime() - ts) }))
    .filter((r) => r.delta <= POS_MATCH_WINDOW_MS)
    .sort((a, b) => a.delta - b.delta);
  return { posEvent: scored.length ? scored[0].event : null, mappingStatus: allowedRegisters.length ? 'MAPPED' : 'FALLBACK_TIME_WINDOW' };
}

async function generateClipArtifacts({
  tenantId,
  cameraId,
  detectionId,
  timestamp,
  clipDurationSeconds,
  preRollMs,
  postRollMs,
  detectionType,
  sourceUrl,
  frames,
  frameRate,
}) {
  const baseDir = path.join(__dirname, '..', '..', 'data', 'clips', tenantId, cameraId || 'unmapped');
  await fs.ensureDir(baseDir);
  const storageKeyPrefix = `local://clips/${tenantId}/${cameraId || 'unmapped'}`;
  const capture = frames && frames.length
    ? await captureFromFrames({
      frames,
      outputDir: baseDir,
      storageKeyPrefix,
      detectionId,
      frameRate: frameRate || Math.max(1, Number(process.env.VISION_INGEST_FPS || 2)),
      stillCount: DEFAULT_STILL_COUNT,
      clipDurationSeconds,
    })
    : await captureClipAndStills({
      sourceUrl,
      outputDir: baseDir,
      storageKeyPrefix,
      detectionId,
      clipDurationSeconds,
      stillCount: DEFAULT_STILL_COUNT,
      stillGapMs: STILL_GAP_MS,
      preRollMs,
      postRollMs,
      detectionType,
      timestamp,
    });
  return capture;
}

async function ingestCameraDetection(params, { repos = null } = {}) {
  const {
    cameraId,
    tenantId: explicitTenantId,
    locationId: explicitLocationId,
    registerId: explicitRegisterId,
    type = 'motion',
    confidenceScore = 0,
    timestamp,
    metadata = {},
    videoClipUrl,
    thumbnailUrl,
    clipDurationSeconds,
    clipPreRollMs,
    clipPostRollMs,
    sourceUrl,
    frames,
    frameRate,
  } = params || {};

  const camera = await resolveCameraRecord(cameraId, repos);
  const tenantId = explicitTenantId || camera?.tenantId || null;
  const locationId = explicitLocationId || camera?.locationId || null;
  const baseRegisterId = explicitRegisterId || camera?.registerId || null;
  if (!tenantId || !locationId) {
    throw new Error('tenantId and locationId are required to ingest camera detections');
  }
  const ts = timestamp || new Date().toISOString();
  const detectionId = uuid();
  const clipSeconds = Math.max(6, Math.min(20, Number(clipDurationSeconds || camera?.clipDurationSeconds || DEFAULT_CLIP_SECONDS)));
  const preRollMs = Number(clipPreRollMs !== undefined ? clipPreRollMs : (camera?.preRollMs || DEFAULT_PRE_ROLL_MS));
  const postRollMs = Number(clipPostRollMs !== undefined ? clipPostRollMs : (camera?.postRollMs || DEFAULT_POST_ROLL_MS));
  const resolvedSource = sourceUrl || camera?.streamUrl || videoClipUrl || metadata?.sourceUrl || metadata?.frameUrl || null;

  const [cameraMappings, registers, posIntegration] = await Promise.all([
    repos?.cameraMappings?.listByTenantId ? repos.cameraMappings.listByTenantId(tenantId) : (db.cameraMappings || []),
    repos?.registers?.listByTenantId ? repos.registers.listByTenantId(tenantId) : (db.registers || []),
    repos?.posIntegrations?.getByTenantId ? repos.posIntegrations.getByTenantId(tenantId) : ((db.posIntegrations || []).find((p) => p.tenantId === tenantId) || null),
  ]);

  const { register: mappedRegister, mappingStatus, mapping } = await getMappedRegister({
    tenantId,
    cameraId: camera?.id || cameraId,
    fallbackRegisterId: baseRegisterId,
    repos,
    cameraMappings,
    registers,
  });
  const resolvedRegisterId = mappedRegister?.id || baseRegisterId || null;

  const posEvents = repos?.posEvents?.listByTenantId
    ? await repos.posEvents.listByTenantId(tenantId, {
      from: new Date(new Date(ts).getTime() - POS_MATCH_WINDOW_MS).toISOString(),
      to: new Date(new Date(ts).getTime() + POS_MATCH_WINDOW_MS).toISOString(),
    })
    : (db.posEvents || []);
  const posMatch = await matchPosEventByTime({
    tenantId,
    registerId: resolvedRegisterId,
    locationId,
    timestamp: ts,
    cameraId: camera?.id || cameraId,
    repos,
    cameraMappings,
    posEvents,
  });
  const posEvent = posMatch.posEvent;
  const posMetadata = posEvent ? {
    posEventId: posEvent.id,
    registerId: posEvent.registerId,
    transactionId: posEvent.metadata?.transactionId || null,
    amount: posEvent.amount || null,
    currency: posEvent.metadata?.currency || null,
    eventType: posEvent.eventType,
    timestamp: posEvent.timestamp,
  } : null;

  const artifacts = await generateClipArtifacts({
    tenantId,
    cameraId: camera?.id || cameraId || 'unmapped',
    detectionId,
    timestamp: ts,
    clipDurationSeconds: clipSeconds,
    preRollMs,
    postRollMs,
    detectionType: type,
    sourceUrl: resolvedSource,
    frames,
    frameRate,
  });

  const event = {
    id: detectionId,
    tenantId,
    locationId,
    registerId: resolvedRegisterId,
    cameraId: camera?.id || cameraId || null,
    cashierId: null,
    posEventId: posEvent?.id || null,
    type,
    confidenceScore,
    videoClipUrl: videoClipUrl || resolvedSource || null,
    thumbnailUrl: thumbnailUrl || null,
    timestamp: ts,
    status: 'new',
    posEventMatchWindowMs: POS_MATCH_WINDOW_MS,
    detectionMetadata: { ...metadata, mappingStatus: mappingStatus || posMatch.mappingStatus },
    posProvider: posIntegration?.provider || null,
    posRegisterId: mappedRegister?.externalRegisterId || null,
    posRegisterLabel: mappedRegister?.externalRegisterLabel || mapping?.registerLabel || posMatch.posEvent?.metadata?.registerLabel || null,
    posTransactionId: posEvent?.id || null,
    posAmount: posEvent?.amount || null,
    posCurrency: posEvent?.metadata?.currency || null,
    posEventTimestamp: posEvent?.timestamp || null,
    mappingStatus: mappingStatus || posMatch.mappingStatus,
    posMetadata,
    ...artifacts,
  };

  let storedEvent = null;
  if (repos?.suspiciousEvents?.create) {
    storedEvent = await repos.suspiciousEvents.create(tenantId, {
      id: event.id,
      tenantId,
      locationId: event.locationId,
      registerId: event.registerId,
      cashierId: event.cashierId,
      posEventId: event.posEventId,
      type: event.type,
      confidenceScore: event.confidenceScore,
      videoClipUrl: event.videoClipUrl,
      thumbnailUrl: event.thumbnailUrl,
      clipStorageKey: event.clipStorageKey,
      thumbnailStorageKey: event.thumbnailStorageKey,
      status: event.status,
      timestamp: event.timestamp,
      processingMs: event.processingMs,
      aiLabels: event.aiLabels,
      aiSummary: event.aiSummary,
      aiDemo: event.aiDemo,
      aiLastUpdatedAt: event.aiLastUpdatedAt,
    });
  } else {
    db.suspiciousEvents.push(event);
    storedEvent = event;
    save();
  }

  try {
    await createAndQueueAnalysis({
      tenantId,
      sourceType: 'CAMERA_DETECTION',
      sourceId: storedEvent.id,
      videoUrl: event.videoClipUrl || event.clipStorageKey || null,
      metadata: {
        cameraId: event.cameraId,
        registerId: event.registerId,
        locationId: event.locationId,
        posEventId: event.posEventId,
        type: event.type,
      },
      repos,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[incidents] failed to queue camera analysis', err?.message || err);
  }

  const detectionRecord = {
    id: detectionId,
    tenantId,
    locationId,
    registerId: resolvedRegisterId,
    cameraId: event.cameraId,
    type,
    confidenceScore,
    posEventId: posEvent?.id || null,
    timestamp: ts,
    clipStorageKey: artifacts.clipStorageKey,
    thumbnailStorageKey: artifacts.thumbnailStorageKey,
  };
  if (repos?.cameraDetections?.create) {
    await repos.cameraDetections.create(detectionRecord);
  } else {
    db.cameraDetections = db.cameraDetections || [];
    db.cameraDetections.push(detectionRecord);
    save();
  }

  if (ts) {
    const processingMs = Date.now() - new Date(ts).getTime();
    event.processingMs = processingMs;
    recordClipProcessing(tenantId, processingMs);
    if (storedEvent && repos?.suspiciousEvents?.update) {
      await repos.suspiciousEvents.update(event.id, { processingMs });
    }
  }

  const responseEvent = { ...event, ...(storedEvent || {}) };
  liveEmitter.emit(`suspicious:${tenantId}`, responseEvent);
  logAudit('camera.detection.ingested', { tenantId, meta: { cameraId: event.cameraId, detectionId, posEventId: posEvent?.id || null } });
  return { event: responseEvent, posEvent, artifacts, camera };
}

async function testCamera({ camera, timeoutMs = 8000 }) {
  if (!camera) {
    return { status: 'failure', message: 'Camera is required' };
  }
  const log = logger.child({ scope: 'camera.test', cameraId: camera.id, tenantId: camera.tenantId || null });
  const streamUrl = camera.streamUrl || camera.rtspUrl;
  if (!streamUrl) {
    return { status: 'failure', message: 'Camera has no streamUrl or rtspUrl configured' };
  }
  const ffmpegBin = getFfmpegBinary();
  const tmpDir = path.join(__dirname, '..', '..', 'data', 'tmp');
  await fs.ensureDir(tmpDir);
  const target = path.join(tmpDir, `${camera.id || 'camera'}-test-${Date.now()}.jpg`);

  return new Promise((resolve) => {
    const args = [
      '-y',
      '-rtsp_transport', 'tcp',
      '-i', streamUrl,
      '-vframes', '1',
      '-q:v', '5',
      target,
    ];
    const proc = execFile(ffmpegBin, args, { timeout: timeoutMs }, async (err) => {
      if (err) {
        log.warn('Camera test failed', { error: err.message });
        resolve({ status: 'failure', message: err.message || 'Stream test failed' });
        return;
      }
      try {
        const buf = await fs.readFile(target);
        const snapshot = `data:image/jpeg;base64,${buf.toString('base64')}`;
        log.info('Camera test succeeded');
        resolve({ status: 'success', details: { snapshot } });
      } catch (readErr) {
        log.info('Camera test succeeded without snapshot');
        resolve({ status: 'success', details: { snapshot: null } });
      }
    });
    proc.on('error', (err) => resolve({ status: 'failure', message: err.message || 'Stream test failed' }));
  });
}

module.exports = {
  ingestCameraDetection,
  matchPosEventByTime,
  recordCameraHeartbeat,
  generateClipArtifacts,
  resolveCamera: resolveCameraRecord,
  testCamera,
  DEFAULT_PRE_ROLL_MS,
  DEFAULT_POST_ROLL_MS,
};
