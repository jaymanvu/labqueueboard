import { newSafeId } from './store.js';

const meta = (snap) => ({ fromCache: Boolean(snap.metadata && snap.metadata.fromCache) });

/** Adapter over the claude.ai artifact database (`await claude.use("db")`). */
export function createArtifactDbAdapter(db) {
  return {
    watchCollection(path, onDocs, onError) {
      return db.collection(path).onSnapshot(
        (snap) => onDocs(snap.docs.map((d) => ({ id: d.id, data: d.data() })), meta(snap)),
        (e) => onError && onError(e),
      );
    },
    watchDoc(path, onDoc, onError) {
      return db.doc(path).onSnapshot(
        (snap) => onDoc(snap.exists ? snap.data() : null, meta(snap)),
        (e) => onError && onError(e),
      );
    },
    async getDoc(path) {
      const snap = await db.doc(path).get();
      return snap.exists ? snap.data() : null;
    },
    setDoc: (path, data) => db.doc(path).set(data),
    updateDoc: (path, patch) => db.doc(path).update(patch),
    deleteDoc: (path) => db.doc(path).delete(),
    newId: () => newSafeId(),
    async acquireLease(path, holder, ttlMs) {
      const r = await db.doc(path).acquire({ holder, ttlMs });
      return Boolean(r && r.acquired);
    },
  };
}
