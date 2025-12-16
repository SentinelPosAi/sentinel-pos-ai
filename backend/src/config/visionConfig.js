const visionConfig = {
  enabled: (process.env.VISION_ANALYSIS_ENABLED || 'false').toLowerCase() === 'true',
  model: process.env.VISION_MODEL_NAME || process.env.OPENAI_MODEL || 'gpt-4o-mini',
  maxFramesPerItem: parseInt(process.env.VISION_MAX_FRAMES_PER_ITEM || '2', 10),
  frameWindowSeconds: parseInt(process.env.VISION_FRAME_WINDOW_SECONDS || '3', 10),
};

function visionAvailable() {
  const key = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  return Boolean(key) && visionConfig.enabled;
}

module.exports = { visionConfig, visionAvailable };
