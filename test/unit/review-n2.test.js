// User review n2 (lab lead / new admin, and a shared tablet + TV over a day): the logic behind the fixes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actualMinutes, downSpans } from '../../src/core/time.js';
import { timeLeft, queueMinutes, estimateAccuracy } from '../../src/core/estimate.js';
import { toHistoryRecord } from '../../src/core/tasks.js';
import { forecast, labMinutesIn, normalizeHours } from '../../src/core/calendar.js';
import { labStats, machineRow, downLabHoursIn } from '../../src/core/stats.js';
import { detectEvents, notifySnapshot, createNotifier, ownChangeScope } from '../../src/core/notify.js';
import { historyRecords, historySwitchEffect } from '../../src/app/app.js';
import { leftText, STOPPED_WORDS } from '../../src/views/shared.js';
import { shotsWords } from '../../src/views/addTask.js';

const local = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d, h, m = 0) => local(d, h, m).toISOString();
const running = (extra = {}) => ({
  id: 'r', machine: 'CMM', jobNumber: '2238', parts: 8, status: 'in_progress', assignee: 'alex',
  statusLog: [{ status: 'waiting', at: iso(2, 8) }, { status: 'in_progress', at: iso(2, 9) }], ...extra,
});
// CMM down 10:00–11:00 on Wed 2 Dec; the Atos Q down all morning (another machine: never counts for the CMM).
const downtime = [
  { id: 'd1', machine: 'CMM', from: iso(2, 10), to: iso(2, 11), reason: 'Calibration' },
  { id: 'd2', machine: 'Atos Q', from: iso(2, 8), to: iso(2, 12), reason: 'Breakdown' },
];

test('T4: time worked leaves out the machine\'s down time (one helper for time left, History and Stats)', () => {
  const log = running().statusLog;
  assert.equal(actualMinutes(log, iso(2, 12)), 180, 'clock time, as before, when no down time is given');
  assert.equal(actualMinutes(log, iso(2, 12), { downtime, machine: 'CMM' }), 120, 'the CMM hour down is not time worked');
  assert.equal(actualMinutes(log, iso(2, 12), { downtime, machine: 'Atos C' }), 180, 'other machines\' down time does not count');
  // Down while paused is not taken off twice; overlapping entries count once.
  const paused = [...log, { status: 'paused', at: iso(2, 9, 30) }, { status: 'in_progress', at: iso(2, 10, 30) }];
  assert.equal(actualMinutes(paused, iso(2, 12), { downtime, machine: 'CMM' }), 30 + 60);
  const twice = [...downtime, { id: 'd3', machine: 'CMM', from: iso(2, 10, 30), to: iso(2, 11, 30), reason: 'Other' }];
  assert.equal(actualMinutes(log, iso(2, 12), { downtime: twice, machine: 'CMM' }), 180 - 90);
  // Still down with no back time: nothing is worked from when it went down.
  const open = [{ id: 'd4', machine: 'CMM', from: iso(2, 10), to: null, reason: 'Breakdown' }];
  assert.equal(actualMinutes(log, iso(2, 15), { downtime: open, machine: 'CMM' }), 60);
  assert.deepEqual(downSpans(open, 'CMM'), [[Date.parse(iso(2, 10)), Infinity]]);
});

test('T4: while the machine is down a running job is "Stopped — machine down" and is not over by more and more', () => {
  const open = [{ id: 'd4', machine: 'CMM', from: iso(2, 10), to: null, reason: 'Breakdown' }];
  const at1500 = local(2, 15);
  const left = timeLeft(running(), 90, at1500, open);
  assert.equal(left.worked, 60, 'only the hour before it went down');
  assert.equal(left.minutes, 30);
  assert.equal(left.over, 0);
  assert.equal(left.stopped, true);
  assert.equal(leftText(left), `${STOPPED_WORDS} · 30 min left`);
  assert.equal(STOPPED_WORDS, 'Stopped — machine down');
  // Without the down time list nothing changes ("over by" as before).
  const clock = timeLeft(running(), 90, at1500);
  assert.equal(clock.over, 270);
  assert.equal(leftText(clock), 'over by 4 h 30 min');
  assert.equal('stopped' in clock, false);
  // Back up: no longer stopped, and the down hour is still not counted; "over by" reads as before.
  const back = [{ ...open[0], to: iso(2, 11) }];
  const after = timeLeft(running(), 90, local(2, 13), back);
  assert.equal(after.stopped, undefined);
  assert.equal(after.worked, 180);
  assert.equal(leftText(after), 'over by 1 h 30 min');
  // A waiting job is never "stopped"; the queue total uses the same rule.
  assert.equal(timeLeft({ ...running(), status: 'waiting' }, 90, at1500, open).stopped, undefined);
  assert.equal(queueMinutes([running(), { ...running(), id: 'w', status: 'waiting' }], () => 90, at1500, open), 30 + 90);
});

