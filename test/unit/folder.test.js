// Shared-folder storage: change files + daily snapshot, tested on real temp folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodeFs } from '../../src/node/nodeFs.js';
import { createFolderStore } from '../../src/store/folder/folderStore.js';
import { applyChanges, FORMAT_VERSION } from '../../src/store/folder/changes.js';
import { probeFolder } from '../../src/store/folder/probe.js';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'lqb-'));
const clockAt = (iso) => { let t = Date.parse(iso); const f = () => new Date(t); f.advance = (ms) => { t += ms; }; return f; };
async function pc(root, name, now = clockAt('2026-12-08T09:00:00Z')) {
  const store = createFolderStore({ fs: createNodeFs(root), pc: name, by: () => `person-${name}`, now, pollMs: 0 });
  await store.start();
  return store;
}

test('nodeFs refuses paths outside the data folder', async () => {
  const fs = createNodeFs(tmp());
  await assert.rejects(() => fs.readText('../outside.txt'), /outside/);
  await assert.rejects(() => fs.writeText('a/../../x', 'no'), /outside/);
});

test('nodeFs createExclusive succeeds once', async () => {
  const fs = createNodeFs(tmp());
  assert.equal(await fs.createExclusive('locks/a.json', '1'), true);
  assert.equal(await fs.createExclusive('locks/a.json', '2'), false);
  assert.equal(await fs.readText('locks/a.json'), '1');
});

test('a save on one PC appears on another after a refresh', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  const b = await pc(root, 'B');
  await a.setDoc('tasks/t1', { title: 'Calibrate', status: 'waiting' });
  assert.equal(await b.getDoc('tasks/t1'), null);
  await b.refresh();
  assert.deepEqual(await b.getDoc('tasks/t1'), { title: 'Calibrate', status: 'waiting' });
});

test('different fields edited on two PCs at once both survive', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  await a.setDoc('tasks/t1', { status: 'waiting', urgent: false });
  const b = await pc(root, 'B');
  await Promise.all([a.updateDoc('tasks/t1', { status: 'in_progress' }), b.updateDoc('tasks/t1', { urgent: true })]);
  await a.refresh(); await b.refresh();
  for (const s of [a, b]) assert.deepEqual(await s.getDoc('tasks/t1'), { status: 'in_progress', urgent: true });
});

test('same field: the later save wins on every PC, whatever order files arrive', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/t1', { status: 'waiting' });
  const b = await pc(root, 'B', now);
  now.advance(1000); await b.updateDoc('tasks/t1', { status: 'paused' });
  now.advance(1000); await a.updateDoc('tasks/t1', { status: 'done' });
  await a.refresh(); await b.refresh();
  const c = await pc(root, 'C', now);
  for (const s of [a, b, c]) assert.equal((await s.getDoc('tasks/t1')).status, 'done');
});

test('ordering follows the share\'s file times, so a PC with a wrong clock cannot win unfairly', async () => {
  const root = tmp();
  const a = await pc(root, 'A', clockAt('2026-12-08T09:00:00Z'));
  await a.setDoc('tasks/t1', { status: 'waiting' });
  const slow = await pc(root, 'SLOW', clockAt('2026-12-08T09:30:00Z')); // clock 30 min fast
  await slow.updateDoc('tasks/t1', { status: 'paused' });
  await new Promise((r) => setTimeout(r, 30));
  await a.updateDoc('tasks/t1', { status: 'done' }); // written later on the share
  const c = await pc(root, 'C');
  assert.equal((await c.getDoc('tasks/t1')).status, 'done');
});

test('a half-written temp file left by a crash is ignored', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  await a.setDoc('tasks/t1', { n: 1 });
  const day = readdirSync(path.join(root, 'changes'))[0];
  writeFileSync(path.join(root, 'changes', day, 'zzz_crash.json.tmp'), '{"formatVersion":1,"ops":[{"op":"se');
  const b = await pc(root, 'B');
  assert.deepEqual(await b.getDoc('tasks/t1'), { n: 1 });
  assert.equal(b.status.ok, true);
});

