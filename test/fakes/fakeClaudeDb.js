import { storeError } from '../../src/store/store.js';

/**
 * Object shaped like the platform `db` (doc / collection / onSnapshot / get / set / update /
 * delete / acquire), backed by the memory adapter. Used by unit tests and the e2e fake.
 * deny(op: 'read'|'write'|'watch', path) -> error code | null simulates access-rule refusals.
 */
export function fakeClaudeDb(mem, { deny = () => null } = {}) {
  const check = (op, path) => {
    const code = deny(op, path);
    if (code) throw storeError(code, `${op} refused at ${path}`);
  };
  const snapMeta = { fromCache: false, hasPendingWrites: false };
  const docSnap = (path, data) => ({
    id: path.split('/').at(-1), ref: { path }, exists: data != null, data: () => data ?? undefined, metadata: snapMeta,
  });
  const doc = (path) => ({
    id: path.split('/').at(-1),
    path,
    async get() { check('read', path); return docSnap(path, await mem.getDoc(path)); },
    async set(data) { check('write', path); return mem.setDoc(path, data); },
    async update(data) { check('write', path); return mem.updateDoc(path, data); },
    async delete() { check('write', path); return mem.deleteDoc(path); },
    async acquire({ holder, ttlMs = 30000 }) { check('write', path); return { acquired: await mem.acquireLease(path, holder, ttlMs) }; },
    onSnapshot(next, error) {
      try { check('watch', path); } catch (e) { error && error(e); return () => {}; }
      return mem.watchDoc(path, (data) => next(docSnap(path, data)), error);
    },
    collection: (sub) => collection(`${path}/${sub}`),
  });
  const collection = (path) => ({
    path,
    doc: (id) => doc(`${path}/${id ?? Math.random().toString(36).slice(2)}`),
    onSnapshot(next, error) {
      try { check('watch', path); } catch (e) { error && error(e); return () => {}; }
      return mem.watchCollection(path, (docs) => {
        const snaps = docs.map((d) => docSnap(`${path}/${d.id}`, d.data));
        next({ docs: snaps, size: snaps.length, empty: snaps.length === 0, docChanges: () => [], metadata: snapMeta });
      }, error);
    },
  });
  return { doc, collection, fail: (code) => mem.failAll(code), _mem: mem };
}
