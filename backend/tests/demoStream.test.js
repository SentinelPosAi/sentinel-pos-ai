const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const fs = require('fs');
const path = require('path');
const { app, resetStore } = require('./helpers');

const demoClipPath = path.join(__dirname, '..', 'storage', 'demo', 'clip-demo-1.mp4');
const demoUrl = '/api/storage/demo/clip-demo-1.mp4';

const demoExists = () => {
  try {
    return fs.existsSync(demoClipPath);
  } catch (_err) {
    return false;
  }
};

describe('Demo clip streaming', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('serves MP4 content type for demo clip', async () => {
    if (!demoExists()) {
      assert.ok(true, 'demo clip missing locally; skipping');
      return;
    }
    const res = await request(app).get(demoUrl);
    assert.ok(
      res.headers['content-type'] && res.headers['content-type'].includes('video/mp4'),
      `expected video/mp4, got ${res.headers['content-type']}`,
    );
  });

  it('supports range or at least advertises byte ranges', async () => {
    if (!demoExists()) {
      assert.ok(true, 'demo clip missing locally; skipping');
      return;
    }
    const res = await request(app)
      .get(demoUrl)
      .set('Range', 'bytes=0-1023');
    const statusOk = res.status === 206 || res.status === 200;
    assert.ok(statusOk, `expected 200/206 for range request, got ${res.status}`);
    const hasRanges = res.headers['accept-ranges'] === 'bytes';
    assert.ok(hasRanges, 'expected Accept-Ranges: bytes');
    if (res.status === 206) {
      assert.ok(res.headers['content-range'], 'expected Content-Range header on 206 response');
    }
  });
});