test('an unreachable folder is reported, saves are refused, and it recovers', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  await a.setDoc('tasks/t1', { n: 1 });
  const moved = `${root}-gone`;
  const { renameSync } = await import('node:fs');
  renameSync(root, moved);
  await a.refresh();
  assert.equal(a.status.ok, false);
  await assert.rejects(() => a.setDoc('tasks/t2', { n: 2 }), (e) => e.code === 'folder-unavailable');
  renameSync(moved, root);
  await a.refresh();
  assert.equal(a.status.ok, true);
  assert.deepEqual(await a.getDoc('tasks/t1'), { n: 1 });
});

test('a change from a newer app version makes this PC read-only', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  await a.setDoc('tasks/t1', { n: 1 });
  const day = readdirSync(path.join(root, 'changes'))[0];
  writeFileSync(path.join(root, 'changes', day, '2026-12-08T09-00-01.000Z_NEW_x.json'), JSON.stringify({ formatVersion: FORMAT_VERSION + 1, id: 'x', at: '2026-12-08T09:00:01.000Z', ops: [] }));
  await a.refresh();
  assert.equal(a.status.readOnly, true);
  await assert.rejects(() => a.setDoc('tasks/t2', {}), (e) => e.code === 'read-only');
});

test('watchers fire for changes that arrive from another PC', async () => {
  const root = tmp();
  const a = await pc(root, 'A');
  const b = await pc(root, 'B');
  const seen = [];
  b.watchCollection('tasks', (docs) => seen.push(docs.length), () => {});
  await a.setDoc('tasks/t1', { n: 1 });
  await b.refresh();
  assert.deepEqual(seen, [0, 1]);
});

test('updateDoc on a missing document is refused, like the other adapters', async () => {
  const a = await pc(tmp(), 'A');
  await assert.rejects(() => a.updateDoc('tasks/none', { n: 1 }), (e) => e.code === 'invalid_argument');
});

test('a lease is exclusive until it expires', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const a = await pc(root, 'A', now);
  const b = await pc(root, 'B', now);
  assert.equal(await a.acquireLease('locks/compact', 'A', 120000), true);
  assert.equal(await b.acquireLease('locks/compact', 'B', 120000), false);
  assert.equal(await a.acquireLease('locks/compact', 'A', 120000), true, 'holder renews');
  const lock = path.join(root, 'locks', 'locks_compact.json');
  utimesSync(lock, new Date(Date.now() - 300000), new Date(Date.now() - 300000)); // last renewed 5 min ago on the share
  assert.equal(await b.acquireLease('locks/compact', 'B', 120000), true, 'expired lease can be taken');
});

test('compaction folds old change files into board.json and nothing changes for readers', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/t1', { n: 1 });
  await a.updateDoc('tasks/t1', { m: 2 });
  for (const f of listChangeFiles(root)) utimesSync(f, new Date('2026-12-08T07:00:00Z'), new Date('2026-12-08T07:00:00Z'));
  now.advance(2 * 3600000);
  const folder = await pc(root, 'F', now); // a PC that reads the files as they now are
  const r = await folder.compact();
  assert.equal(r.folded, 2);
  assert.equal(listChangeFiles(root).length, 0);
  const snap = JSON.parse(await createNodeFs(root).readText('board.json'));
  assert.deepEqual(snap.docs['tasks/t1'], { n: 1, m: 2 });
  const b = await pc(root, 'B', now);
  assert.deepEqual(await b.getDoc('tasks/t1'), { n: 1, m: 2 });
});

