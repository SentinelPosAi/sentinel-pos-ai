const fs = require('fs');
const { db, dbPath } = require('../src/data/store');
const { analyzeSuspiciousEvent } = require('../src/services/analysisService');
const { getTwelveLabsMaxClipSeconds } = require('../src/config/analysisConfig');

const originalDbContent = fs.readFileSync(dbPath, 'utf8');
const scenarioResults = [];

function findSeedEvent() {
  const events = Array.isArray(db.suspiciousEvents) ? db.suspiciousEvents : [];
  return events.find((evt) => {
    const hasClip = Boolean(evt.clipStorageKey || evt.videoClipUrl);
    const hasDuration = Number.isFinite(Number(evt.clipDurationSeconds));
    const isTest = typeof evt.id === 'string' && evt.id.startsWith('test-');
    return hasClip && hasDuration && !isTest;
  });
}

function cloneEvent(base, overrides = {}) {
  const clone = JSON.parse(JSON.stringify(base));
  const merged = { ...clone, ...overrides };
  return merged;
}

function addTempEvent(event) {
  db.suspiciousEvents = db.suspiciousEvents || [];
  db.suspiciousEvents.push(event);
}

function removeTempEvent(eventId) {
  if (!Array.isArray(db.suspiciousEvents)) return;
  db.suspiciousEvents = db.suspiciousEvents.filter((evt) => evt.id !== eventId);
}

function captureConsoleLogs(asyncCallback) {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => {
    const formatted = args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ');
    logs.push(formatted);
    originalLog.apply(console, args);
  };
  return asyncCallback()
    .then(() => logs)
    .finally(() => {
      console.log = originalLog;
    });
}

async function runScenario(name, fn) {
  try {
    await fn();
    scenarioResults.push({ name, success: true });
  } catch (err) {
    scenarioResults.push({ name, success: false, message: err.message || 'Unknown error' });
  }
}

function printSummary() {
  console.log('\n=== Analyze Funnel Smoke Tests ===');
  const padLength = 48;
  scenarioResults.forEach((result) => {
    const status = result.success ? 'PASS' : 'FAIL';
    console.log(`${result.name.padEnd(padLength)} ${status}`);
    if (!result.success && result.message) {
      console.log(`  → ${result.message}`);
    }
  });
  const passed = scenarioResults.filter((res) => res.success).length;
  const total = scenarioResults.length;
  console.log(`\nOverall: ${passed}/${total} scenarios passed.`);
  if (passed !== total) {
    process.exitCode = 1;
  }
}

async function scenarioHappyPath() {
  const event = findSeedEvent();
  if (!event) throw new Error('No demo suspicious event with clip data found');
  await analyzeSuspiciousEvent(event.id, { tenantId: event.tenantId, forceReanalyze: true });
}

async function scenarioCaptureOnDemand() {
  const base = findSeedEvent();
  if (!base) throw new Error('No demo suspicious event to clone for capture-on-demand');
  const testId = 'test-capture-on-demand';
  removeTempEvent(testId);
  const testEvent = cloneEvent(base, {
    id: testId,
    clipStorageKey: null,
    clipDurationSeconds: null,
    videoClipUrl: null,
    thumbnailStorageKey: null,
    stillFrameStorageKeys: [],
    status: 'new',
  });
  addTempEvent(testEvent);
  try {
    await analyzeSuspiciousEvent(testId, { tenantId: testEvent.tenantId, forceReanalyze: true });
    const updated = db.suspiciousEvents.find((evt) => evt.id === testId);
    if (!updated || !updated.clipStorageKey) throw new Error('Clip capture did not populate clipStorageKey');
    const duration = Number(updated.clipDurationSeconds);
    if (!Number.isFinite(duration) || duration < 3 || duration > 30) {
      throw new Error('Captured clip duration is out of bounds');
    }
  } finally {
    removeTempEvent(testId);
  }
}

async function scenarioUncapturable() {
  const base = findSeedEvent();
  if (!base) throw new Error('No demo suspicious event to clone for uncapturable scenario');
  const testId = 'test-uncapturable-no-clip';
  removeTempEvent(testId);
  const testEvent = cloneEvent(base, {
    id: testId,
    cameraId: 'non-existent-camera-123',
    clipStorageKey: null,
    clipDurationSeconds: null,
    videoClipUrl: null,
    thumbnailStorageKey: null,
    stillFrameStorageKeys: [],
    status: 'new',
  });
  addTempEvent(testEvent);
  try {
    try {
      await analyzeSuspiciousEvent(testId, { tenantId: testEvent.tenantId, forceReanalyze: true });
      throw new Error('Expected analyze to fail with 400 when no clip is available');
    } catch (err) {
      if (err && err.status === 400) {
        return;
      }
      throw err;
    }
  } finally {
    removeTempEvent(testId);
  }
}

async function scenarioMissingClipDuration() {
  const base = findSeedEvent();
  if (!base) throw new Error('No demo suspicious event to clone for missing clip duration');
  const testId = 'test-missing-clip-duration';
  removeTempEvent(testId);
  const testEvent = cloneEvent(base, {
    id: testId,
    clipDurationSeconds: null,
    status: 'new',
  });
  addTempEvent(testEvent);
  try {
    const logs = await captureConsoleLogs(async () => {
      await analyzeSuspiciousEvent(testId, { tenantId: testEvent.tenantId, forceReanalyze: true });
    });
    const skipped = logs.some((log) => log.includes('[12LABS_SKIPPED]') && log.includes('missing clipDurationSeconds'));
    if (!skipped) throw new Error('Did not see [12LABS_SKIPPED] due to missing clipDurationSeconds');
  } finally {
    removeTempEvent(testId);
  }
}

async function scenarioOverCapClipDuration() {
  const base = findSeedEvent();
  if (!base) throw new Error('No demo suspicious event to clone for over-cap clip duration');
  const testId = 'test-over-cap-clip-duration';
  removeTempEvent(testId);
  const globalCap = getTwelveLabsMaxClipSeconds();
  const testEvent = cloneEvent(base, {
    id: testId,
    clipDurationSeconds: globalCap + 100,
    status: 'new',
  });
  addTempEvent(testEvent);
  try {
    const logs = await captureConsoleLogs(async () => {
      await analyzeSuspiciousEvent(testId, { tenantId: testEvent.tenantId, forceReanalyze: true });
    });
    const skipped = logs.some((log) => log.includes('[12LABS_SKIPPED]') && log.includes('clip too long'));
    if (!skipped) throw new Error('Did not see [12LABS_SKIPPED] due to clip being too long');
  } finally {
    removeTempEvent(testId);
  }
}

async function runAllScenarios() {
  await runScenario('A – Happy path demo event', scenarioHappyPath);
  await runScenario('B1 – Capture on demand', scenarioCaptureOnDemand);
  await runScenario('B2 – Uncapturable event (400)', scenarioUncapturable);
  await runScenario('C1 – Missing clipDuration skips 12Labs', scenarioMissingClipDuration);
  await runScenario('C2 – Over-cap clipDuration skips 12Labs', scenarioOverCapClipDuration);
}

(async () => {
  try {
    await runAllScenarios();
    printSummary();
  } catch (err) {
    console.error('Smoke tests failed unexpectedly:', err);
    process.exitCode = 1;
  } finally {
    try {
      fs.writeFileSync(dbPath, originalDbContent, 'utf8');
    } catch (writeErr) {
      console.error('Failed to restore db.json to its original state:', writeErr);
    }
  }
})();
