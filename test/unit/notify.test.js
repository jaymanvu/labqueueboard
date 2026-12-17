// Pop-up notifications: events found by comparing two board states (src/core/notify.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEvents, notifySnapshot, notifyStep, newNotifyMemory, createNotifier, MAX_AGE_MS, BURST_GAP_MS } from '../../src/core/notify.js';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';

const T0 = Date.parse('2026-12-02T10:00:00Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();
const people = [{ id: 'lead', label: 'Lead' }, { id: 'alex', label: 'Alex' }, { id: 'sam', label: 'Sam' }];
const jobs = new Map([['2238', { jobNumber: '2238', partName: 'Gear' }], ['1513', { jobNumber: '1513', partName: 'Lever' }]]);
const base = (over = {}) => ({ tasks: [], comments: [], downtime: [], completions: {}, people, jobs, settings: {}, ...over });
const task = (id, extra = {}) => ({ id, machine: 'CMM', jobNumber: '2238', parts: 4, status: 'waiting', assignee: null, urgent: false, createdAt: at(-60), createdBy: 'lead', statusLog: [], ...extra });
const snap = (over, risks = null) => notifySnapshot(base(over), risks);
const events = (a, b, ctx = {}) => detectEvents(a, b, { me: 'alex', role: 'team', now: T0, ...ctx });

test('nothing on the first state (start-up or a reload)', () => {
  const s = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(-1) })] });
  assert.deepEqual(events(null, s), []);
  const n = createNotifier();
  assert.deepEqual(n.update(s, { me: 'alex', role: 'team', now: T0 }), []);
});

test('a task newly assigned to me by someone else is reported once; my own assignment is not', () => {
  const a = snap({ tasks: [task('t1')] });
  const b = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(0) })] });
  const ev = events(a, b);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, 'assigned');
  assert.equal(ev[0].title, 'New task for you');
  assert.equal(ev[0].body, '2238 · Gear (CMM), from Lead');
  assert.equal(ev[0].taskId, 't1');
  // Someone assigning it to themselves (me) is my own action.
  const mine = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'alex', assignedAt: at(0) })] });
  assert.deepEqual(events(a, mine), []);
  // A Task List item I added for myself.
  const item = task('l1', { machine: 'Task List', title: 'Order styli', assignee: 'alex', createdBy: 'alex', createdAt: at(0) });
  assert.deepEqual(events(snap({}), snap({ tasks: [item] })), []);
  // Added for me by the lead: a new Task List item.
  const theirs = { ...item, createdBy: 'lead', assignedBy: 'lead', assignedAt: at(0) };
  const e2 = events(snap({}), snap({ tasks: [theirs] }));
  assert.equal(e2[0].title, 'New Task List item for you');
  assert.equal(e2[0].body, 'Order styli (Task List), from Lead');
  // Not for someone else, and not for a PC nobody is signed in on.
  assert.deepEqual(events(a, b, { me: 'sam' }), []);
  assert.deepEqual(events(a, b, { me: null }), []);
  // Never on the TV.
  assert.deepEqual(events(a, b, { role: 'tv' }), []);
});

test('events older than 10 minutes are never reported', () => {
  const a = snap({ tasks: [task('t1')] });
  const old = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(-11) })] });
  assert.deepEqual(events(a, old), []);
  const justIn = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(-9) })] });
  assert.equal(events(a, justIn).length, 1);
  const c = (m) => ({ id: 'k1', taskId: 't1', by: 'lead', at: at(m), text: 'x' });
  const mineT = task('t1', { assignee: 'alex' });
  assert.deepEqual(events(snap({ tasks: [mineT] }), snap({ tasks: [mineT], comments: [c(-30)] })), []);
  assert.equal(MAX_AGE_MS, 600000);
});

test('the next item of a repeating series is not "newly assigned"', () => {
  const next = task('l1-r2', { machine: 'Task List', title: 'Calibrate', occurrence: 2, assignee: 'alex', assignedBy: 'lead', assignedAt: at(0) });
  assert.deepEqual(events(snap({}), snap({ tasks: [next] })), []);
});

test('new comments by someone else on my cards; not my own, not on other cards', () => {
  const mine = task('t1', { assignee: 'alex' });
  const other = task('t2', { assignee: 'sam' });
  const a = snap({ tasks: [mine, other] });
  const b = snap({ tasks: [mine, other], comments: [
    { id: 'k1', taskId: 't1', by: 'lead', at: at(0), text: 'Use fixture B' },
    { id: 'k2', taskId: 't1', by: 'alex', at: at(0), text: 'ok' },
    { id: 'k3', taskId: 't2', by: 'lead', at: at(0), text: 'hi' },
  ] });
  const ev = events(a, b);
  assert.deepEqual(ev.map((e) => e.key), ['comment:k1']);
  assert.equal(ev[0].title, 'New comment from Lead');
  assert.equal(ev[0].body, 'On 2238 · Gear');
  assert.ok(!ev[0].body.includes('fixture'), 'the comment text is not put in the pop-up');
});

