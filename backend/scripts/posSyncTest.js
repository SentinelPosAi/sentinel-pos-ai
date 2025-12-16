/* Basic smoke checks for POS & Camera Sync in JSON store */
const assert = require('assert');
const { db } = require('../src/data/store');

function testPosIntegration() {
  assert.ok(Array.isArray(db.posIntegrations), 'posIntegrations should exist');
}

function testCameraMappings() {
  assert.ok(Array.isArray(db.cameraMappings), 'cameraMappings should exist');
}

function run() {
  testPosIntegration();
  testCameraMappings();
  console.log('POS & Camera Sync smoke tests passed.');
}

run();
