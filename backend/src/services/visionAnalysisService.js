const fs = require('fs');
const path = require('path');
const { visionConfig, visionAvailable } = require('../config/visionConfig');

function log(msg, meta = {}) {
  // eslint-disable-next-line no-console
  console.log(`[VISION] ${msg}`, meta);
}

function cleanupFiles(frames) {
  frames.forEach((f) => {
    if (f?.localPath && fs.existsSync(f.localPath) && f.localPath.includes('data')) {
      fs.unlink(f.localPath, () => {});
    }
  });
}

function fileToDataUrl(localPath) {
  try {
    const buf = fs.readFileSync(localPath);
    const ext = path.extname(localPath).replace('.', '') || 'jpg';
    const b64 = buf.toString('base64');
    return `data:image/${ext};base64,${b64}`;
  } catch (err) {
    return null;
  }
}

/**
 * Analyze frames with OpenAI vision-capable model.
 * Returns structured signals or null on skip/failure.
 */
async function analyzeIncidentFramesWithVision(frames, context = {}) {
  if (!visionAvailable()) {
    log('skip_vision', { reason: 'disabled_or_no_key' });
    return null;
  }
  if (!frames || !frames.length) {
    log('skip_vision', { reason: 'no_frames' });
    return null;
  }
  const key = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  const model = visionConfig.model;
  const images = frames.map((f) => fileToDataUrl(f.localPath)).filter(Boolean);
  if (!images.length) {
    log('skip_vision', { reason: 'no_images_encoded' });
    return null;
  }

  const prompt = [
    'You are analyzing surveillance frames around a retail checkout incident.',
    'Return ONLY a compact JSON object with these keys:',
    'customerPresent (true/false/unknown),',
    'cashVisible (true/false/unknown),',
    'drawerOpenVisible (true/false/unknown),',
    'handToDrawerOrTill (true/false/unknown),',
    'handToPocketOrBody (true/false/unknown),',
    'handToCustomer (true/false/unknown),',
    'notes (one short sentence).',
    'Focus on the cashier hands, cash, drawer, and customer presence.',
  ].join(' ');

  const payload = {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          ...images.map((img) => ({ type: 'image_url', image_url: { url: img } })),
        ],
      },
    ],
    max_tokens: 200,
    temperature: 0,
  };

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      log('vision_api_error', { status: res.status, error: data?.error?.message });
      return null;
    }
    const text = data?.choices?.[0]?.message?.content || '';
    let parsed = null;
    try {
      const match = text.match(/\{[\s\S]*\}/);
      parsed = match ? JSON.parse(match[0]) : JSON.parse(text);
    } catch (_err) {
      parsed = null;
    }
    if (!parsed) return null;
    const normalize = (val) => {
      if (val === undefined || val === null) return undefined;
      const v = String(val).toLowerCase();
      if (['true', 'yes'].includes(v)) return true;
      if (['false', 'no'].includes(v)) return false;
      return undefined;
    };
    const signals = {
      customerPresent: normalize(parsed.customerPresent),
      cashVisible: normalize(parsed.cashVisible),
      drawerOpenVisible: normalize(parsed.drawerOpenVisible),
      handToDrawerOrTill: normalize(parsed.handToDrawerOrTill),
      handToPocketOrBody: normalize(parsed.handToPocketOrBody),
      handToCustomer: normalize(parsed.handToCustomer),
      notes: parsed.notes || null,
    };
    log('vision_success', { signals });
    return signals;
  } catch (err) {
    log('vision_call_failed', { error: err.message });
    return null;
  } finally {
    cleanupFiles(frames);
  }
}

module.exports = { analyzeIncidentFramesWithVision };
