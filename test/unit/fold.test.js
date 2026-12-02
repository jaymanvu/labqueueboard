import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldFinished, archiveCandidates } from '../../src/app/fold.js';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';

const gear = { jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 } };

async function setup() {
  const store = createMemoryAdapter();
  let t = Date.parse('2026-12-02T09:00:00Z');
  const now = () => new Date(t);
  now.advance = (m) => { t += m * 60000; };
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  await admin.saveJob(gear);
  return { store, now, admin };
}

test('a done task becomes one history record and leaves the live tasks', async () => {
  const { store, now, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  await admin.setStatus(id, 'in_progress');
  now.advance(26);
  await admin.setStatus(id, 'done');
  assert.equal(await foldFinished(admin, store, 'tab-1'), 1);
  const week = await store.getDoc('history/2026-W49');
  assert.deepEqual(
    { est: week.records[id].estimatedMin, act: week.records[id].actualMin, ex: week.records[id].excluded },
    { est: 24, act: 26, ex: false },
  );
  assert.equal(await store.getDoc(`tasks/${id}`), null);
  assert.equal(admin.state.history.length, 1);
});

test('a team completion is folded and its completion entry removed', async () => {
  const { store, now, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  await admin.setStatus(id, 'in_progress');
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  now.advance(20);
  await team.completeOwn(id);
  assert.equal(await foldFinished(admin, store, 'tab-1'), 1);
  assert.ok(!(await store.getDoc('completions/alex')).tasks[id], 'completion entry cleared');
  assert.equal((await store.getDoc('history/2026-W49')).records[id].doneBy, 'alex');
});

test('folding twice or from two windows gives exactly one record', async () => {
  const { store, admin, now } = await setup();
  const other = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await other.ready;
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
  await admin.setStatus(id, 'done');
  const [a, b] = await Promise.all([foldFinished(admin, store, 'tab-1'), foldFinished(other, store, 'tab-2')]);
  assert.equal(a + b, 1);
  assert.equal(await foldFinished(admin, store, 'tab-1'), 0);
  assert.equal(Object.keys((await store.getDoc('history/2026-W49')).records).length, 1);
});

test('archiveCandidates: weeks wholly older than 12 months', () => {
  assert.deepEqual(archiveCandidates(['2025-W48', '2025-W49', '2026-W49'], new Date('2026-12-02T12:00:00Z')), ['2025-W48']);
});

test('finishedBefore leaves tasks finished later on the board', async () => {
  const { store, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
  await admin.setStatus(id, 'done');
  assert.equal(await foldFinished(admin, store, 'tab-1', { finishedBefore: new Date('2026-12-02T00:00:00Z') }), 0);
  assert.ok(await store.getDoc(`tasks/${id}`));
  assert.equal(await foldFinished(admin, store, 'tab-1', { finishedBefore: new Date('2026-12-03T00:00:00Z') }), 1);
});

test('fold re-checks the database: a task reopened since the app last heard is not folded', async () => {
  const { store, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
  await admin.setStatus(id, 'done');
  const stale = { state: admin.state };
  await store.updateDoc(`tasks/${id}`, { status: 'waiting', doneAt: null, doneBy: null });
  assert.equal(await foldFinished(stale, store, 'tab-1'), 0);
  assert.ok(await store.getDoc(`tasks/${id}`));
});

test('fold waits until the board is confirmed live', async () => {
  const { store, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
  await admin.setStatus(id, 'done');
  const unconfirmed = { state: { ...admin.state, connection: { ...admin.state.connection, confirmed: false } } };
  assert.equal(await foldFinished(unconfirmed, store, 'tab-1'), 0);
});
