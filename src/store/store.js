/**
 * Storage interface. Every adapter (artifact database today, a folder or local server in a
 * later desktop app) provides exactly these methods; app code never touches a backend directly.
 *
 *   watchCollection(path, onDocs(docs: {id, data}[], meta: {fromCache}), onError(e)) -> unsubscribe
 *   watchDoc(path, onDoc(data|null, meta), onError(e)) -> unsubscribe
 *   getDoc(path) -> Promise<data|null>
 *   setDoc(path, data) -> Promise<void>            whole-document replace
 *   updateDoc(path, patch) -> Promise<void>        nested objects merge, arrays replace; rejects if missing
 *   deleteDoc(path) -> Promise<void>
 *   newId(collectionPath) -> string                path-safe id
 *   acquireLease(path, holder, ttlMs) -> Promise<boolean>
 *
 * Errors carry `code` (e.g. 'permission_denied', 'unavailable', 'quota_exceeded').
 */
export const STORE_METHODS = ['watchCollection', 'watchDoc', 'getDoc', 'setDoc', 'updateDoc', 'deleteDoc', 'newId', 'acquireLease'];

export function newSafeId() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '');
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Nested objects merge recursively; anything else (arrays included) replaces. */
export function deepMerge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function storeError(code, message) {
  const e = new Error(message || code);
  e.code = code;
  return e;
}
