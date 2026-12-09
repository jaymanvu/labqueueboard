import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, estimateFn } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { isDone } from '../../src/core/tasks.js';
import { actualMinutes } from '../../src/core/time.js';
import { DEFAULT_REASONS } from '../../src/core/constants.js';

function clock(start = '2026-12-02T09:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.advance = (min) => { t += min * 60000; };
  return now;
}
const lead = { userId: 'lead' };
const alex = { userId: 'alex' };
const gear = { jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 } };

async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const admin = createApp({ store, me: lead, role: 'admin', now });
  await admin.ready;
  return { store, now, admin };
}

test('addTask needs the job to exist; then the task is Open and waiting', async () => {
  const { admin } = await setup();
  await assert.rejects(() => admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null }), /job-missing/);
  await admin.saveJob(gear);
  const id = await admin.addTask({ machine: 'CMM', jobNumber: ' 2238 ', parts: 8, reason: 'First article', assignee: null });
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.equal(t.assignee, null);
  assert.equal(t.status, 'waiting');
  assert.equal(t.jobNumber, '2238');
  assert.equal(admin.state.jobs.get('2238').partsPerShot, 4);
  assert.equal(estimateFn(admin.state)(t), 116);
});

test('addTask refuses a machine the job has no time for, and bad part counts', async () => {
  const { admin } = await setup();
  await admin.saveJob({ jobNumber: '4410', partName: 'Clip', cavities: 16, atos: { minPerPart: 2 } });
  await assert.rejects(() => admin.addTask({ machine: 'CMM', jobNumber: '4410', parts: 8, reason: 'Re-check', assignee: null }), /time-missing/);
  await assert.rejects(() => admin.addTask({ machine: 'Atos Q', jobNumber: '4410', parts: 0, reason: 'Re-check', assignee: null }), /bad-parts/);
  assert.equal(admin.state.tasks.length, 0);
});

test('status changes are logged and give actual time', async () => {
  const { admin, now } = await setup();
  await admin.saveJob(gear);
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  await admin.setStatus(id, 'in_progress');
  now.advance(25);
  await admin.setStatus(id, 'done');
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.deepEqual(t.statusLog.map((e) => e.status), ['waiting', 'in_progress', 'done']);
  assert.equal(t.doneBy, 'lead');
  assert.equal(actualMinutes(t.statusLog, t.doneAt), 25);
});

test('edits from two windows to the same task both survive', async () => {
  const { store, admin, now } = await setup();
  const other = createApp({ store, me: lead, role: 'admin', now });
  await other.ready;
  await admin.saveJob(gear);
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  await Promise.all([admin.setAssignee(id, 'alex'), other.toggleUrgent(id)]);
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.equal(t.assignee, 'alex');
  assert.equal(t.urgent, true);
});

test('a team member can complete and undo only their own task', async () => {
  const { store, admin, now } = await setup();
  await admin.saveJob(gear);
  const mine = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  const notMine = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: 'sam' });
  const team = createApp({ store, me: alex, role: 'team', now });
  await team.ready;
  await assert.rejects(() => team.completeOwn(notMine), /not-yours/);
  await team.completeOwn(mine);
  const s = team.state;
  assert.equal(isDone(s.tasks.find((t) => t.id === mine), s.completions).done, true);
  assert.equal(isDone(s.tasks.find((t) => t.id === notMine), s.completions).done, false);
  await team.undoOwn(mine);
  assert.equal(isDone(team.state.tasks.find((t) => t.id === mine), team.state.completions).done, false);
});

test('reopen clears a team completion; move and setMachine re-rank', async () => {
  const { store, admin, now } = await setup();
  await admin.saveJob(gear);
  const a = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  const b = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  const team = createApp({ store, me: alex, role: 'team', now });
  await team.ready;
  await team.completeOwn(a);
  await admin.reopen(a);
  assert.equal(isDone(admin.state.tasks.find((t) => t.id === a), admin.state.completions).done, false);
  assert.equal(await admin.move(b, -1), true);
  const order = admin.state.tasks.filter((t) => t.machine === 'Atos Q').sort((x, y) => x.rank - y.rank).map((t) => t.id);
  assert.deepEqual(order, [b, a]);
  await admin.setMachine(b, 'CMM');
  assert.equal(admin.state.tasks.find((t) => t.id === b).machine, 'CMM');
});

test('first admin load writes the default reasons; people and settings save', async () => {
  const { admin } = await setup();
  await admin.ensureDefaults();
  assert.deepEqual(admin.state.reasons, DEFAULT_REASONS);
  await admin.addPerson({ userId: 'alex', label: 'Alex' });
  await admin.removePerson('alex');
  assert.equal(admin.state.people.find((p) => p.id === 'alex').active, false);
  await admin.saveSettings({ folder: 'S:/Metrology/Queue' });
  await admin.saveSettings({ other: 1 });
  assert.deepEqual(admin.state.settings, { folder: 'S:/Metrology/Queue', other: 1 });
});

test('a subscription error marks the connection lost', async () => {
  const { store, admin } = await setup();
  assert.equal(admin.state.connection.ok, true);
  store.failAll('unavailable');
  assert.equal(admin.state.connection.ok, false);
  assert.equal(admin.state.connection.error, 'unavailable');
});

import { historyRecords } from '../../src/app/app.js';