test('compaction keeps recent change files and still applies late arrivals', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T12:00:00Z');
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/t1', { n: 1 });
  for (const f of listChangeFiles(root)) utimesSync(f, new Date('2026-12-08T11:50:00Z'), new Date('2026-12-08T11:50:00Z'));
  const r = await (await pc(root, 'F', now)).compact();
  assert.equal(r.folded, 0, 'files under an hour old are kept');
  assert.equal(listChangeFiles(root).length, 1);
  const b = await pc(root, 'B', now);
  assert.deepEqual(await b.getDoc('tasks/t1'), { n: 1 });
});

test('a PC that cannot delete files never compacts', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const fs = createNodeFs(root);
  const noDelete = { ...fs, remove: async () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); } };
  const a = createFolderStore({ fs: noDelete, pc: 'A', by: () => 'p', now, pollMs: 0, canDelete: false });
  await a.start();
  await a.setDoc('tasks/t1', { n: 1 });
  now.advance(5 * 3600000);
  assert.equal((await a.compact()).skipped, 'no-delete');
});

test('applyChanges: description clash keeps the overwritten text', () => {
  const docs = applyChanges({ 'tasks/t1': { description: 'v0' } }, [
    { id: 'c1', at: '2026-12-08T09:00:01Z', by: 'ann', ops: [{ op: 'update', path: 'tasks/t1', data: { description: 'Ann text', descBase: null } }] },
    { id: 'c2', at: '2026-12-08T09:00:02Z', by: 'bob', ops: [{ op: 'update', path: 'tasks/t1', data: { description: 'Bob text', descBase: null } }] },
  ]);
  const t = docs['tasks/t1'];
  assert.equal(t.description, 'Bob text');
  assert.equal(t.descriptionRev, 'c2');
  assert.deepEqual(t.descriptionConflicts.map((c) => [c.text, c.by]), [['Ann text', 'ann']]);
  assert.equal('descBase' in t, false);
});

test('applyChanges: an edit based on the latest version is not a clash', () => {
  const docs = applyChanges({ 'tasks/t1': {} }, [
    { id: 'c1', at: '2026-12-08T09:00:01Z', by: 'ann', ops: [{ op: 'update', path: 'tasks/t1', data: { description: 'one', descBase: null } }] },
    { id: 'c2', at: '2026-12-08T09:00:02Z', by: 'ann', ops: [{ op: 'update', path: 'tasks/t1', data: { description: 'two', descBase: 'c1' } }] },
  ]);
  assert.equal(docs['tasks/t1'].description, 'two');
  assert.equal(docs['tasks/t1'].descriptionConflicts, undefined);
});

test('probeFolder reports write and delete rights', async () => {
  const root = tmp();
  assert.deepEqual(await probeFolder(createNodeFs(root)), { ok: true, canDelete: true, error: null });
  const fs = createNodeFs(root);
  const r = await probeFolder({ ...fs, remove: async () => { throw new Error('EPERM: not permitted'); } });
  assert.equal(r.ok, true);
  assert.equal(r.canDelete, false);
  const gone = await probeFolder(createNodeFs(path.join(root, 'missing-dir')));
  assert.equal(gone.ok, false);
});

function listChangeFiles(root) {
  const dir = path.join(root, 'changes');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((d) => readdirSync(path.join(dir, d)).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, d, f)));
}
void mkdirSync; void rmSync;

test('changes from one PC with the same file time keep the order they were made in', () => {
  const t = Date.parse('2026-12-08T07:00:00Z');
  const set = { id: 'zzz', pc: 'A', seq: 1, at: '2026-12-08T09:00:00.000Z', serverAt: t, ops: [{ op: 'set', path: 'tasks/t1', data: { n: 1 } }] };
  const upd = { id: 'aaa', pc: 'A', seq: 2, at: '2026-12-08T09:00:00.000Z', serverAt: t, ops: [{ op: 'update', path: 'tasks/t1', data: { m: 2 } }] };
  assert.deepEqual(applyChanges({}, [upd, set])['tasks/t1'], { n: 1, m: 2 });
});

