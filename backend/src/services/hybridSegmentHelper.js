const fs = require('fs-extra');
const path = require('path');
const { execFile } = require('child_process');
const { behaviorLabelFor } = require('../config/behaviorTypes');
const { logger } = require('../utils/logger');
const { getFfmpegBinary, getFfprobeBinary, checkFfmpegAvailable } = require('../utils/ffmpegResolver');

const MERGE_GAP_SECONDS = 8;
const PRE_ROLL_SECONDS = 2;
const POST_ROLL_SECONDS = 4;

const DEFAULT_DURATIONS = {
  quick: { min: 6, max: 8 },
  drawer: { min: 10, max: 15 },
  afterHours: { min: 12, max: 20 },
};
const baseLog = logger.child({ scope: 'hybrid-segments' });
const logInvestigator = (tag, meta = {}) => {
  baseLog.info(tag, meta);
  // eslint-disable-next-line no-console
  console.log(`[${tag}]`, meta);
};

function pickDurationForBehavior(behaviorKey) {
  const key = String(behaviorKey || '').toUpperCase();
  if (key.includes('DRAWER') || key.includes('REGISTER') || key.includes('UNATTENDED')) {
    return DEFAULT_DURATIONS.drawer;
  }
  if (key.includes('AFTER_HOURS')) {
    return DEFAULT_DURATIONS.afterHours;
  }
  return DEFAULT_DURATIONS.quick;
}

function clamp(value, min, max) {
  if (max !== null && max !== undefined) return Math.max(min, Math.min(value, max));
  return Math.max(min, value);
}

function buildFrameOffsets(startSeconds, endSeconds) {
  const duration = Math.max(0, Number(endSeconds ?? startSeconds) - Number(startSeconds || 0));
  const offsets = [Number(startSeconds || 0)];
  if (duration > 2) offsets.push(Number(startSeconds || 0) + duration / 2);
  return offsets;
}

function buildHybridSegments(segments = [], clipDurationSeconds = null) {
  if (!Array.isArray(segments) || !segments.length) return [];
  const sorted = [...segments].sort((a, b) => (a.startOffsetSeconds || 0) - (b.startOffsetSeconds || 0));
  const merged = [];
  sorted.forEach((seg) => {
    const start = Number(seg.startOffsetSeconds ?? 0);
    const endRaw = seg.endOffsetSeconds ?? null;
    const end = endRaw !== null && endRaw !== undefined ? Number(endRaw) : null;
    if (!Number.isFinite(start)) return;
    const last = merged[merged.length - 1];
    if (
      last
      && last.behaviorKey === seg.behaviorKey
      && (start - last.endOffsetSeconds) <= MERGE_GAP_SECONDS
    ) {
      last.endOffsetSeconds = Math.max(last.endOffsetSeconds, Number.isFinite(end) ? end : last.endOffsetSeconds);
      last.confidence = Math.max(last.confidence || 0, seg.confidence || 0) || null;
      last.label = last.label || seg.label || null;
      last.notes = seg.notes || last.notes || null;
    } else {
      const durCfg = pickDurationForBehavior(seg.behaviorKey);
      const defaultEnd = start + (durCfg.max || 8);
      merged.push({
        ...seg,
        startOffsetSeconds: clamp(start - PRE_ROLL_SECONDS, 0, clipDurationSeconds),
        endOffsetSeconds: clamp(Number.isFinite(end) ? end + POST_ROLL_SECONDS : defaultEnd, 0, clipDurationSeconds),
      });
    }
  });
  return merged;
}

async function extractFramesForWindow(clipUrl, startSeconds, endSeconds, { ffmpegPathUsed = null, offsetsOverride = null } = {}) {
  const ffmpegBin = ffmpegPathUsed || getFfmpegBinary();
  if (!clipUrl) return [];
  const tmpDir = path.join(__dirname, '..', '..', 'data', 'tmp', 'hybrid');
  await fs.ensureDir(tmpDir);
  const offsets = Array.isArray(offsetsOverride) && offsetsOverride.length
    ? offsetsOverride
    : buildFrameOffsets(startSeconds, endSeconds);
  const frames = [];
  let idx = 0;
  for (const off of offsets) {
    const outPath = path.join(tmpDir, `frame-${Date.now()}-${idx}.jpg`);
    const args = ['-ss', off.toFixed(2), '-i', clipUrl, '-frames:v', '1', '-q:v', '4', outPath];
    try {
      await new Promise((resolve, reject) => {
        const proc = execFile(ffmpegBin, args, { timeout: 15000 }, (err) => (err ? reject(err) : resolve()));
        proc.on('error', reject);
      });
      frames.push({ localPath: outPath, offsetSeconds: off });
    } catch (_err) {
      // skip frame extraction failure
    }
    idx += 1;
  }
  return frames;
}

function framesToDataUrls(frames = []) {
  return frames
    .map((f) => {
      try {
        const buf = fs.readFileSync(f.localPath);
        const ext = path.extname(f.localPath).replace('.', '') || 'jpg';
        return `data:image/${ext};base64,${buf.toString('base64')}`;
      } catch (_err) {
        return null;
      }
    })
    .filter(Boolean);
}

function cleanupFrames(frames = []) {
  frames.forEach((f) => {
    if (f?.localPath && f.localPath.includes('data') && fs.existsSync(f.localPath)) {
      fs.unlink(f.localPath, () => {});
    }
  });
}

