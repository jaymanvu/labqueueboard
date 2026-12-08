// Daily backups in the data folder, the admin PC's local copy, and the in-memory folder used by browser tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodeFs } from '../../src/node/nodeFs.js';
import { createFolderStore } from '../../src/store/folder/folderStore.js';
import { createApp } from '../../src/app/app.js';
import { runDailyBackup } from '../../src/app/dailyBackup.js';
import { mirrorLatestBackup } from '../../src/node/mirror.js';
import { createMemFs } from '../fakes/memFs.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'lqb-'));
async function boardOn(fs, now) {
  const store = createFolderStore({ fs, pc: 'A', by: () => 'lead', now, pollMs: 0 });
  await store.start();
  const app = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await app.ready;
  return { store, app };
}

test('daily backup: one dated copy a day, written safely, and the time is recorded', async () => {
  const root = tmp();
  const fs = createNodeFs(root);
  const now = () => new Date(2026, 11, 8, 10, 0);
  const { store, app } = await boardOn(fs, now);
  await app.addTaskListItem({ title: 'Report', assignee: 'lead' });
  const r1 = await runDailyBackup({ app, store, fs, now, holder: 'A' });
  assert.equal(r1.wrote, 'backups/board-2026-12-08.json');
  const snap = parseSnapshot(readFileSync(path.join(root, 'backups/board-2026-12-08.json'), 'utf8'));
  assert.equal(snap.tasks.length, 1);
  const r2 = await runDailyBackup({ app, store, fs, now, holder: 'A' });
  assert.equal(r2.wrote, null, 'already done today');
  assert.ok(app.state.settings.lastDailyBackupAt);
  assert.equal(readdirSync(path.join(root, 'backups')).filter((f) => f.endsWith('.tmp')).length, 0);
});

test('daily backup: copies older than 90 days are removed, newer kept', async () => {
  const root = tmp();
  mkdirSync(path.join(root, 'backups'));
  writeFileSync(path.join(root, 'backups/board-2026-09-01.json'), '{}');
  writeFileSync(path.join(root, 'backups/board-2026-09-20.json'), '{}');
  const fs = createNodeFs(root);
  const now = () => new Date(2026, 11, 8, 10, 0);
  const { store, app } = await boardOn(fs, now);
  await runDailyBackup({ app, store, fs, now, holder: 'A' });
  const left = readdirSync(path.join(root, 'backups')).sort();
  assert.deepEqual(left, ['board-2026-09-20.json', 'board-2026-12-08.json']);
});

test('daily backup: history older than 12 months moves to the yearly archive, never overwriting it', async () => {
  const root = tmp();
  mkdirSync(path.join(root, 'archive'));
  writeFileSync(path.join(root, 'archive/2025.json'), JSON.stringify({ version: 1, weeks: { '2025-W02': { records: { e1: { taskId: 'e1' } } } } }));
  const fs = createNodeFs(root);
  const now = () => new Date(2026, 11, 8, 10, 0);
  const { store, app } = await boardOn(fs, now);
  await store.setDoc('history/2025-W48', { records: { o1: { taskId: 'o1', machine: 'CMM' } } });
  await runDailyBackup({ app, store, fs, now, holder: 'A' });
  const arc = JSON.parse(readFileSync(path.join(root, 'archive/2025.json'), 'utf8'));
  assert.deepEqual(Object.keys(arc.weeks).sort(), ['2025-W02', '2025-W48']);
  assert.equal(await store.getDoc('history/2025-W48'), null);
});

test('daily backup: a damaged archive stops the archive step and keeps the weeks', async () => {
  const root = tmp();
  mkdirSync(path.join(root, 'archive'));
  writeFileSync(path.join(root, 'archive/2025.json'), '{"version":1,"wee');
  const fs = createNodeFs(root);
  const now = () => new Date(2026, 11, 8, 10, 0);
  const { store, app } = await boardOn(fs, now);
  await store.setDoc('history/2025-W48', { records: { o1: { taskId: 'o1' } } });
  const r = await runDailyBackup({ app, store, fs, now, holder: 'A' });
  assert.match(r.archiveError, /JSON|damaged/);
  assert.ok(await store.getDoc('history/2025-W48'));
  assert.equal(readFileSync(path.join(root, 'archive/2025.json'), 'utf8'), '{"version":1,"wee');
});

test('daily backup: only the lease holder runs it', async () => {
  const fs = createNodeFs(tmp());
  const now = () => new Date(2026, 11, 8, 10, 0);
  const { store, app } = await boardOn(fs, now);
  assert.equal(await store.acquireLease('locks/backup', 'B', 600000), true);
  assert.equal((await runDailyBackup({ app, store, fs, now, holder: 'A' })).skipped, 'busy');
});

test('mirrorLatestBackup keeps the last 14 daily copies on the admin PC', async () => {
  const data = tmp();
  const local = tmp();
  mkdirSync(path.join(data, 'backups'));
  for (let d = 1; d <= 20; d++) writeFileSync(path.join(data, 'backups', `board-2026-11-${String(d).padStart(2, '0')}.json`), `{"d":${d}}`);
  const r = await mirrorLatestBackup(data, local);
  assert.equal(r.copied, 'board-2026-11-20.json');
  for (let d = 1; d <= 20; d++) writeFileSync(path.join(local, `board-2026-11-${String(d).padStart(2, '0')}.json`), '{}');
  await mirrorLatestBackup(data, local);
  assert.equal(readdirSync(local).length, 14);
  assert.ok(existsSync(path.join(local, 'board-2026-11-20.json')));
  assert.equal((await mirrorLatestBackup(path.join(data, 'nope'), local)).copied, null, 'an unreachable share changes nothing');
});

test('backups include comments and restore them', () => {
  const state = { jobs: new Map(), tasks: [], completions: {}, people: [], reasons: [], settings: {}, history: [], comments: [{ id: 'c1', taskId: 't1', by: 'a', at: 'x', text: 'hi' }] };
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(state, new Date('2026-12-08T10:00:00Z'))));
  assert.deepEqual(snap.comments.map((c) => c.id), ['c1']);
});

test('the in-memory folder behaves like a real one for the folder store', async () => {
  const fs = createMemFs();
  const now = () => new Date('2026-12-08T09:00:00Z');
  const a = createFolderStore({ fs, pc: 'A', now, pollMs: 0 });
  const b = createFolderStore({ fs, pc: 'B', now, pollMs: 0 });
  await a.start(); await b.start();
  await a.setDoc('tasks/t1', { n: 1 });
  await b.refresh();
  assert.deepEqual(await b.getDoc('tasks/t1'), { n: 1 });
  assert.equal(await fs.createExclusive('locks/x.json', '1'), true);
  assert.equal(await fs.createExclusive('locks/x.json', '2'), false);
});
