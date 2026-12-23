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
  let snapshotMtime = null; // board.json's file time when this PC last read it
  const strays = new Map(); // already-folded change files still on disk (a delete failed): name -> rel
  let dayDirs = [];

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

  /**
   * Read board.json, then every change file not yet folded into it. If another PC compacts while
   * this runs (board.json changes, or a listed change file has gone), start again so this PC never
   * shows a board with changes missing.
   */
  async function load() {
    await fs.ready();
    for (let attempt = 0; ; attempt += 1) {
      const had = new Set(cache.keys()); // a save made on this PC while this reads is not in the list yet: it stays
      const before = await fs.stat(SNAPSHOT);
      const snap = await readSnapshot();
      let raced = false;
      let readOnly = (snap.formatVersion || 1) > FORMAT_VERSION;
      const present = new Set();
      const found = new Map();
      const strayNow = new Map();
      const days = [];
      outer: for (const day of await fs.list('changes')) {
        if (!day.isDir) continue;
        days.push(day.name);
        for (const f of await fs.list(`changes/${day.name}`)) {
          if (f.isDir || !f.name.endsWith('.json')) continue; // .tmp files are half-written saves
          const rel = `changes/${day.name}/${f.name}`;
          present.add(f.name);
          if (snap.folded[f.name]) { strayNow.set(f.name, rel); continue; }
          if (cache.has(f.name)) continue;
          let change;
          try { change = JSON.parse(await fs.readText(rel)); } catch (e) {
            if (e instanceof SyntaxError) continue; // try again next refresh
            if (e.code === 'ENOENT') { raced = true; break outer; } // folded and deleted meanwhile
            throw e;
          }
          const st = await fs.stat(rel);
          if (!st) { raced = true; break outer; }
          found.set(f.name, { ...change, serverAt: st.mtimeMs, file: rel });
        }
      }
      const after = await fs.stat(SNAPSHOT);
      if (!raced && (before ? before.mtimeMs : null) !== (after ? after.mtimeMs : null)) raced = true;
      if (raced && attempt < 4) continue;
      if (raced) throw Object.assign(new Error('The board kept changing while it was read'), { code: 'EBUSY' });
      for (const [name, c] of found) cache.set(name, c);
      for (const name of [...cache.keys()]) if (snap.folded[name] || (had.has(name) && !present.has(name))) cache.delete(name);
      for (const c of cache.values()) if ((c.formatVersion || 1) > FORMAT_VERSION) readOnly = true;
      strays.clear();
      for (const [n, r] of strayNow) strays.set(n, r);
      dayDirs = days;
      snapshot = snap;
      snapshotMtime = after ? after.mtimeMs : null;
      status.readOnly = readOnly;
      if (readOnly) status.error = 'newer-format';
      return;
    }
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
    /**
     * Cooperative lease (one PC at a time does housekeeping). Expiry is judged by the share's own
     * file times — the lock file's time against a fresh file written now — never by PC clocks.
     * A lock file that is empty or unreadable (being created) counts as taken until it is stale.
     */
    async acquireLease(path, holder, ttlMs) {
      const rel = lockPath(path);
      const mine = JSON.stringify({ holder, at: now().toISOString() });
      if (await fs.createExclusive(rel, mine)) return true;
      let cur = null;
      try { cur = JSON.parse(await fs.readText(rel)); } catch { cur = null; }
      if (!(cur && cur.holder === holder)) {
        const st = await fs.stat(rel);
        const clock = `locks/.clock-${pc}.tmp`;
        await fs.writeText(clock, '');
        const nowSt = await fs.stat(clock);
        if (st && nowSt && nowSt.mtimeMs - st.mtimeMs < ttlMs) return false; // still held
      }
      const tmp = `${rel}.${holder}.tmp`;
      await fs.writeText(tmp, mine);
      await fs.rename(tmp, rel);
      try { return JSON.parse(await fs.readText(rel)).holder === holder; } catch { return false; }
    },
    /**
     * Fold change files older than compactMinAgeMs into board.json, then delete them.
     * Safe against another PC compacting at the same moment: board.json is only replaced if it is
     * still the version this PC read, and files are only deleted once board.json is confirmed to be
     * this PC's write. A folded file that couldn't be deleted stays listed as folded (never applied
     * again) and its delete is retried on the next run.
     */
    async compact() {
      if (!canDelete) return { skipped: 'no-delete', folded: 0 };
      if (status.readOnly) return { skipped: 'read-only', folded: 0 };
      if (!(await store.acquireLease('locks/compact', pc, 120000))) return { skipped: 'busy', folded: 0 };
      await refresh();
      if (!status.ok) return { skipped: 'unavailable', folded: 0 };
      for (const [name, rel] of [...strays]) {
        try { await fs.remove(rel); strays.delete(name); } catch { /* try again next run */ }
      }
      const t = now().getTime();
      const old = [...cache.entries()].filter(([, c]) => changeTime(c) <= t - compactMinAgeMs);
      const keepAfter = t - foldedKeepDays * 86400000;
      // Forget a folded name only once its file is gone; while it exists it must stay "already applied".
      const folded = Object.fromEntries(Object.entries(snapshot.folded).filter(([name, at]) => Date.parse(at) > keepAfter || strays.has(name)));
      const pruned = Object.keys(folded).length !== Object.keys(snapshot.folded).length;
      if (old.length || pruned) {
        for (const [name] of old) folded[name] = new Date(t).toISOString();
        const compactionId = newSafeId();
        const next = { formatVersion: FORMAT_VERSION, savedAt: new Date(t).toISOString(), compactionId, docs: applyChanges(snapshot.docs, old.map(([, c]) => c)), folded };
        const tmp = `${SNAPSHOT}.${pc}.tmp`;
        await fs.writeText(tmp, JSON.stringify(next));
        const back = JSON.parse(await fs.readText(tmp));
        if (back.compactionId !== compactionId || Object.keys(back.docs).length !== Object.keys(next.docs).length) throw new Error('Snapshot check failed');
        const cur = await fs.stat(SNAPSHOT);
        if ((cur ? cur.mtimeMs : null) !== snapshotMtime) { await fs.remove(tmp).catch(() => {}); return { skipped: 'raced', folded: 0 }; }
        await fs.rename(tmp, SNAPSHOT);
        const written = JSON.parse(await fs.readText(SNAPSHOT));
        if (written.compactionId !== compactionId) return { skipped: 'raced', folded: 0 }; // another PC's write won: delete nothing
        snapshot = next;
        const st = await fs.stat(SNAPSHOT);
        snapshotMtime = st ? st.mtimeMs : null;
        for (const [name, c] of old) {
          cache.delete(name);
          try { await fs.remove(c.file); } catch { strays.set(name, c.file); }
        }
      }
      // Tidy day folders that are now empty (not today's, which may still receive saves).
      const today = new Date(t).toISOString().slice(0, 10);
      for (const day of dayDirs) {
        if (day >= today || !fs.removeDir) continue;
        const left = (await fs.list(`changes/${day}`).catch(() => [{}])).length;
        if (!left) await fs.removeDir(`changes/${day}`).catch(() => {});
      }
      recompute();
      return { folded: old.length };
    },
  };
  return store;
}