test('T4: History records and the Calendar View forecast use the same time worked', () => {
  const rec = toHistoryRecord(running(), null, { done: true, at: iso(2, 12), by: 'alex' }, 90, [], downtime);
  assert.equal(rec.actualMin, 120);
  assert.equal(toHistoryRecord(running(), null, { done: true, at: iso(2, 12), by: 'alex' }, 90).actualMin, 180, 'no list: clock time');
  // Live finished work (History and Stats before the overnight fold) reads state.downtime.
  const state = {
    tasks: [{ ...running(), status: 'done', doneAt: iso(2, 12), doneBy: 'lead', statusLog: [...running().statusLog, { status: 'done', at: iso(2, 12) }] }],
    completions: {}, jobs: new Map([['2238', { jobNumber: '2238', partName: 'Gear', cmm: { minPerPart: 12 }, estimateFrom: {} }]]),
    history: [], comments: [], downtime,
  };
  assert.equal(historyRecords(state)[0].actualMin, 120);
  const open = [{ id: 'd4', machine: 'CMM', from: iso(2, 10), to: null, reason: 'Breakdown' }];
  const f = forecast({ tasks: [running()], hours: null, now: local(2, 15), estimateOf: () => 90, downtime: open });
  const b = f.machines.CMM.blocks[0];
  assert.equal(b.stopped, true);
  assert.equal(b.over, 0);
  assert.equal(b.minutes, 30);
  assert.equal(leftText(b), `${STOPPED_WORDS} · 30 min left`);
});

test('L5: down time in the lab\'s working hours for the Stats chart (a night is not 16 hours of down time)', () => {
  const hours = normalizeHours(null); // Mon–Fri 8:00 am – 4:30 pm
  assert.equal(labMinutesIn(hours, 'CMM', local(1, 15), local(2, 10)), 90 + 120, 'Tue 3 pm to Wed 10 am: 1.5 h + 2 h');
  assert.equal(labMinutesIn(hours, 'CMM', local(5, 0), local(7, 0)), 0, 'a weekend');
  const closed = normalizeHours({ week: hours.week, changes: [{ id: 'c', from: '2026-12-02', to: '2026-12-02', machines: [], closed: true }] });
  assert.equal(labMinutesIn(closed, 'CMM', local(2, 0), local(3, 0)), 0, 'a closed day');
  const list = [{ id: 'n', machine: 'Atos C', from: iso(1, 15), to: iso(2, 10), reason: 'Breakdown' }];
  const now = local(2, 12);
  assert.equal(downLabHoursIn(list, hours, 'Atos C', local(30 - 30, 0), local(7, 0), now), 3.5);
  const s = labStats({ records: [], downtime: list, hours, now, weeks: 4 });
  assert.equal(s.machines['Atos C'].total.downHours, 19, 'clock hours stay for the table');
  assert.equal(s.machines['Atos C'].total.downLabHours, 3.5);
  assert.equal(s.all.byWeek.at(-1).downLabHours, 3.5);
  assert.equal(machineRow([], 2).downLabHours, 2, 'without lab hours worked out, the row keeps one figure');
});

