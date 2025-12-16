const { describe, it } = require('node:test');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const request = require('supertest');
const { app } = require('../src/app');

const demoPath = path.join(__dirname, '..', 'storage', 'demo', 'clip-demo-1.mp4');

const skipIfMissing = () => {
  try {
    return !fs.existsSync(demoPath);
  } catch (_err) {
    return true;
  }
};

describe('Demo storage static serving', () => {
  it('serves demo mp4 bytes', async () => {
    if (skipIfMissing()) {
      assert.ok(true, 'demo clip missing locally; skipping');
      return;
    }
    const res = await request(app).get('/api/storage/demo/clip-demo-1.mp4');
    assert.ok([200, 206].includes(res.status), `expected 200/206, got ${res.status}`);
    assert.ok(res.headers['content-type'], 'content-type missing');
  });

  it('supports range requests or advertises byte ranges', async () => {
    if (skipIfMissing()) {
      assert.ok(true, 'demo clip missing locally; skipping');
      return;
    }
    const res = await request(app).get('/api/storage/demo/clip-demo-1.mp4').set('Range', 'bytes=0-1023');
    assert.ok([200, 206].includes(res.status), `expected 200/206, got ${res.status}`);
    assert.strictEqual(res.headers['accept-ranges'], 'bytes');
    if (res.status === 206) {
      assert.ok(res.headers['content-range'], 'expected content-range on 206');
    }
  });
});
