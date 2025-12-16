const { describe, it } = require('node:test');
const assert = require('assert');
const { maskKey, classifyFetchError, maskProxyUrl } = require('../src/utils/networkDiagnostics');

describe('networkDiagnostics.maskKey', () => {
  it('masks long keys with prefix/suffix and length', () => {
    const masked = maskKey('abcdefghijklmnop');
    assert.ok(masked.startsWith('abcd...'));
    assert.ok(masked.includes('len=16'));
  });

  it('handles short keys safely', () => {
    const masked = maskKey('abcd');
    assert.ok(masked.includes('len=4'));
  });
});

describe('networkDiagnostics.classifyFetchError', () => {
  it('classifies DNS errors', () => {
    const err = Object.assign(new Error('getaddrinfo ENOTFOUND api.12labs.com'), { code: 'ENOTFOUND' });
    const res = classifyFetchError(err);
    assert.strictEqual(res.kind, 'DNS');
  });

  it('classifies auth failures from status codes', () => {
    const res = classifyFetchError(null, { status: 401 });
    assert.strictEqual(res.kind, 'AUTH_FAILED');
  });

  it('classifies timeout errors', () => {
    const err = Object.assign(new Error('timed out'), { name: 'AbortError', code: 'UND_ERR_CONNECT_TIMEOUT' });
    const res = classifyFetchError(err);
    assert.strictEqual(res.kind, 'TIMEOUT');
  });
});

describe('networkDiagnostics.maskProxyUrl', () => {
  it('masks proxy credentials', () => {
    const masked = maskProxyUrl('http://user:pass@proxy.example.com:8080');
    assert.strictEqual(masked, 'http://proxy.example.com:8080');
  });
});