test('L4 L3: the Job library and Stats measure estimate accuracy the same way; the switch says what it would do', () => {
  const job = { jobNumber: '1513', partName: 'Lever', cavities: 8, partsPerShot: 8, atos: { minPerPart: 3 }, cmm: { minPerPart: 15 }, estimateFrom: {} };
  // Four finished Atos tasks: estimated with older times or by hand, so actual / entered-now (×2.75) and
  // actual / own estimate (+10%) differ.
  const rec = (id, est, act, d) => ({ taskId: id, machine: 'Atos Q', jobNumber: '1513', parts: 8, estimatedMin: est, actualMin: act, finishedAt: iso(d, 12), excluded: false });
  const history = [rec('a', 60, 66, 1), rec('b', 60, 66, 1), rec('c', 60, 66, 1), rec('d', 60, 66, 1)];
  const acc = estimateAccuracy(history);
  assert.equal(Math.round(acc.medianPct), 10);
  assert.equal(machineRow(history).medianPct, acc.medianPct, 'Stats gives the same figure');
  const waiting = { id: 'w', machine: 'Atos Q', jobNumber: '1513', parts: 8, status: 'waiting', statusLog: [] };
  const state = { jobs: new Map([['1513', job]]), tasks: [waiting, { ...waiting, id: 'w2', machine: 'Atos C' }, { ...waiting, id: 'o', estimateOverrideMin: 10 }], completions: {}, history, comments: [], downtime: [] };
  const e = historySwitchEffect(state, '1513', 'atos');
  assert.equal(e.n, 4);
  assert.equal(e.ratio, 66 / 24);
  assert.equal(Math.round(e.accuracy.medianPct), 10);
  assert.equal(e.change['Atos Q'], 66 - 24, 'the hand-set estimate does not change');
  assert.equal(e.change['Atos C'], 66 - 24);
  assert.equal(e.suggestMinPerPart, 8.3);
});

test('L8: the shots line never says "0.5 shots"', () => {
  assert.equal(shotsWords(32, 16), '= 2 shots at 16 per shot');
  assert.equal(shotsWords(16, 16), '= 1 shot at 16 per shot');
  assert.equal(shotsWords(8, 16), '8 of 16 cavities (1 shot)');
  assert.equal(shotsWords(20, 16), '= 1 shot and 4 parts at 16 per shot');
});