test('urgent work added to, moved to, or marked urgent on a machine where I have a running task', () => {
  const running = task('r1', { machine: 'CMM', status: 'in_progress', assignee: 'alex' });
  const a = snap({ tasks: [running, task('u2', { machine: 'Atos Q', urgent: true }), task('u3', { machine: 'CMM' })] });
  const b = snap({ tasks: [running,
    task('u1', { machine: 'CMM', jobNumber: '1513', urgent: true, createdAt: at(0), createdBy: 'lead' }),
    task('u2', { machine: 'CMM', urgent: true, movedAt: at(0), movedBy: 'lead' }),
    task('u3', { machine: 'CMM', urgent: true, urgentAt: at(0), urgentBy: 'lead' }),
    task('u4', { machine: 'Atos C', urgent: true, createdAt: at(0) }),
  ] });
  const ev = events(a, b);
  assert.deepEqual(ev.map((e) => e.key).sort(), ['urgent:u1:CMM', 'urgent:u2:CMM', 'urgent:u3:CMM']);
  const u1 = ev.find((e) => e.taskId === 'u1');
  assert.equal(u1.title, 'Urgent job on the CMM');
  assert.equal(u1.body, '1513 · Lever was added to the CMM, where you are running 2238 · Gear');
  assert.match(ev.find((e) => e.taskId === 'u2').body, /was moved to the CMM/);
  // Not urgent work, a machine I'm not running, or something I did myself: nothing.
  const own = snap({ tasks: [running, task('u1', { urgent: true, createdAt: at(0), createdBy: 'alex' })] });
  assert.deepEqual(events(snap({ tasks: [running] }), own), []);
  const paused = { ...running, status: 'paused' };
  assert.deepEqual(events(snap({ tasks: [paused] }), snap({ tasks: [paused, task('u1', { urgent: true, createdAt: at(0) })] })), []);
});

test('admin PC: a machine marked down by someone else, and tasks that become At risk or Late', () => {
  const ctx = { me: 'lead', role: 'admin' };
  const d = { id: 'd1', machine: 'Atos C', from: at(0), to: null, reason: 'Calibration', note: '', by: 'sam', at: at(0) };
  const ev = events(snap({}), snap({ downtime: [d] }), ctx);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].title, 'Atos C is down');
  assert.equal(ev[0].body, 'Calibration, back time not known (marked by Sam)');
  // Marked down by me, planned for later, or seen on a team PC: nothing.
  assert.deepEqual(events(snap({}), snap({ downtime: [{ ...d, by: 'lead' }] }), ctx), []);
  assert.deepEqual(events(snap({}), snap({ downtime: [{ ...d, from: at(120), to: at(180) }] }), ctx), []);
  assert.deepEqual(events(snap({}), snap({ downtime: [d] })), []);

  const t1 = task('t1', { neededBy: '2026-12-03' });
  const t2 = task('t2', { neededBy: '2026-12-01' });
  const risk = (state) => ({ state, neededBy: '2026-12-03', expected: new Date(2026, 11, 4, 9), unknown: false, beyond: false });
  const a = snap({ tasks: [t1, t2] }, new Map([['t2', risk('risk')]]));
  const b = snap({ tasks: [t1, t2] }, new Map([['t1', risk('risk')], ['t2', risk('late')]]));
  const rs = events(a, b, ctx);
  assert.deepEqual(rs.map((e) => e.key).sort(), ['risk:t1:risk', 'risk:t2:late']);
  assert.equal(rs.find((e) => e.taskId === 't1').title, 'At risk: 2238 · Gear');
  assert.match(rs.find((e) => e.taskId === 't1').body, /^CMM · expected Fri 4 Dec, needed Thu 3 Dec$/);
  // Late going back to "at risk" is not news; the risk map not worked out before: no events.
  assert.deepEqual(events(b, snap({ tasks: [t1, t2] }, new Map([['t2', risk('risk')]])), ctx), []);
  assert.deepEqual(events(snap({ tasks: [t1, t2] }, null), b, ctx), []);
  // Team PCs are not told about risk.
  assert.deepEqual(events(a, b, { me: 'alex', role: 'team' }), []);
});