async function investigateSegment({ clipUrl, segment, behaviorKey, ffmpegPathUsed, offsets }) {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  if (!apiKey || !clipUrl) return null;
  let frames = [];
  try {
    frames = await extractFramesForWindow(clipUrl, segment.startOffsetSeconds, segment.endOffsetSeconds, {
      ffmpegPathUsed,
      offsetsOverride: offsets,
    });
    if (!frames.length) return null;
    const images = framesToDataUrls(frames);
    if (!images.length) return null;
    const label = behaviorLabelFor(behaviorKey) || behaviorKey;
    const prompt = [
      `Behavior: ${label}`,
      `Window: ${segment.startOffsetSeconds?.toFixed?.(2) ?? segment.startOffsetSeconds}s to ${segment.endOffsetSeconds?.toFixed?.(2) ?? segment.endOffsetSeconds}s.`,
      'Provide a JSON object with keys:',
      'summary (2-4 sentences narrative),',
      'cues (array of 1-3 short bullet strings),',
      'refinedStartSeconds (number or null),',
      'refinedEndSeconds (number or null).',
      'Focus on who did what, with cash/drawer/items, and timing cues.',
      'Return ONLY JSON.',
    ].join(' ');
    const body = {
      model: process.env.OPENAI_VISION_MODEL || 'gpt-4o-mini',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ],
      max_tokens: 300,
      temperature: 0,
    };
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) return null;
    const text = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    const cues = Array.isArray(parsed.cues) ? parsed.cues.map((c) => String(c)).filter(Boolean).slice(0, 3) : [];
    const refinedStartSeconds = Number.isFinite(Number(parsed.refinedStartSeconds)) ? Number(parsed.refinedStartSeconds) : null;
    const refinedEndSeconds = Number.isFinite(Number(parsed.refinedEndSeconds)) ? Number(parsed.refinedEndSeconds) : null;
    const summary = parsed.summary || null;
    return {
      summary,
      cues,
      refinedStartSeconds,
      refinedEndSeconds,
    };
  } catch (_err) {
    return null;
  } finally {
    cleanupFrames(frames);
  }
}

async function investigateSegments({ clipUrl, segments = [], eventId = null }) {
  const ffmpegStatus = await checkFfmpegAvailable().catch(() => null);
  const ffmpegPathUsed = ffmpegStatus?.ffmpegPathUsed || getFfmpegBinary();
  const ffprobePathUsed = ffmpegStatus?.ffprobePathUsed || getFfprobeBinary();
  const ffmpegAvailable = Boolean(ffmpegStatus?.ffmpegAvailable);
  const ffprobeAvailable = Boolean(ffmpegStatus?.ffprobeAvailable);
  const openAIEnabled = Boolean(process.env.OPENAI_API_KEY || process.env.AI_API_KEY);
  const results = [];
  for (const seg of segments) {
    const offsets = buildFrameOffsets(seg.startOffsetSeconds, seg.endOffsetSeconds);
    const meta = {
      eventId,
      clipUrl,
      segmentStart: seg.startOffsetSeconds,
      segmentEnd: seg.endOffsetSeconds,
      behaviorKey: seg.behaviorKey,
      ffmpegAvailable,
      ffmpegPathUsed,
      ffprobeAvailable,
      ffprobePathUsed,
      openAIEnabled,
      framesRequested: offsets.length,
    };
    logInvestigator('INVESTIGATOR_ATTEMPT', meta);
    if (!ffmpegAvailable) {
      logInvestigator('INVESTIGATOR_SKIPPED', { ...meta, reason: 'FFMPEG_MISSING' });
      results.push({ ...seg, investigator: null });
      continue;
    }
    if (!openAIEnabled) {
      logInvestigator('INVESTIGATOR_SKIPPED', { ...meta, reason: 'API_KEY_MISSING' });
      results.push({ ...seg, investigator: null });
      continue;
    }
    if (!clipUrl) {
      logInvestigator('INVESTIGATOR_SKIPPED', { ...meta, reason: 'NO_CLIP_URL' });
      results.push({ ...seg, investigator: null });
      continue;
    }
    let inv = null;
    try {
      inv = await investigateSegment({
        clipUrl,
        segment: seg,
        behaviorKey: seg.behaviorKey,
        ffmpegPathUsed,
        offsets,
      });
    } catch (err) {
      logInvestigator('INVESTIGATOR_SKIPPED', { ...meta, reason: 'ERROR', error: err.message });
      inv = null;
    }
    if (!inv) {
      logInvestigator('INVESTIGATOR_SKIPPED', { ...meta, reason: 'NO_RESULT' });
    } else {
      logInvestigator('INVESTIGATOR_RUN', {
        ...meta,
        refinedStart: inv.refinedStartSeconds ?? null,
        refinedEnd: inv.refinedEndSeconds ?? null,
        cuesCount: Array.isArray(inv.cues) ? inv.cues.length : 0,
        summaryLength: inv.summary ? String(inv.summary).length : 0,
        framesRequested: offsets.length,
      });
    }
    results.push({ ...seg, investigator: inv || null });
  }
  return results;
}

module.exports = {
  buildHybridSegments,
  investigateSegments,
};