// ---- pop-ups (T5, T6) ----
const T0 = Date.parse('2026-12-02T10:00:00Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();
const people = [{ id: 'lead', label: 'Lead' }, { id: 'alex', label: 'Alex' }, { id: 'sam', label: 'Sam' }];
const jobs = new Map([['2238', { jobNumber: '2238', partName: 'Gear' }]]);
const snap = (over, risks = null) => notifySnapshot({ tasks: [], comments: [], downtime: [], completions: {}, people, jobs, settings: {}, ...over }, risks);
const task = (id, extra = {}) => ({ id, machine: 'CMM', jobNumber: '2238', parts: 4, status: 'waiting', assignee: null, createdAt: at(-60), createdBy: 'lead', statusLog: [], ...extra });
const risk = { state: 'risk', neededBy: '2026-12-03', expected: new Date(2026, 11, 4, 9), unknown: false, beyond: false };

test('T5: a risk is skipped only when this PC changed that task or its machine just before', () => {
  const r1 = task('r1', { assignee: 'alex', status: 'in_progress', machine: 'Atos Q' });
  const t2 = task('t2', { assignee: 'alex', neededBy: '2026-12-03' });
  const a = snap({ tasks: [r1, t2] }, new Map());
  const b = snap({ tasks: [r1, t2] }, new Map([['t2', risk]]));
  const ctx = { me: 'alex', role: 'team', now: T0 };
  // Alex tapped +1 on his running Atos Q job 4 s before the lead's Needed by made his CMM job At risk: still told.
  const plusOne = { at: T0 - 4000, ...ownChangeScope('update', 'tasks/r1', { partsDone: 3, partsDoneAt: at(0), partsDoneBy: 'alex' }, { tasks: [r1, t2] }) };
  assert.deepEqual(plusOne.machines, [], 'parts done move no other job');
  assert.equal(detectEvents(a, b, { ...ctx, ownChanges: [plusOne] }).length, 1);
  // The PC's own change to that task, or to its machine's queue or down time, still hides it.
  const own = { at: T0 - 4000, ...ownChangeScope('update', 'tasks/t2', { neededBy: '2026-12-03' }, { tasks: [r1, t2] }) };
  assert.deepEqual(detectEvents(a, b, { ...ctx, ownChanges: [own] }), []);
  const moved = { at: T0 - 4000, ...ownChangeScope('update', 'tasks/x', { rank: 0.5 }, { tasks: [r1, t2, task('x')] }) };
  assert.deepEqual(moved.machines, ['CMM']);
  assert.deepEqual(detectEvents(a, b, { ...ctx, ownChanges: [moved] }), []);
  const down = ownChangeScope('update', 'settings/downtime', { list: [{ id: 'n', machine: 'CMM', from: at(0), to: null }] }, { tasks: [], downtimeDoc: { list: [] } });
  assert.deepEqual(down.machines, ['CMM']);
  assert.deepEqual(detectEvents(a, b, { ...ctx, ownChanges: [{ at: T0 - 1000, ...down }] }), []);
  assert.equal(detectEvents(a, b, { ...ctx, ownChanges: [{ at: T0 - 1000, ...down, machines: ['Atos C'] }] }).length, 1);
  assert.equal(detectEvents(a, b, { ...ctx, ownChanges: [{ ...own, at: T0 - 60000 }] }).length, 1, 'an older own change hides nothing');
  assert.equal(ownChangeScope('set', 'settings/hours', {}, {}).all, true);
  assert.equal(ownChangeScope('set', 'comments/k1', { text: 'x' }, {}), null);
  assert.equal(ownChangeScope('update', 'seen/alex', {}, {}), null);
  // A completion entry: those tasks and their machine.
  assert.deepEqual(ownChangeScope('update', 'completions/alex', { tasks: { r1: at(0) } }, { tasks: [r1] }), { tasks: ['r1'], machines: ['Atos Q'], all: false });
});

test('T6: what happened while nobody (or someone else) was signed in is told when the person picks their name', () => {
  const n = createNotifier();
  const t1 = task('t1', { assignee: 'sam' });
  const s0 = snap({ tasks: [t1] });
  assert.deepEqual(n.update(s0, { me: null, role: 'team', now: T0 }), []);
  // Nobody signed in: a comment on Sam's card and the CMM marked down with Sam's job on it.
  const c = { id: 'k1', taskId: 't1', by: 'lead', at: at(2), text: 'x' };
  const downE = { id: 'd1', machine: 'CMM', from: at(3), to: null, reason: 'Breakdown', note: '', by: 'lead', at: at(3) };
  const s1 = snap({ tasks: [t1], comments: [c], downtime: [downE] });
  assert.deepEqual(n.update(s1, { me: null, role: 'team', now: T0 + 4 * 60000 }), []);
  // Sam picks his name 5 minutes later: both are told now (as one each).
  const notes = n.update(s1, { me: 'sam', role: 'team', now: T0 + 5 * 60000 });
  assert.deepEqual(notes.map((x) => x.kind).sort(), ['comment', 'down']);
  assert.ok(notes.every((x) => x.forUser === 'sam'));
  // Not twice.
  assert.deepEqual(n.update(s1, { me: 'sam', role: 'team', now: T0 + 6 * 60000 }), []);
  // Alex after Sam: a comment on Alex's card made while Sam was signed in reaches Alex when he picks his name.
  const l1 = task('l1', { machine: 'Task List', title: 'Order styli', assignee: 'alex' });
  const s2 = snap({ tasks: [t1, l1], comments: [c], downtime: [downE] });
  n.update(s2, { me: 'sam', role: 'team', now: T0 + 7 * 60000 });
  const c2 = { id: 'k2', taskId: 'l1', by: 'lead', at: at(8), text: 'y' };
  const s3 = snap({ tasks: [t1, l1], comments: [c, c2], downtime: [downE] });
  assert.deepEqual(n.update(s3, { me: 'sam', role: 'team', now: T0 + 8 * 60000 }), [], 'not Sam\'s card');
  const forAlex = n.update(s3, { me: 'alex', role: 'team', now: T0 + 9 * 60000 });
  assert.deepEqual(forAlex.map((x) => [x.kind, x.forUser]), [['comment', 'alex']]);
  // Older than 10 minutes: never.
  const m = createNotifier();
  m.update(s0, { me: null, role: 'team', now: T0 });
  m.update(s1, { me: null, role: 'team', now: T0 + 4 * 60000 });
  assert.deepEqual(m.update(s1, { me: 'sam', role: 'team', now: T0 + 30 * 60000 }), []);
});
