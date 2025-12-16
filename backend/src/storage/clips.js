const provider = process.env.CLIP_STORAGE_PROVIDER || process.env.STORAGE_DRIVER || 'local';
const S3_BUCKET = process.env.S3_BUCKET;
const S3_REGION = process.env.S3_REGION;

function normalizeDropboxUrl(u) {
  if (!u) return u;
  const s = String(u);
  if (!s.includes('dropbox.com')) return u;
  const base = s.split('?')[0];
  return base
    .replace('www.dropbox.com', 'dl.dropboxusercontent.com')
    .replace('dropbox.com', 'dl.dropboxusercontent.com');
}

async function getSignedUrlFromProvider(key, opts = {}) {
  if (!key) return null;
  if (opts?.clipId && String(opts.clipId).startsWith('clip-demo-')) {
    return `/api/storage/demo/${opts.clipId}.mp4`;
  }

  // Normalize Dropbox links for HTML5 video playback
  key = normalizeDropboxUrl(key);

  if (provider === 's3' && key.startsWith('s3://')) {
    const clean = key.replace('s3://', '');
    const [bucketAndKey, ...rest] = clean.split('?');
    const finalKey = bucketAndKey.split('/').slice(1).join('/');
    const bucket = bucketAndKey.split('/')[0] || S3_BUCKET;
    if (!bucket || !finalKey) return key;
    return `https://${bucket}.s3.${S3_REGION || 'us-east-1'}.amazonaws.com/${finalKey}`;
  }
  return key;
}

function toLocalProxyUrl(key, eventId) {
  if (!key || !String(key).startsWith('local://')) return key;
  const encoded = encodeURIComponent(key);
  const suffix = eventId ? `&eventId=${encodeURIComponent(eventId)}` : '';
  return `/api/storage/local?key=${encoded}${suffix}`;
}

async function getSignedClipUrl(source) {
  if (!source) return null;
  if (!provider) return source;
  return getSignedUrlFromProvider(source);
}

async function getSignedThumbnailUrl(source) {
  if (!source) return null;
  if (!provider) return source;
  return getSignedUrlFromProvider(source);
}

async function getSignedStills(sources = []) {
  if (!Array.isArray(sources) || !sources.length) return [];
  const urls = await Promise.all(sources.map((src) => getSignedThumbnailUrl(src)));
  return urls.filter(Boolean);
}

async function getClipUrlsForEvent(event = {}) {
  if (event.id && String(event.id).startsWith('clip-demo-')) {
    const videoUrl = `/api/storage/demo/${event.id}.mp4`;
    const thumbSource = event.thumbnailStorageKey || event.thumbnailUrl || null;
    const rawStills = event.stillFrameStorageKeys || event.stillFrameUrls || [];
    const thumbUrl = thumbSource || null;
    const stillFrameUrls = (rawStills || []).map((u) => u);
    return {
      videoUrl,
      thumbnailUrl: thumbUrl,
      stillFrameUrls,
      demoOnly: true,
    };
  }
  // Prefer storage keys if present, fall back to legacy URLs.
  const clipSource = event.clipStorageKey || event.videoClipUrl || null;
  const thumbSource = event.thumbnailStorageKey || event.thumbnailUrl || null;
  const demoOnly = !provider;
  const videoUrl = toLocalProxyUrl(await getSignedClipUrl(clipSource, { clipId: event.id }), event.id);
  const thumbnailUrl = toLocalProxyUrl(await getSignedThumbnailUrl(thumbSource), event.id);
  const rawStills = event.stillFrameStorageKeys || event.stillFrameUrls || [];
  const stillSigned = await getSignedStills(rawStills);
  const stillFrameUrls = stillSigned.map((u) => toLocalProxyUrl(u, event.id));
  return { videoUrl, thumbnailUrl, stillFrameUrls, demoOnly };
}

module.exports = {
  getClipUrlsForEvent,
  getSignedClipUrl,
  getSignedThumbnailUrl,
  getSignedStills,
  toLocalProxyUrl,
};
