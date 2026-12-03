// Tests for the deferred minor findings from the final review (#8–#17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, historyRecords } from '../../src/app/app.js';
import { foldFinished } from '../../src/app/fold.js';
import { backupStatus } from '../../src/app/backupStatus.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { isDone } from '../../src/core/tasks.js';
import { csvForHistory } from '../../src/core/backup.js';
import { enteredMinutes } from '../../src/core/estimate.js';

function clock(start = '2026-12-02T09:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.advance = (min) => { t += min * 60000; };
  return now;
}
const gear = { jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 } };
const clip = { jobNumber: '4410', partName: 'Clip', cavities: 16, atos: { minPerPart: 2 } };

async function setup(store = createMemoryAdapter(), now = clock()) {
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  await admin.saveJob(gear);
  await admin.saveJob(clip);
  return { store, now, admin };
}
async function teamApp(store, now, userId) {
  const app = createApp({ store, me: { userId }, role: 'team', now });
  await app.ready;
  return app;
}
function laggy(mem) {
  const later = (fn) => (...a) => new Promise((r) => setTimeout(() => r(fn(...a)), 0));
  return { ...mem, setDoc: later(mem.setDoc), updateDoc: later(mem.updateDoc), deleteDoc: later(mem.deleteDoc) };
}

test('#8 reassigning clears the previous assignee\'s completion, so reassigning back does not re-complete', async () => {
  const { store, now, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  const alex = await teamApp(store, now, 'alex');
  await alex.completeOwn(id);
  await admin.setAssignee(id, 'sam');
  await admin.setAssignee(id, 'alex');
  const s = admin.state;
  assert.equal(isDone(s.tasks.find((t) => t.id === id), s.completions).done, false);
});

test('#9 fold renews its lease for each task and stops when the lease is lost', async () => {
  const mem = createMemoryAdapter();
  let calls = 0;
  const store = { ...mem, acquireLease: async () => { calls += 1; return calls <= 1; } };
  const { admin } = await setup(store);
  for (let i = 0; i < 2; i++) {
    const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
    await admin.setStatus(id, 'done');
  }
  assert.equal(await foldFinished(admin, store, 'tab-1'), 1);
  assert.ok(calls >= 2, 'lease checked again before the second task');
});

test('#9 fold errors reach the caller instead of being swallowed', async () => {
  const mem = createMemoryAdapter();
  const store = { ...mem, setDoc: async (p, d) => { if (p.startsWith('history/')) throw Object.assign(new Error('denied'), { code: 'permission_denied' }); return mem.setDoc(p, d); } };
  const { admin } = await setup(store);
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: null });
  await admin.setStatus(id, 'done');
  await assert.rejects(() => foldFinished(admin, store, 'tab-1'), /denied/);
});

test('#10 finished tasks not yet folded show their estimate in History', async () => {
  const { admin, store } = await setup();
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: null });
  await admin.setStatus(id, 'done');
  const live = historyRecords(admin.state).find((r) => r.taskId === id);
  assert.equal(live.estimatedMin, 68);
  await foldFinished(admin, store, 'tab-1');
  assert.equal(historyRecords(admin.state).find((r) => r.taskId === id).estimatedMin, 68, 'same number after folding');
});

test('#11 editing a job only changes what was edited, so a concurrent Entered/History switch survives', async () => {
  const mem = createMemoryAdapter();
  const store = laggy(mem);
  const now = clock();
  const a = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await a.ready;
  await a.saveJob(gear);
  await new Promise((r) => setTimeout(r, 2));
  const b = createApp({ store, me: { userId: 'lead2' }, role: 'admin', now });
  await b.ready;
  await Promise.all([
    a.setEstimateFrom('2238', 'cmm', 'history'),
    b.updateJob('2238', { partName: 'Gear B', cmm: { minPerPart: 13, setupMin: null } }),
  ]);
  await new Promise((r) => setTimeout(r, 5));
  const job = await mem.getDoc('jobs/2238');
  assert.equal(job.estimateFrom.cmm, 'history');
  assert.equal(job.partName, 'Gear B');
  assert.equal(enteredMinutes(job, 'CMM', 2), 26, 'cleared setup counts as 0');
});

test('#13 a quiet weekend does not raise a "no backup" warning when the desktop app is running', () => {
  const now = new Date('2026-12-07T09:00:00Z');
  const state = { settings: { folder: 'S:/Q', lastBackupAt: '2026-12-04T17:00:00Z', lastBackupRunAt: '2026-12-07T08:30:00Z' } };
  const s = backupStatus(state, null, false, now);
  assert.equal(s.bad, false);
  const stale = backupStatus({ settings: { folder: 'S:/Q', lastBackupAt: '2026-12-04T17:00:00Z', lastBackupRunAt: '2026-12-05T08:30:00Z' } }, null, false, now);
  assert.equal(stale.bad, true);
});

test('#14 CSV cells that Excel would run as formulas are neutralised', () => {
  const jobs = new Map([['2238', { partName: '=HYPERLINK("x")' }]]);
  const csv = csvForHistory([{ finishedAt: '2026-12-02T10:05:00Z', jobNumber: '2238', machine: 'CMM', parts: 4, reason: 'Other', reasonOther: '+cmd', doneBy: 'u', estimatedMin: 68, actualMin: -1, excluded: false }], jobs, () => '@Alex');
  const row = csv.trim().split('\r\n')[1];
  assert.match(row, /"'=HYPERLINK\(""x""\)"/);
  assert.match(row, /,Other: \+cmd,/, 'text that does not start with a formula character is left alone');
  assert.match(row, /,'@Alex,/);
  assert.match(row, /,-1,/, 'real numbers are left alone');
});

test('#15 completion times that are not dates are ignored; future times are clamped', () => {
  const task = { id: 't1', assignee: 'alex', status: 'in_progress' };
  assert.equal(isDone(task, { alex: { t1: 'not a date' } }).done, false);
  assert.equal(isDone(task, { alex: { t1: true } }).done, false);
  const now = new Date('2026-12-02T10:00:00Z');
  assert.equal(isDone(task, { alex: { t1: '2030-01-01T00:00:00Z' } }, now).at, now.toISOString());
  assert.equal(isDone(task, { alex: { t1: '2026-12-02T09:00:00Z' } }, now).at, '2026-12-02T09:00:00Z');
});

test('#16 moving a task to a machine its job has no time for asks for the time first', async () => {
  const { admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '4410', parts: 32, reason: 'Re-check', assignee: null });
  await assert.rejects(() => admin.setMachine(id, 'CMM'), /time-missing/);
  assert.equal(admin.state.tasks.find((t) => t.id === id).machine, 'Atos Q');
  await admin.setMachine(id, 'CMM', { times: { minPerPart: 6, setupMin: null } });
  assert.equal(admin.state.tasks.find((t) => t.id === id).machine, 'CMM');
  assert.deepEqual(admin.state.jobs.get('4410').cmm, { minPerPart: 6, setupMin: null });
});