test('review n1 L3: no At risk / Late pop-up just after a change saved on this PC (adding the task, marking the machine down)', () => {
  const ctx = { me: 'lead', role: 'admin' };
  const t1 = task('t1', { neededBy: '2026-12-03' });
  const risk = (state) => ({ state, neededBy: '2026-12-03', expected: new Date(2026, 11, 4, 9), unknown: false, beyond: false });
  const a = snap({ tasks: [t1] }, new Map());
  const b = snap({ tasks: [t1] }, new Map([['t1', risk('risk')]]));
  assert.deepEqual(events(a, b, { ...ctx, ownChangeAt: T0 - 2000 }), [], 'this PC just saved a change');
  assert.equal(events(a, b, { ...ctx, ownChangeAt: T0 - 60000 }).length, 1, 'an older own change does not hide it');
  assert.equal(events(a, b, ctx).length, 1, 'no own change: told as before');
  // Through the notifier: the risk is remembered, so it doesn't pop up later either.
  const n = createNotifier();
  n.update(a, { ...ctx, now: T0 });
  assert.deepEqual(n.update(b, { ...ctx, now: T0, ownChangeAt: T0 - 1000 }), []);
  assert.deepEqual(n.update(b, { ...ctx, now: T0 + 60000 }), []);
});

test('review n1 L4: comments by someone else on a card I added reach me, even when it is assigned to someone else', () => {
  const added = task('t1', { assignee: 'alex', createdBy: 'lead' });
  const theirs = task('t2', { assignee: 'alex', createdBy: 'sam' });
  const a = snap({ tasks: [added, theirs] });
  const b = snap({ tasks: [added, theirs], comments: [
    { id: 'k1', taskId: 't1', by: 'alex', at: at(0), text: 'Fixture B is broken' },
    { id: 'k2', taskId: 't2', by: 'alex', at: at(0), text: 'x' },
    { id: 'k3', taskId: 't1', by: 'lead', at: at(0), text: 'mine' },
  ] });
  const ev = events(a, b, { me: 'lead', role: 'admin' });
  assert.deepEqual(ev.map((e) => e.key), ['comment:k1']);
  assert.equal(ev[0].title, 'New comment from Alex');
});

test('review n1 T3: a team PC is told when a machine holding my jobs goes down, and when my own jobs become At risk or Late', () => {
  const ctx = { me: 'alex', role: 'team' };
  const d = { id: 'd1', machine: 'CMM', from: at(0), to: null, reason: 'Breakdown', note: '', by: 'lead', at: at(0) };
  const mine = [task('t1', { assignee: 'alex' }), task('t2', { assignee: 'alex', status: 'in_progress' }), task('t3', { assignee: 'sam' })];
  const ev = events(snap({ tasks: mine }), snap({ tasks: mine, downtime: [d] }), ctx);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, 'down');
  assert.equal(ev[0].title, 'CMM is down');
  assert.equal(ev[0].body, 'Breakdown, back time not known (marked by Lead) — you have 2 jobs on it');
  assert.equal(ev[0].forUser, 'alex');
  // A machine without my jobs: nothing; Sam (one job there) is told "1 job".
  assert.deepEqual(events(snap({ tasks: mine }), snap({ tasks: mine, downtime: [{ ...d, machine: 'Atos Q' }] }), ctx), []);
  assert.match(events(snap({ tasks: mine }), snap({ tasks: mine, downtime: [d] }), { me: 'sam', role: 'team' })[0].body, /you have 1 job on it$/);
  // Risk: only my own jobs.
  const risk = (state) => ({ state, neededBy: '2026-12-03', expected: new Date(2026, 11, 4, 9), unknown: false, beyond: false });
  const rs = events(snap({ tasks: mine }, new Map()), snap({ tasks: mine }, new Map([['t1', risk('late')], ['t3', risk('risk')]])), ctx);
  assert.deepEqual(rs.map((e) => e.key), ['risk:t1:late']);
  assert.equal(rs[0].title, 'Late: 2238 · Gear');
  assert.equal(rs[0].forUser, 'alex');
});

test('nothing after a restore: everything changed at once', () => {
  const a = snap({ tasks: [task('t1')] });
  const b = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(0) })], settings: { restoredAt: at(0) } });
  assert.deepEqual(events(a, b), []);
});

test('the same event is never shown twice', () => {
  const n = createNotifier();
  const ctx = { me: 'alex', role: 'team', now: T0 };
  const a = snap({ tasks: [task('t1')] });
  const b = snap({ tasks: [task('t1', { assignee: 'alex', assignedBy: 'lead', assignedAt: at(0) })] });
  n.update(a, ctx);
  assert.equal(n.update(b, ctx).length, 1);
  // The task flickers back (another PC's copy came in late) and forward again: still told only once.
  n.update(a, { ...ctx, now: T0 + 60000 });
  assert.deepEqual(n.update(b, { ...ctx, now: T0 + 120000 }), []);
});