// ---- review fixes: engine ----
const old = (root, when = '2026-12-08T07:00:00Z') => { for (const f of listChangeFiles(root)) utimesSync(f, new Date(when), new Date(when)); };

test('a change file whose delete failed is retried, and never re-applied later', async () => {
  const root = tmp();
  // Saves get the disk's real file times, so this PC's clock starts at the real time too (with a fixed date the test
  // failed once that date had passed).
  const start = Date.now();
  const hours = (h) => new Date(start + h * 3600000).toISOString();
  const now = clockAt(hours(0));
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/x', { v: 1 });
  old(root, hours(-2));
  now.advance(2 * 3600000);
  let failRemove = true;
  const base = createNodeFs(root);
  const flaky = { ...base, remove: async (rel) => { if (failRemove && rel.startsWith('changes/')) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return base.remove(rel); } };
  const f = createFolderStore({ fs: flaky, pc: 'F', now, pollMs: 0 });
  await f.start();
  assert.equal((await f.compact()).folded, 1);
  assert.equal(listChangeFiles(root).length, 1, 'delete failed, file still there');
  await f.deleteDoc('tasks/x');
  old(root, hours(1));
  now.advance(2 * 3600000);
  failRemove = false;
  await f.compact();
  now.advance(15 * 86400000);
  await f.compact();
  const c = await pc(root, 'C', now);
  assert.equal(await c.getDoc('tasks/x'), null, 'a deleted task must not come back');
  assert.equal(listChangeFiles(root).length, 0, 'the stray file was removed on a later run');
});

test('a lease is judged by the share\'s file times, not by a PC\'s own clock', async () => {
  const root = tmp();
  const a = await pc(root, 'A', clockAt('2026-12-08T09:00:00Z'));
  const fast = await pc(root, 'FAST', clockAt('2026-12-08T09:10:00Z')); // clock 10 minutes ahead
  assert.equal(await a.acquireLease('locks/compact', 'A', 120000), true);
  assert.equal(await fast.acquireLease('locks/compact', 'FAST', 120000), false);
});

test('a lock file caught empty (being created) counts as taken', async () => {
  const root = tmp();
  mkdirSync(path.join(root, 'locks'));
  writeFileSync(path.join(root, 'locks', 'locks_compact.json'), '');
  const b = await pc(root, 'B');
  assert.equal(await b.acquireLease('locks/compact', 'B', 120000), false);
});

test('a refresh that overlaps another PC\'s compaction retries instead of failing', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T11:00:00Z');
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/x', { v: 1 });
  const staleListing = await createNodeFs(root).list(`changes/${readdirSync(path.join(root, 'changes'))[0]}`);
  old(root);
  const c = await pc(root, 'C', now);
  assert.equal((await c.compact()).folded, 1);
  const base = createNodeFs(root);
  // This PC read board.json just before C's compaction, then listed and read change files just after it.
  let first = true; let firstSnap = true;
  const racing = {
    ...base,
    readText: async (rel) => { if (firstSnap && rel === 'board.json') { firstSnap = false; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } return base.readText(rel); },
    list: async (rel) => { if (first && rel.startsWith('changes/') && rel !== 'changes') { first = false; return staleListing; } return base.list(rel); },
  };
  const r = createFolderStore({ fs: racing, pc: 'R', now, pollMs: 0 });
  await r.start();
  assert.equal(r.status.ok, true);
  assert.deepEqual(await r.getDoc('tasks/x'), { v: 1 });
});

test('compaction removes emptied day folders', async () => {
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const a = await pc(root, 'A', now);
  await a.setDoc('tasks/x', { v: 1 });
  old(root);
  now.advance(2 * 86400000);
  await (await pc(root, 'F', now)).compact();
  assert.deepEqual(existsSync(path.join(root, 'changes')) ? readdirSync(path.join(root, 'changes')) : [], []);
});

