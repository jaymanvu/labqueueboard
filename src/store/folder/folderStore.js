// Storage adapter over a shared data folder (see docs/superpowers/specs/2026-12-07-desktop-app-design.md §5–6).
//   board.json                 snapshot: {formatVersion, savedAt, docs: {path: data}, folded: {fileName: foldedAt}}
//   changes/YYYY-MM-DD/*.json  one file per save, written as .tmp then renamed
//   locks/*.json               leases (holder, expires)
import { newSafeId, storeError } from '../store.js';
import { FORMAT_VERSION, applyChanges, changeDir, changeFileName, changeTime } from './changes.js';

const clone = (v) => (v == null ? v : structuredClone(v));
const parentOf = (p) => p.split('/').slice(0, -1).join('/');
const SNAPSHOT = 'board.json';
const emptySnapshot = () => ({ formatVersion: FORMAT_VERSION, savedAt: null, docs: {}, folded: {} });

export function createFolderStore({
  fs, pc, by = () => null, now = () => new Date(), pollMs = 3000,
  setTimer = setTimeout, clearTimer = clearTimeout, canDelete = true,
  compactMinAgeMs = 3600000, foldedKeepDays = 14, onStatus = () => {},
}) {
  let snapshot = emptySnapshot();
  const cache = new Map(); // file name -> change (with serverAt, file)
  let docs = {};
  const status = { ok: false, readOnly: false, lastOk: null, error: null };
  const watchers = new Set();
  let timer = null;
  let stopped = false;
  let refreshing = null;
  let seq = 0;

  const report = () => onStatus({ ...status });
  const valueFor = (w) => (w.kind === 'doc'
    ? clone(docs[w.path] ?? null)
    : Object.keys(docs).filter((p) => parentOf(p) === w.path).sort().map((p) => ({ id: p.split('/').at(-1), data: clone(docs[p]) })));
  function notify() {
    for (const w of watchers) {
      const v = valueFor(w);
      const key = JSON.stringify(v);
      if (key === w.last) continue;
      w.last = key;
      if (w.kind === 'doc') w.cb(v, { fromCache: false }); else w.cb(v, { fromCache: false });
    }
  }
  const recompute = () => { docs = applyChanges(snapshot.docs, [...cache.values()]); notify(); };

  async function readSnapshot() {
    let text;
    try { text = await fs.readText(SNAPSHOT); } catch (e) {
      if (e.code === 'ENOENT') return emptySnapshot();
      throw e;
    }
    const s = JSON.parse(text);
    return { ...emptySnapshot(), ...s, docs: s.docs || {}, folded: s.folded || {} };
  }

  async function load() {
    await fs.ready();
    const snap = await readSnapshot();
    let readOnly = (snap.formatVersion || 1) > FORMAT_VERSION;
    const present = new Set();
    for (const day of await fs.list('changes')) {
      if (!day.isDir) continue;
      for (const f of await fs.list(`changes/${day.name}`)) {
        if (f.isDir || !f.name.endsWith('.json')) continue; // .tmp files are half-written saves
        present.add(f.name);
        if (snap.folded[f.name] || cache.has(f.name)) continue;
        const rel = `changes/${day.name}/${f.name}`;
        let change;
        try { change = JSON.parse(await fs.readText(rel)); } catch (e) {
          if (e instanceof SyntaxError) continue; // try again next refresh
          throw e;
        }
        const st = await fs.stat(rel);
        cache.set(f.name, { ...change, serverAt: st ? st.mtimeMs : null, file: rel });
      }
    }
    for (const name of [...cache.keys()]) if (snap.folded[name] || !present.has(name)) cache.delete(name);
    for (const c of cache.values()) if ((c.formatVersion || 1) > FORMAT_VERSION) readOnly = true;
    snapshot = snap;
    status.readOnly = readOnly;
    if (readOnly) status.error = 'newer-format';
  }

  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        await load();
        status.ok = true;
        status.lastOk = now();
        if (!status.readOnly) status.error = null;
        recompute();
      } catch (e) {
        status.ok = false;
        status.error = (e && (e.code || e.message)) || 'unavailable';
        for (const w of watchers) w.onError && w.onError(storeError('folder-unavailable', status.error), { recoverable: true });
      } finally {
        refreshing = null;
        report();
      }
    })();
    return refreshing;
  }

  function schedule() {
    if (stopped || !pollMs) return;
    timer = setTimer(async () => { await refresh(); schedule(); }, pollMs);
  }

  async function write(ops) {
    if (status.readOnly) throw storeError('read-only', 'This board was updated by a newer version of the app — update this PC.');
    if (!status.ok) throw storeError('folder-unavailable', "The data folder can't be reached, so this wasn't saved.");
    seq += 1;
    const change = { formatVersion: FORMAT_VERSION, id: newSafeId(), at: now().toISOString(), pc, seq, by: by(), ops };
    const name = changeFileName(change);
    const rel = `${changeDir(change)}/${name}`;
    try {
      await fs.writeText(`${rel}.tmp`, JSON.stringify(change));
      await fs.rename(`${rel}.tmp`, rel);
      const st = await fs.stat(rel);
      cache.set(name, { ...change, serverAt: st ? st.mtimeMs : null, file: rel });
    } catch (e) {
      status.ok = false;
      status.error = (e && (e.code || e.message)) || 'unavailable';
      report();
      throw storeError('folder-unavailable', "The data folder can't be reached, so this wasn't saved.");
    }
    recompute();
  }

  const lockPath = (p) => `locks/${p.replace(/\//g, '_')}.json`;

  const store = {
    get status() { return { ...status }; },
    async start() { await refresh(); schedule(); },
    stop() { stopped = true; if (timer) clearTimer(timer); },
    refresh,
    watchCollection(path, cb, onError) {
      const w = { kind: 'col', path, cb, onError, last: null };
      watchers.add(w);
      w.last = JSON.stringify(valueFor(w));
      cb(valueFor(w), { fromCache: !status.ok });
      return () => watchers.delete(w);
    },
    watchDoc(path, cb, onError) {
      const w = { kind: 'doc', path, cb, onError, last: null };
      watchers.add(w);
      w.last = JSON.stringify(valueFor(w));
      cb(valueFor(w), { fromCache: !status.ok });
      return () => watchers.delete(w);
    },
    async getDoc(path) { return clone(docs[path] ?? null); },
    async setDoc(path, data) { await write([{ op: 'set', path, data }]); },
    async updateDoc(path, patch) {
      if (!(path in docs)) throw storeError('invalid_argument', `No document at ${path}`);
      await write([{ op: 'update', path, data: patch }]);
    },
    async deleteDoc(path) { if (path in docs) await write([{ op: 'delete', path }]); },
    newId() { return newSafeId(); },
    async acquireLease(path, holder, ttlMs) {
      const rel = lockPath(path);
      const t = now().getTime();
      const mine = JSON.stringify({ holder, expires: t + ttlMs });
      if (await fs.createExclusive(rel, mine)) return true;
      let cur = null;
      try { cur = JSON.parse(await fs.readText(rel)); } catch { cur = null; }
      if (cur && cur.holder !== holder && cur.expires > t) return false;
      await fs.writeText(`${rel}.${holder}.tmp`, mine);
      await fs.rename(`${rel}.${holder}.tmp`, rel);
      try { return JSON.parse(await fs.readText(rel)).holder === holder; } catch { return false; }
    },
    /** Fold change files older than compactMinAgeMs into board.json, then delete them. */
    async compact() {
      if (!canDelete) return { skipped: 'no-delete', folded: 0 };
      if (status.readOnly) return { skipped: 'read-only', folded: 0 };
      if (!(await store.acquireLease('locks/compact', pc, 120000))) return { skipped: 'busy', folded: 0 };
      await refresh();
      if (!status.ok) return { skipped: 'unavailable', folded: 0 };
      const t = now().getTime();
      const old = [...cache.entries()].filter(([, c]) => changeTime(c) <= t - compactMinAgeMs);
      if (!old.length) return { folded: 0 };
      const keepAfter = t - foldedKeepDays * 86400000;
      const folded = Object.fromEntries(Object.entries(snapshot.folded).filter(([, at]) => Date.parse(at) > keepAfter));
      for (const [name] of old) folded[name] = new Date(t).toISOString();
      const next = { formatVersion: FORMAT_VERSION, savedAt: new Date(t).toISOString(), docs: applyChanges(snapshot.docs, old.map(([, c]) => c)), folded };
      const text = JSON.stringify(next);
      await fs.writeText(`${SNAPSHOT}.tmp`, text);
      const back = JSON.parse(await fs.readText(`${SNAPSHOT}.tmp`));
      if (Object.keys(back.docs).length !== Object.keys(next.docs).length) throw new Error('Snapshot check failed');
      await fs.rename(`${SNAPSHOT}.tmp`, SNAPSHOT);
      snapshot = next;
      for (const [name, c] of old) {
        cache.delete(name);
        try { await fs.remove(c.file); } catch { /* folded already; a later run can't double-apply it */ }
      }
      recompute();
      return { folded: old.length };
    },
  };
  return store;
}
