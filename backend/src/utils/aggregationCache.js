// Simple TTL-based in-memory cache for lightweight analytics aggregation.
const store = new Map();

function set(key, data, ttlMs = 10000) {
  const expiresAt = Date.now() + ttlMs;
  store.set(key, { data, expiresAt });
}

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.data;
}

function clear(key) {
  if (key) store.delete(key);
  else store.clear();
}

module.exports = {
  set,
  get,
  clear,
};