test('a burst of the same kind becomes one summary ("3 new comments"), and at most one per 30 seconds', () => {
  const mineT = task('t1', { assignee: 'alex' });
  const mineL = task('l1', { assignee: 'alex', machine: 'Task List', title: 'Order styli' });
  const c = (id, taskId, m = 0) => ({ id, taskId, by: 'lead', at: at(m), text: 'x' });
  const n = createNotifier();
  const ctx = { me: 'alex', role: 'team', now: T0 };
  n.update(snap({ tasks: [mineT, mineL] }), ctx);
  const notes = n.update(snap({ tasks: [mineT, mineL], comments: [c('k1', 't1'), c('k2', 't1'), c('k3', 'l1')] }), ctx);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, '3 new comments on your cards');
  assert.equal(notes[0].body, '2238 · Gear, Order styli');
  assert.equal(notes[0].count, 3);
  // Another comment 10 s later waits (burst limit) …
  const later = snap({ tasks: [mineT, mineL], comments: [c('k1', 't1'), c('k2', 't1'), c('k3', 'l1'), c('k4', 'l1')] });
  assert.deepEqual(n.update(later, { ...ctx, now: T0 + 10000 }), []);
  assert.equal(n.pending, 1);
  // … and comes out on its own once the 30 s are up.
  const out = n.tick({ me: 'alex', now: T0 + BURST_GAP_MS });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'New comment from Lead');
  assert.equal(out[0].taskId, 'l1');
  // Different kinds are not held back by each other.
  const mem = notifyStep(newNotifyMemory(), [
    { key: 'a', kind: 'assigned', taskId: 't1', at: T0, forUser: 'alex', label: 'x', title: 'A', body: '' },
    { key: 'b', kind: 'comment', taskId: 't1', at: T0, forUser: 'alex', label: 'x', title: 'B', body: '' },
  ], { now: T0, me: 'alex' });
  assert.deepEqual(mem.notes.map((x) => x.title), ['A', 'B']);
});

test('held-back events for a person who is no longer signed in are dropped', () => {
  const ev = (key) => ({ key, kind: 'comment', taskId: 't1', at: T0, forUser: 'alex', label: 'x', title: key, body: '' });
  let r = notifyStep(newNotifyMemory(), [ev('k1')], { now: T0, me: 'alex' });
  r = notifyStep(r.mem, [ev('k2')], { now: T0 + 1000, me: 'alex' });
  assert.equal(r.mem.pending.length, 1);
  r = notifyStep(r.mem, [], { now: T0 + BURST_GAP_MS + 1000, me: 'sam' });
  assert.deepEqual(r.notes, []);
  assert.equal(r.mem.pending.length, 0);
});

test('with the real app: actions by the lead reach Alex\'s PC, Alex\'s own actions do not', async () => {
  const store = createMemoryAdapter();
  let t = T0;
  const now = () => new Date(t);
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await admin.ready; await team.ready;
  for (const p of people) await store.setDoc(`people/${p.id}`, { label: p.label, active: true });
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12 } });
  await admin.saveJob({ jobNumber: '1513', partName: 'Lever', cavities: 8, atos: { minPerPart: 3 }, cmm: { minPerPart: 15 } });
  const n = createNotifier();
  const seen = [];
  const check = () => { for (const x of n.update(notifySnapshot(team.state), { me: 'alex', role: 'team', now: t })) seen.push(x.title); };
  check(); // start-up: nothing
  const run = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article', assignee: 'alex' });
  check();
  assert.deepEqual(seen, ['New task for you']);
  await admin.setStatus(run, 'in_progress');
  t += BURST_GAP_MS;
  await admin.addTask({ machine: 'CMM', jobNumber: '1513', parts: 8, reason: 'Re-check', urgent: true });
  check();
  assert.deepEqual(seen.slice(1), ['Urgent job on the CMM']);
  // Alex adds a comment and a Task List item for himself: nothing.
  await team.addComment(run, 'started');
  await team.addTaskListItem({ title: 'Clean probe', assignee: 'alex' });
  check();
  assert.equal(seen.length, 2);
  // The lead comments on Alex's card.
  t += BURST_GAP_MS;
  await admin.addComment(run, 'Customer wants it today');
  check();
  assert.deepEqual(seen.slice(2), ['New comment from Lead']);
  admin.close(); team.close();
});

test('the app records who moved a task, who made it urgent, and when a backup was restored', async () => {
  const store = createMemoryAdapter();
  const now = () => new Date(T0);
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12 } });
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article' });
  await admin.setMachine(id, 'Atos Q');
  await admin.toggleUrgent(id);
  const t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.movedBy, t.movedAt, t.urgentBy, t.urgentAt], ['lead', at(0), 'lead', at(0)]);
  await admin.importSnapshot({ jobs: [], tasks: [], people: [], completions: {}, history: {}, comments: [], reasons: [], settings: {} });
  assert.equal((await store.getDoc('settings/app')).restoredAt, at(0));
  admin.close();
});
