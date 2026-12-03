import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startBackupRunner } from '../../src/desktop/backupRunner.js';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';

function harness({ failWrites = false } = {}) {
  let t = new Date(2026, 11, 2, 10, 0).getTime();
  const now = () => new Date(t);
  const timers = [];
  const setTimer = (fn, ms) => { const id = { fn, at: t + ms }; timers.push(id); return id; };
  const clearTimer = (id) => { const i = timers.indexOf(id); if (i >= 0) timers.splice(i, 1); };
  const advance = async (ms) => {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      t = next.at;
      await next.fn();
    }
    t = end;
  };
  const files = new Map();
  const writes = [];
  const state = { failWrites, readErrors: new Map() };
  const desktop = {
    fs: {
      async writeFile(path, data) { if (state.failWrites) throw new Error('EACCES: denied'); writes.push(path); files.set(path, data); },
      async readFile(path) {
        if (state.readErrors.has(path)) throw state.readErrors.get(path);
        if (!files.has(path)) throw new Error('ENOENT: no such file');
        return files.get(path);
      },
      async rename(from, to) { if (state.failWrites) throw new Error('EACCES: denied'); files.set(to, files.get(from)); files.delete(from); },
      async readdir(dir) { return [...files.keys()].filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/')).map((p) => ({ name: p.slice(dir.length + 1), isFile: true })); },
      async mkdir() {},
      async exists(p) { return files.has(p); },
    },
    shell: { async trashItem(p) { files.delete(p); } },
  };
  return { now, setTimer, clearTimer, advance, files, writes, desktop, state };
}

async function start(h, extraSetup) {
  const store = createMemoryAdapter();
  const app = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: h.now });
  await app.ready;
  await app.saveSettings({ folder: 'S:/Queue' });
  await app.setReasons(['First article']);
  if (extraSetup) await extraSetup(store);
  const statuses = [];
  const runner = startBackupRunner({ app, store, desktop: h.desktop, now: h.now, setTimer: h.setTimer, clearTimer: h.clearTimer, onStatus: (s) => statuses.push(s) });
  await runner.ready;
  return { store, app, runner, statuses };
}

const mainWrites = (h) => h.writes.filter((p) => p === 'S:/Queue/queue-board.json').length;

test('first run writes the main file and today\'s daily copy once', async () => {
  const h = harness();
  const { statuses } = await start(h);
  assert.equal(mainWrites(h), 1);
  assert.ok(h.files.has('S:/Queue/backups/queue-board-2026-12-02.json'));
  assert.equal(JSON.parse(h.files.get('S:/Queue/queue-board.json')).reasons[0], 'First article');
  assert.ok(statuses.at(-1).lastOk);
});

test('ten changes inside a minute give one write, within 60 s', async () => {
  const h = harness();
  const { app } = await start(h);
  for (let i = 0; i < 10; i++) await app.setReasons([`Reason ${i}`]);
  await h.advance(59000);
  assert.equal(mainWrites(h), 1);
  await h.advance(1000);
  assert.equal(mainWrites(h), 2);
  assert.equal(JSON.parse(h.files.get('S:/Queue/queue-board.json')).reasons[0], 'Reason 9');
  await h.advance(10 * 60000);
  assert.equal(mainWrites(h), 2, 'no rewrite when nothing changed');
  assert.equal(h.writes.filter((p) => p.includes('/backups/')).length, 1, 'daily copy once a day');
});

test('a failing write is reported and the next success clears it', async () => {
  const h = harness();
  const { runner, statuses } = await start(h);
  const okAt = statuses.at(-1).lastOk;
  h.state.failWrites = true;
  await runner.runNow({ force: true });
  assert.match(statuses.at(-1).lastError, /EACCES/);
  assert.equal(statuses.at(-1).lastOk, okAt);
  h.state.failWrites = false;
  await runner.runNow({ force: true });
  assert.equal(statuses.at(-1).lastError, null);
});

test('history older than 12 months is archived to the folder, then removed from the database', async () => {
  const h = harness();
  const old = { taskId: 'old1', machine: 'CMM', jobNumber: '2238', parts: 4, finishedAt: '2025-11-25T10:00:00Z', actualMin: 70, excluded: false };
  const { store } = await start(h, (s) => s.setDoc('history/2025-W48', { records: { old1: old } }));
  const archive = JSON.parse(h.files.get('S:/Queue/archive/2025.json'));
  assert.deepEqual(Object.keys(archive.weeks), ['2025-W48']);
  assert.equal(await store.getDoc('history/2025-W48'), null);
});