test('nodeFs accepts a drive root or share root as the data folder (Windows paths)', async () => {
  const { createNodeFsWith } = await import('../../src/node/nodeFs.js');
  for (const root of ['L:\\', '\\\\srv\\share\\', 'L:\\Lab\\Queue']) {
    const fs = createNodeFsWith(path.win32, root);
    // readText fails on this Linux box because the folder doesn't exist, but not because of the path check.
    await assert.rejects(() => fs.readText('locks/x.json'), (e) => !/outside/.test(e.message));
    await assert.rejects(() => fs.readText('M:\\other\\x'), /outside/);
  }
});

test('an update that arrives after another PC deleted the document does not bring it back', async () => {
  const root = tmp();
  const a = await pc(root, 'a');
  await a.setDoc('tasks/t1', { machine: 'CMM', status: 'waiting' });
  const b = await pc(root, 'b');
  assert.ok(b.getDoc('tasks/t1') || (await b.getDoc('tasks/t1')));
  await a.deleteDoc('tasks/t1');
  await b.updateDoc('tasks/t1', { status: 'in_progress' }); // b hasn't seen the delete yet
  await a.refresh(); await b.refresh();
  assert.equal(await a.getDoc('tasks/t1'), null);
  assert.equal(await b.getDoc('tasks/t1'), null);
});

test('fold reads the folder again under its lease, so a reopen made on another PC is kept', async () => {
  const { createApp } = await import('../../src/app/app.js');
  const { foldFinished } = await import('../../src/app/fold.js');
  const root = tmp();
  const now = clockAt('2026-12-08T09:00:00Z');
  const sa = await pc(root, 'a', now);
  const admin = createApp({ store: sa, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'lead' });
  await admin.setStatus(id, 'done');
  const sb = await pc(root, 'b', now);
  const other = createApp({ store: sb, me: { userId: 'lead' }, role: 'admin', now });
  await other.ready;
  await admin.reopen(id); // PC A reopens; PC B hasn't polled since
  now.advance(2 * 86400000);
  await foldFinished(other, sb, 'pc-b', { now: now() });
  await sa.refresh();
  assert.ok(await sa.getDoc(`tasks/${id}`), 'the reopened task is still live');
});

test('saves from two PCs in the same millisecond keep each PC\'s own order, whatever their ids', () => {
  const at = '2026-12-08T09:00:00.000Z';
  const c = (pcName, seq, id, ops) => ({ id, at, serverAt: 5, pc: pcName, seq, ops });
  // By id alone: 8 (z) after the other PC's (m), 9 (a) before it: a circle.
  const all = [c('A', 8, 'z', [{ op: 'set', path: 'x/1', data: { b: { one: 1 } } }]), c('A', 9, 'a', [{ op: 'update', path: 'x/1', data: { b: { two: 2 } } }]), c('B', 3, 'm', [{ op: 'set', path: 'x/2', data: {} }]), c('A', 10, 'k', [{ op: 'update', path: 'x/1', data: { g: 1 } }])];
  const orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
  for (const list of orders(all)) assert.deepEqual(applyChanges({}, list)['x/1'], { b: { one: 1, two: 2 }, g: 1 });
});

test('a save made while the folder is being read again stays on the screen', async () => {
  const root = tmp();
  const real = createNodeFs(root);
  let during = null;
  const fs = { ...real, async list(rel) { const l = await real.list(rel); if (during && rel.startsWith('changes/')) { const f = during; during = null; await f(); } return l; } };
  const store = createFolderStore({ fs, pc: 'A', by: () => 'a', now: clockAt('2026-12-08T09:00:00Z'), pollMs: 0 });
  await store.start();
  await store.setDoc('tasks/t1', { title: 'First' });
  during = () => store.setDoc('tasks/t2', { title: 'Second' });
  await store.refresh();
  assert.deepEqual(await store.getDoc('tasks/t2'), { title: 'Second' });
});
