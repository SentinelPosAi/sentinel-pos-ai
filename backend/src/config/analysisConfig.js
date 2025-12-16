const ANALYZE_MODE = (process.env.ANALYZE_MODE || 'FULL').toUpperCase();
const TWELVELABS_MAX_BEHAVIOR_QUERIES_PER_ANALYZE = Number(process.env.TWELVELABS_MAX_BEHAVIOR_QUERIES_PER_ANALYZE || '30');
const TWELVELABS_MAX_ANALYZE_RUNS_PER_TENANT_PER_DAY = Number(process.env.TWELVELABS_MAX_ANALYZE_RUNS_PER_TENANT_PER_DAY || '100');
const TWELVELABS_TEST_MODE_MAX_BEHAVIORS = Number(process.env.TWELVELABS_TEST_MODE_MAX_BEHAVIORS || '5');
const TWELVELABS_TEST_MODE_MAX_CLIP_SECONDS = Number(process.env.TWELVELABS_TEST_MODE_MAX_CLIP_SECONDS || '60');
const TWELVELABS_MAX_CLIP_SECONDS = Number(process.env.TWELVELABS_MAX_CLIP_SECONDS || '120');

function getAnalyzeMode() {
  if (ANALYZE_MODE === 'OFF') return 'OFF';
  if (ANALYZE_MODE === 'TEST') return 'TEST';
  return 'FULL';
}

function getTwelveLabsMaxBehaviorQueriesPerAnalyze() {
  return Number.isFinite(TWELVELABS_MAX_BEHAVIOR_QUERIES_PER_ANALYZE) ? TWELVELABS_MAX_BEHAVIOR_QUERIES_PER_ANALYZE : 30;
}

function getTwelveLabsMaxAnalyzeRunsPerTenantPerDay() {
  return Number.isFinite(TWELVELABS_MAX_ANALYZE_RUNS_PER_TENANT_PER_DAY) ? TWELVELABS_MAX_ANALYZE_RUNS_PER_TENANT_PER_DAY : 100;
}

function getTwelveLabsTestModeMaxBehaviors() {
  return Number.isFinite(TWELVELABS_TEST_MODE_MAX_BEHAVIORS) ? TWELVELABS_TEST_MODE_MAX_BEHAVIORS : 5;
}

function getTwelveLabsTestModeMaxClipSeconds() {
  return Number.isFinite(TWELVELABS_TEST_MODE_MAX_CLIP_SECONDS) ? TWELVELABS_TEST_MODE_MAX_CLIP_SECONDS : 60;
}

function getTwelveLabsMaxClipSeconds() {
  return Number.isFinite(TWELVELABS_MAX_CLIP_SECONDS) ? TWELVELABS_MAX_CLIP_SECONDS : 120;
}

module.exports = {
  getAnalyzeMode,
  getTwelveLabsMaxBehaviorQueriesPerAnalyze,
  getTwelveLabsMaxAnalyzeRunsPerTenantPerDay,
  getTwelveLabsTestModeMaxBehaviors,
  getTwelveLabsTestModeMaxClipSeconds,
  getTwelveLabsMaxClipSeconds,
};
