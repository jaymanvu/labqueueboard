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
  now.advance(121000);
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