test('historyRecords includes finished tasks not yet folded', async () => {
  const { admin, now } = await setup();
  await admin.saveJob(gear);
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  await admin.setStatus(id, 'in_progress');
  now.advance(80);
  await admin.setStatus(id, 'done');
  const recs = historyRecords(admin.state);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].actualMin, 80);
  assert.equal(recs[0].weekId, null);
  await admin.setTaskExcluded(id, true);
  assert.equal(historyRecords(admin.state)[0].excluded, true);
});

test('importSnapshot replaces the board with the snapshot', async () => {
  const { admin } = await setup();
  await admin.saveJob(gear);
  await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  await admin.importSnapshot({
    version: 1, jobs: [{ jobNumber: '1513', partName: 'Lever', cavities: 8, partsPerShot: 8, atos: { minPerPart: 3 }, estimateFrom: {} }],
    tasks: [{ id: 'k1', machine: 'Atos Q', jobNumber: '1513', parts: 8, status: 'waiting', rank: 1, statusLog: [] }],
    completions: {}, people: [{ id: 'alex', label: 'Alex', active: true }], reasons: ['Tool change'], settings: { folder: 'X' },
    history: { '2026-W49': { records: { h1: { taskId: 'h1', jobNumber: '1513', machine: 'Atos Q', parts: 8, actualMin: 30, excluded: false } } } },
  });
  const s = admin.state;
  assert.deepEqual([...s.jobs.keys()], ['1513']);
  assert.deepEqual(s.tasks.map((t) => t.id), ['k1']);
  assert.deepEqual(s.reasons, ['Tool change']);
  assert.equal(s.history.length, 1);
  assert.equal(s.people[0].label, 'Alex');
});

/** Memory adapter whose writes land a tick later, so two quick edits can overlap like on the network. */
function laggyStore() {
  const mem = createMemoryAdapter();
  const later = (fn) => (...args) => new Promise((r) => setTimeout(() => r(fn(...args)), 0));
  return { ...mem, setDoc: later(mem.setDoc), updateDoc: later(mem.updateDoc), deleteDoc: later(mem.deleteDoc) };
}

test('a completion is not lost when an admin reopens another task at the same moment', async () => {
  const store = laggyStore();
  const now = clock();
  const admin = createApp({ store, me: lead, role: 'admin', now });
  await admin.ready;
  await admin.saveJob(gear);
  const t1 = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  const t2 = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: 'alex' });
  const team = createApp({ store, me: alex, role: 'team', now });
  await team.ready;
  await team.completeOwn(t1);
  await Promise.all([team.completeOwn(t2), admin.reopen(t1)]);
  await new Promise((r) => setTimeout(r, 5));
  const s = admin.state;
  assert.equal(isDone(s.tasks.find((t) => t.id === t2), s.completions).done, true);
  assert.equal(isDone(s.tasks.find((t) => t.id === t1), s.completions).done, false);
});

test('connection: cached snapshots do not count as live; offline is reported', async () => {
  const mem = createMemoryAdapter();
  const cached = {
    ...mem,
    watchCollection: (p, onDocs, onErr) => mem.watchCollection(p, (d) => onDocs(d, { fromCache: true }), onErr),
    watchDoc: (p, onDoc, onErr) => mem.watchDoc(p, (d) => onDoc(d, { fromCache: true }), onErr),
  };
  const app = createApp({ store: cached, me: lead, role: 'admin', now: clock() });
  await app.ready;
  assert.equal(app.state.connection.confirmed, false);
  assert.equal(app.state.connection.lastUpdate, null);
  const live = createApp({ store: mem, me: lead, role: 'admin', now: clock() });
  await live.ready;
  assert.equal(live.state.connection.confirmed, true);
  live.setOffline(true);
  assert.equal(live.state.connection.offline, true);
});

test('import writes the snapshot before removing anything, so a failed import never empties the board', async () => {
  const mem = createMemoryAdapter();
  const flaky = { ...mem, setDoc: async (p, d) => { if (p === 'tasks/k1') throw Object.assign(new Error('unavailable'), { code: 'unavailable' }); return mem.setDoc(p, d); } };
  const admin = createApp({ store: flaky, me: lead, role: 'admin', now: clock() });
  await admin.ready;
  await admin.saveJob(gear);
  const keep = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  await assert.rejects(() => admin.importSnapshot({
    version: 1, jobs: [], completions: {}, people: [], reasons: ['x'], settings: {}, history: {},
    tasks: [{ id: 'k1', machine: 'Atos Q', jobNumber: '1513', parts: 8, status: 'waiting', rank: 1, statusLog: [] }],
  }));
  assert.ok(await mem.getDoc(`tasks/${keep}`));
});

test('the folder status drives the connection banner and recovers', async () => {
  const { admin } = await setup();
  admin.setStoreStatus({ ok: false, error: 'ROOT_MISSING', readOnly: false, lastOk: new Date('2026-12-02T09:00:00Z') });
  assert.equal(admin.state.connection.ok, false);
  admin.setStoreStatus({ ok: true, error: null, readOnly: false, lastOk: new Date('2026-12-02T09:01:00Z') });
  assert.equal(admin.state.connection.ok, true);
  admin.setStoreStatus({ ok: true, error: 'newer-format', readOnly: true, lastOk: new Date() });
  assert.equal(admin.state.connection.readOnly, true);
});
