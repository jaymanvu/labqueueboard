import { deepMerge, newSafeId, storeError } from './store.js';
import { withDescription } from './folder/changes.js';

const fakeChange = (data) => ({ id: newSafeId(), by: (data && data.descriptionBy) || null, at: new Date().toISOString() });

const clone = (v) => (v == null ? v : structuredClone(v));
const parentOf = (path) => path.split('/').slice(0, -1).join('/');

/** In-memory adapter: tests, the e2e fake, and a model of the storage contract. */
export function createMemoryAdapter() {
  const docs = new Map();
  const leases = new Map();
  const colWatchers = new Set();
  const docWatchers = new Set();

  const listCollection = (path) => [...docs.entries()]
    .filter(([p]) => parentOf(p) === path)
    .map(([p, data]) => ({ id: p.split('/').at(-1), data: clone(data) }));

  function notify(path) {
    const col = parentOf(path);
    for (const w of colWatchers) if (w.path === col) w.onDocs(listCollection(col), { fromCache: false });
    for (const w of docWatchers) if (w.path === path) w.onDoc(clone(docs.get(path) ?? null), { fromCache: false });
  }

  return {
    watchCollection(path, onDocs, onError) {
      const w = { path, onDocs, onError };
      colWatchers.add(w);
      onDocs(listCollection(path), { fromCache: false });
      return () => colWatchers.delete(w);
    },
    watchDoc(path, onDoc, onError) {
      const w = { path, onDoc, onError };
      docWatchers.add(w);
      onDoc(clone(docs.get(path) ?? null), { fromCache: false });
      return () => docWatchers.delete(w);
    },
    async getDoc(path) {
      return clone(docs.get(path) ?? null);
    },
    async setDoc(path, data) {
      docs.set(path, withDescription(docs.get(path), clone(data), fakeChange(data)));
      notify(path);
    },
    async updateDoc(path, patch) {
      if (!docs.has(path)) throw storeError('invalid_argument', `No document at ${path}`);
      docs.set(path, deepMerge(docs.get(path), withDescription(docs.get(path), clone(patch), fakeChange(patch))));
      notify(path);
    },
    async deleteDoc(path) {
      if (docs.delete(path)) notify(path);
    },
    newId() {
      return newSafeId();
    },
    async acquireLease(path, holder, ttlMs) {
      const now = Date.now();
      const cur = leases.get(path);
      if (cur && cur.holder !== holder && cur.expires > now) return false;
      leases.set(path, { holder, expires: now + ttlMs });
      return true;
    },
    /** Test helper: end every live subscription with an error. */
    failAll(code) {
      const e = storeError(code);
      for (const w of [...colWatchers, ...docWatchers]) w.onError && w.onError(e);
      colWatchers.clear();
      docWatchers.clear();
    },
  };
}
