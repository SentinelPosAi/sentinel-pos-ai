const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { app, resetStore, loginDemoUser, registerUser } = require('./helpers');

async function getDemoContext() {
  const auth = await loginDemoUser();
  const locationsRes = await request(app)
    .get('/api/locations')
    .set('Authorization', `Bearer ${auth.token}`);
  const locationId = locationsRes.body[0]?.id;
  return { auth, locationId };
}

describe('Cameras', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('creates a camera and lists it', async () => {
    const { auth, locationId } = await getDemoContext();
    assert.ok(locationId, 'locationId should exist');

    const createRes = await request(app)
      .post('/api/cameras')
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ locationId, name: 'Front Cam', streamUrl: 'rtsp://example.com/cam' });
    assert.strictEqual(createRes.statusCode, 201);
    const cameraId = createRes.body.id;
    assert.ok(cameraId);

    const listRes = await request(app)
      .get('/api/cameras')
      .set('Authorization', `Bearer ${auth.token}`);
    const ids = listRes.body.map((c) => c.id);
    assert.ok(ids.includes(cameraId));
  });

  it('rejects invalid camera payload', async () => {
    const { auth } = await getDemoContext();
    const res = await request(app)
      .post('/api/cameras')
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ name: 'Missing location', streamUrl: 'rtsp://x' });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.error, 'VALIDATION_ERROR');
  });

  it('updates a camera', async () => {
    const { auth, locationId } = await getDemoContext();
    const createRes = await request(app)
      .post('/api/cameras')
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ locationId, name: 'Cam A', streamUrl: 'rtsp://example.com/a' });
    const cameraId = createRes.body.id;

    const patchRes = await request(app)
      .patch(`/api/cameras/${cameraId}`)
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ name: 'Cam A Updated' });
    assert.strictEqual(patchRes.statusCode, 200);
    assert.strictEqual(patchRes.body.name || patchRes.body.label, 'Cam A Updated');
  });

  it('enforces tenant scoping', async () => {
    const { auth, locationId } = await getDemoContext();
    const createRes = await request(app)
      .post('/api/cameras')
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ locationId, name: 'Tenant A Cam', streamUrl: 'rtsp://example.com/a' });
    const cameraId = createRes.body.id;

    // create second tenant/user
    const otherAuth = await registerUser(`user${Date.now()}@example.com`);
    const locRes = await request(app)
      .post('/api/locations')
      .set('Authorization', `Bearer ${otherAuth.token}`)
      .send({ name: 'Other Location', timezone: 'UTC', address: '123', planId: null });
    assert.ok(locRes.statusCode === 200 || locRes.statusCode === 201 || locRes.body.id);

    const crossPatch = await request(app)
      .patch(`/api/cameras/${cameraId}`)
      .set('Authorization', `Bearer ${otherAuth.token}`)
      .send({ name: 'Hacked' });
    assert.strictEqual(crossPatch.statusCode, 404);
  });
});