test('archived weeks stay in the database when the archive write fails', async () => {
  const h = harness({ failWrites: true });
  const old = { taskId: 'old1', machine: 'CMM', jobNumber: '2238', parts: 4, finishedAt: '2025-11-25T10:00:00Z', actualMin: 70, excluded: false };
  const { store } = await start(h, (s) => s.setDoc('history/2025-W48', { records: { old1: old } }));
  assert.ok(await store.getDoc('history/2025-W48'));
});

test('daily copies older than 90 days are moved to the bin', async () => {
  const h = harness();
  h.files.set('S:/Queue/backups/queue-board-2026-09-01.json', '{}');
  h.files.set('S:/Queue/backups/queue-board-2026-09-10.json', '{}');
  await start(h);
  assert.equal(h.files.has('S:/Queue/backups/queue-board-2026-09-01.json'), false);
  assert.equal(h.files.has('S:/Queue/backups/queue-board-2026-09-10.json'), true);
});

test('no folder set: nothing written, status says so', async () => {
  const h = harness();
  const store = createMemoryAdapter();
  const app = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: h.now });
  await app.ready;
  const statuses = [];
  const runner = startBackupRunner({ app, store, desktop: h.desktop, now: h.now, setTimer: h.setTimer, clearTimer: h.clearTimer, onStatus: (s) => statuses.push(s) });
  await runner.ready;
  assert.equal(h.writes.length, 0);
  assert.match(statuses.at(-1).lastError, /folder/i);
});


const oldRec = { taskId: 'old1', machine: 'CMM', jobNumber: '2238', parts: 4, finishedAt: '2025-11-25T10:00:00Z', actualMin: 70, excluded: false };
const earlier = JSON.stringify({ version: 1, weeks: { '2025-W02': { records: { e1: { taskId: 'e1' } } } } });

test('archiving keeps weeks already in the yearly file', async () => {
  const h = harness();
  h.files.set('S:/Queue/archive/2025.json', earlier);
  await start(h, (s) => s.setDoc('history/2025-W48', { records: { old1: oldRec } }));
  assert.deepEqual(Object.keys(JSON.parse(h.files.get('S:/Queue/archive/2025.json')).weeks).sort(), ['2025-W02', '2025-W48']);
  assert.equal(h.files.has('S:/Queue/archive/2025.json.tmp'), false);
});

test('a yearly archive that cannot be read is never overwritten, and the weeks stay in the database', async () => {
  const h = harness();
  h.files.set('S:/Queue/archive/2025.json', earlier);
  h.state.readErrors.set('S:/Queue/archive/2025.json', Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }));
  const { store, statuses } = await start(h, (s) => s.setDoc('history/2025-W48', { records: { old1: oldRec } }));
  assert.equal(h.files.get('S:/Queue/archive/2025.json'), earlier);
  assert.ok(await store.getDoc('history/2025-W48'));
  assert.match(statuses.at(-1).lastError, /EIO/);
});

test('a damaged yearly archive is never overwritten', async () => {
  const h = harness();
  h.files.set('S:/Queue/archive/2025.json', '{"version":1,"wee');
  const { store } = await start(h, (s) => s.setDoc('history/2025-W48', { records: { old1: oldRec } }));
  assert.equal(h.files.get('S:/Queue/archive/2025.json'), '{"version":1,"wee');
  assert.ok(await store.getDoc('history/2025-W48'));
});

test('today\'s dated copy is not rewritten after a restart', async () => {
  const h = harness();
  h.files.set('S:/Queue/backups/queue-board-2026-12-02.json', 'morning copy');
  await start(h);
  assert.equal(h.files.get('S:/Queue/backups/queue-board-2026-12-02.json'), 'morning copy');
});

test('no backup while the board is not confirmed live, or while paused', async () => {
  const h = harness();
  const { runner, app } = await start(h);
  const before = mainWrites(h);
  runner.pause();
  await app.setReasons(['Changed while paused']);
  await runner.runNow({ force: true });
  assert.equal(mainWrites(h), before);
  runner.resume();
  await runner.runNow({ force: true });
  assert.equal(mainWrites(h), before + 1);
});

test('#13 the runner records its last successful check at most hourly, without a write loop', async () => {
  const h = harness();
  const { app } = await start(h);
  const first = app.state.settings.lastBackupRunAt;
  assert.ok(first, 'recorded on the first run');
  await h.advance(30 * 60000);
  assert.equal(app.state.settings.lastBackupRunAt, first, 'not rewritten within the hour');
  await h.advance(25 * 3600000);
  const later = Date.parse(app.state.settings.lastBackupRunAt);
  assert.ok(h.now() - later <= 3600000 + 60000, 'kept fresh while the app is open and nothing changes');
  assert.equal(mainWrites(h), 1, 'quiet board: the main file is not rewritten');
});
