// User review n3 (edge cases and accessibility; the lab lead over a month): the logic behind the fixes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actualMinutes, withCheckFlag, needsCheck } from '../../src/core/time.js';
import { timeLeft, queueMinutes } from '../../src/core/estimate.js';
import { toHistoryRecord } from '../../src/core/tasks.js';
import { forecast, normalizeHours } from '../../src/core/calendar.js';
import { labStats, machineRow } from '../../src/core/stats.js';
import { csvForHistory, localDateTime } from '../../src/core/backup.js';
import { createApp, historyRecords, historySwitchEffect } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { foldFinished } from '../../src/app/fold.js';
import { leftText } from '../../src/views/shared.js';

const local = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d, h, m = 0) => local(d, h, m).toISOString();
const hours = normalizeHours(null); // Mon–Fri 8:00 am – 4:30 pm
// Started Fri 4 Dec 4:15 pm and left In progress over the weekend.
const friday = (extra = {}) => ({
  id: 'f', machine: 'CMM', jobNumber: '2238', parts: 4, status: 'in_progress', assignee: 'alex',
  statusLog: [{ status: 'waiting', at: iso(4, 8) }, { status: 'in_progress', at: iso(4, 16, 15) }], ...extra,
});

test('E3 L1: time worked counts only the machine\'s lab working hours (nights and weekends are not worked)', () => {
  const log = friday().statusLog;
  // Fri 4:15–4:30 pm (15 min) + Mon 8:00–9:00 am (60 min).
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'CMM', hours }), 75);
  assert.equal(actualMinutes(log, iso(7, 9)), 64 * 60 + 45, 'without the hours it is clock time, as before');
  // A schedule change (working Saturday 9–1 on the CMM) counts, the same rule as the forecast.
  const sat = normalizeHours({ week: hours.week, changes: [{ id: 's', from: '2026-12-05', machines: ['CMM'], start: '09:00', end: '13:00' }] });
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'CMM', hours: sat }), 75 + 240);
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'Atos Q', hours: sat }), 75, 'only the machines the change is for');
  // Down time is still left out inside the working hours.
  const downtime = [{ id: 'd', machine: 'CMM', from: iso(7, 8, 30), to: iso(7, 8, 45), reason: 'Calibration' }];
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'CMM', hours, downtime }), 60);
});

test('E3 L1: a machine set to "Runs unattended (count all hours)" counts every hour, still not down time', () => {
  const un = normalizeHours({ week: hours.week, changes: [], unattended: { CMM: true } });
  assert.deepEqual(un.unattended, { 'Atos Q': false, 'Atos C': false, CMM: true });
  assert.deepEqual(normalizeHours(null).unattended, { 'Atos Q': false, 'Atos C': false, CMM: false });
  const log = friday().statusLog;
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'CMM', hours: un }), 64 * 60 + 45);
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'Atos C', hours: un }), 75, 'other machines keep lab hours');
  const downtime = [{ id: 'd', machine: 'CMM', from: iso(5, 0), to: iso(6, 0), reason: 'Maintenance' }];
  assert.equal(actualMinutes(log, iso(7, 9), { machine: 'CMM', hours: un, downtime }), 64 * 60 + 45 - 24 * 60);
});

test('E3 L1: Monday morning a job started Friday afternoon is not "over by 63 h" (time left, queue, forecast)', () => {
  const now = local(7, 9);
  const left = timeLeft(friday(), 60, now, [], hours);
  assert.equal(left.worked, 75);
  assert.equal(left.over, 15);
  assert.equal(leftText(left), 'over by 15 min');
  assert.equal(queueMinutes([friday(), { ...friday(), id: 'w', status: 'waiting' }], () => 90, now, [], hours), 15 + 90);
  const f = forecast({ tasks: [friday()], hours, now, estimateOf: () => 90, downtime: [] });
  assert.equal(f.machines.CMM.blocks[0].minutes, 15, 'the calendar uses the same time worked');
});

test('E3 L1: History records use lab hours; more than 3× the estimate is flagged "check" and not counted until the admin counts it', () => {
  const done = { done: true, at: iso(7, 9), by: 'alex' };
  const ok = toHistoryRecord(friday(), null, done, 60, [], [], hours);
  assert.equal(ok.actualMin, 75);
  assert.equal(ok.excluded, false);
  assert.equal(ok.flagged, undefined);
  const big = toHistoryRecord(friday(), null, done, 20, [], [], hours);
  assert.equal(big.flagged, true);
  assert.equal(big.excluded, true, '75 min against 20 min estimate: over 3×');
  assert.equal(toHistoryRecord(friday({ countFlagged: true }), null, done, 20, [], [], hours).excluded, false, 'the admin counted it');
  assert.equal(needsCheck({ actualMin: 60, estimatedMin: 20 }), false, 'exactly 3× is fine');
  // Records folded before this rule: flagged on reading, unless the admin counted them.
  const old = { taskId: 'o', machine: 'CMM', actualMin: 16 * 60, estimatedMin: 40, excluded: false };
  assert.equal(withCheckFlag(old).excluded, true);
  assert.equal(withCheckFlag(old).flagged, true);
  assert.equal(withCheckFlag({ ...old, countFlagged: true }).excluded, false);
  assert.equal(withCheckFlag({ ...old, actualMin: 50 }).flagged, undefined);
});

test('E3 L1: Stats leave a flagged record out of measured hours and accuracy; jobs and parts still count', () => {
  const rec = (extra) => ({ taskId: `r${Math.random()}`, machine: 'CMM', jobNumber: '2238', parts: 4, finishedAt: iso(2, 12), estimatedMin: 60, actualMin: 60, excluded: false, ...extra });
  const r = machineRow([rec({}), withCheckFlag(rec({ actualMin: 757 * 60 }))]);
  assert.equal(r.jobs, 2);
  assert.equal(r.parts, 8);
  assert.equal(r.hours, 1);
  assert.equal(r.compared, 1);
  assert.equal(r.medianPct, 0);
  const counted = machineRow([rec({}), withCheckFlag(rec({ actualMin: 240, countFlagged: true }))]);
  assert.equal(counted.hours, 5, 'once counted, its hours are in');
  const s = labStats({ records: [withCheckFlag(rec({ actualMin: 757 * 60 }))], now: local(2, 13), weeks: 4 });
  assert.equal(s.machines.CMM.total.hours, 0);
});

test('E3 L1: the app reads lab hours for live History, the fold and the Job library; admin sets "Runs unattended"', async () => {
  const store = createMemoryAdapter();
  let t = local(7, 9).getTime();
  const now = () => new Date(t);
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, cmm: { minPerPart: 15 } });
  const { id: _id, ...fri } = friday();
  await store.setDoc('tasks/f', { ...fri, status: 'done', doneAt: iso(7, 9), doneBy: 'lead', statusLog: [...friday().statusLog, { status: 'done', at: iso(7, 9) }], createdAt: iso(4, 8) });
  const live = historyRecords(admin.state)[0];
  assert.equal(live.actualMin, 75);
  assert.equal(live.excluded, false);
  // A team PC can't change it; the admin can, and it is stored with the hours.
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  await assert.rejects(() => team.setUnattended('CMM', true), /not-allowed/);
  await admin.setUnattended('CMM', true);
  assert.equal((await store.getDoc('settings/hours')).unattended.CMM, true);
  assert.equal(admin.state.hours.unattended.CMM, true);
  assert.equal(historyRecords(admin.state)[0].actualMin, 64 * 60 + 45);
  assert.equal(historyRecords(admin.state)[0].flagged, true, 'now over 3× its 60 min estimate');
  assert.equal(historyRecords(admin.state)[0].excluded, true);
  // "Count it" on a live record.
  await admin.setTaskExcluded('f', false);
  assert.equal(historyRecords(admin.state)[0].excluded, false);
  await admin.setUnattended('CMM', false);
  assert.ok(historySwitchEffect(admin.state, '2238', 'cmm'));
  // The fold writes the lab-hours time.
  t = local(8, 9).getTime();
  await foldFinished(admin, store, 'pc1', { now: now() });
  const rec = admin.state.history.find((r) => r.taskId === 'f');
  assert.equal(rec.actualMin, 75);
  // Counting / not counting a folded record keeps the admin's choice for a flagged one.
  await admin.setExcluded(rec.weekId, 'f', true);
  assert.equal(admin.state.history.find((r) => r.taskId === 'f').excluded, true);
  await admin.setExcluded(rec.weekId, 'f', false);
  assert.equal(admin.state.history.find((r) => r.taskId === 'f').excluded, false);
});

test('L2: History CSV has local date and time columns, Added on, Started, Needed by and Requested by', () => {
  const at = new Date(2026, 11, 2, 21, 5); // evening work stays on its own day
  assert.deepEqual(localDateTime(at.toISOString()), ['2026-12-02', '21:05']);
  assert.deepEqual(localDateTime(null), ['', '']);
  const jobs = new Map([['2238', { partName: 'Gear' }]]);
  const csv = csvForHistory([{
    finishedAt: at.toISOString(), createdAt: new Date(2026, 11, 1, 8, 0).toISOString(), startedAt: new Date(2026, 11, 2, 9, 30).toISOString(),
    jobNumber: '2238', machine: 'CMM', parts: 4, reason: 'First article', doneBy: 'alex', estimatedMin: 60, actualMin: 70, excluded: false,
    neededBy: '2026-12-04', requestedBy: 'Production',
  }, {
    finishedAt: at.toISOString(), title: 'Calibrate gauge', jobNumber: '0000', machine: 'Task List', dueDate: '2026-12-01', excluded: true, actualMin: null,
  }], jobs, () => 'Alex');
  const [head, row, item] = csv.trim().split('\r\n');
  assert.equal(head, 'Finished date,Finished time,Title,Added on date,Added on time,Started date,Started time,Due,Needed by,Requested by,Job,Part,Machine,Parts,Reason,Done by,Estimated min,Actual min,Counted');
  assert.equal(row, '2026-12-02,21:05,,2026-12-01,08:00,2026-12-02,09:30,,2026-12-04,Production,2238,Gear,CMM,4,First article,Alex,60,70,yes');
  assert.match(item, /^2026-12-02,21:05,Calibrate gauge,,,,,2026-12-01,,,0000,,Task List,,,,,,$/);
  assert.equal(toHistoryRecord({ ...friday(), neededBy: '2026-12-09', requestedBy: 'QA' }, null, { done: true, at: iso(7, 9) }, 60).neededBy, '2026-12-09');
});

test('L3: This month, Last month and chosen dates for Stats and History; Stats weeks are cut to the period', async () => {
  const { periodRange, periodWeeks } = await import('../../src/core/stats.js');
  const now = new Date(2026, 11, 10, 9);
  const m = periodRange('this-month', now);
  assert.equal(m.label, 'December 2026');
  assert.equal(m.from.getTime(), new Date(2026, 11, 1).getTime());
  assert.equal(m.to.getTime(), new Date(2027, 0, 1).getTime());
  assert.equal(periodRange('last-month', now).label, 'November 2026');
  const c = periodRange('custom', now, '2026-11-03', '2026-11-05');
  assert.equal(c.to.getTime(), new Date(2026, 10, 6).getTime(), 'the last day is included');
  assert.equal(periodRange('custom', now, '2026-11-05', '2026-11-03'), null);
  assert.equal(periodRange('custom', now, '', ''), null);
  const ws = periodWeeks(m);
  assert.equal(ws[0].start.getTime(), m.from.getTime(), 'Tue 1 Dec: the first week starts on the 1st');
  assert.equal(ws.at(-1).end.getTime(), m.to.getTime());
  const rec = (finishedAt) => ({ taskId: `r${Math.random()}`, machine: 'CMM', jobNumber: '2238', parts: 1, finishedAt, estimatedMin: 10, actualMin: 10, excluded: false });
  const s = labStats({ records: [rec(new Date(2026, 10, 30, 12).toISOString()), rec(new Date(2026, 11, 1, 12).toISOString())], now, range: m });
  assert.equal(s.machines.CMM.total.jobs, 1, 'only December');
});

test('L5: the restore confirm says what happens to lab hours, down time and people not in the backup', async () => {
  const { restoreChanges } = await import('../../src/core/backup.js');
  const now = new Date(2026, 11, 2, 10);
  const state = {
    hoursDoc: { week: {}, changes: [{ id: 'c', from: '2026-12-24', closed: true }] },
    downtimeDoc: { list: [{ id: 'd', machine: 'CMM', from: '2026-12-10T08:00:00', to: '2026-12-10T12:00:00' }] },
    people: [{ id: 'alex', label: 'Alex' }, { id: 'kim', label: 'Kim' }],
  };
  const lines = restoreChanges({ people: [{ id: 'alex' }], downtime: { list: [] } }, state, now);
  assert.match(lines[0], /Lab hours: kept as they are now \(the backup has none\)/);
  assert.match(lines[1], /Machine down time: the backup's list replaces the current one \(1 current or planned down time now, 0 in the backup — the rest is removed\)/);
  assert.match(lines[2], /Not in the backup, so removed: Kim/);
  assert.match(restoreChanges({ people: [], hours: { changes: [] } }, state, now)[0], /replace the current ones \(1 schedule change coming up now, 0 in the backup\)/);
});

test('L6: removing a person can send machine jobs and Task List items to different people', async () => {
  const store = createMemoryAdapter();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: () => local(2, 10) });
  await admin.ready;
  for (const [id, label] of [['alex', 'Alex'], ['sam', 'Sam'], ['jo', 'Jo']]) await admin.addPerson({ userId: id, label });
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, cmm: { minPerPart: 12 } });
  const job = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article', assignee: 'alex' });
  const item = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  assert.deepEqual(admin.openWorkSplit('alex'), { jobs: 1, items: 1 });
  await admin.removePerson('alex', { reassignTo: 'sam', itemsTo: 'jo' });
  assert.equal(admin.state.tasks.find((t) => t.id === job).assignee, 'sam');
  assert.equal(admin.state.tasks.find((t) => t.id === item).assignee, 'jo');
});

test('L7: a repeating item due on a day the lab is closed moves to the working day before; the schedule does not drift', async () => {
  const { workingDayFor, labOpenOn } = await import('../../src/core/hours.js');
  assert.equal(labOpenOn(hours, '2026-12-06'), false, 'Sunday');
  assert.equal(workingDayFor(hours, '2026-12-06'), '2026-12-04', 'Sunday → Friday');
  const xmas = normalizeHours({ week: hours.week, changes: [{ id: 'x', from: '2026-12-24', to: '2026-12-25', machines: [], closed: true }] });
  assert.equal(workingDayFor(xmas, '2026-12-25'), '2026-12-23');
  assert.equal(workingDayFor(hours, '2026-12-06', '2026-12-05'), '2026-12-07', 'never before the day it was completed: the next working day');
  const store = createMemoryAdapter();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: () => local(2, 10) });
  await admin.ready;
  const id = await admin.addTaskListItem({ title: 'Weekly check', dueDate: '2026-11-29', repeat: { every: 1, unit: 'weeks', from: 'due' } });
  await admin.setStatus(id, 'done');
  const next = admin.state.tasks.find((t) => t.id === `${id}-r2`);
  assert.equal(next.dueDate, '2026-12-04', 'Sun 6 Dec is closed: Friday');
  assert.equal(next.scheduledDue, '2026-12-06');
  await admin.setStatus(next.id, 'done');
  assert.equal(admin.state.tasks.find((t) => t.id === `${id}-r3`).scheduledDue, '2026-12-13', 'still Sundays, not Fridays');
});

test('E6: a finished repeating item whose next item was not saved gets it from the housekeeping (and before the fold)', async () => {
  const { ensureNextRepeats } = await import('../../src/app/fold.js');
  const store = createMemoryAdapter();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: () => local(2, 10) });
  await admin.ready;
  await admin.addPerson({ userId: 'alex', label: 'Alex' });
  const id = await admin.addTaskListItem({ title: 'Calibrate', assignee: 'alex', repeat: { every: 7, unit: 'days', from: 'completion' } });
  // The completion is saved, the next item is not (the folder dropped out just then).
  await store.updateDoc('completions/alex', { tasks: { [id]: iso(2, 10) } }).catch(() => store.setDoc('completions/alex', { tasks: { [id]: iso(2, 10) } }));
  assert.equal(admin.state.tasks.some((t) => t.id === `${id}-r2`), false);
  assert.equal(await ensureNextRepeats(admin), 1);
  assert.equal(admin.state.tasks.find((t) => t.id === `${id}-r2`).dueDate, '2026-12-09');
  assert.equal(await ensureNextRepeats(admin), 0, 'never twice');
  // The fold makes it too, if it is still missing then.
  await store.deleteDoc(`tasks/${id}-r2`);
  await foldFinished(admin, store, 'pc1', { now: local(3, 9) });
  assert.ok(await store.getDoc(`tasks/${id}-r2`));
});

test('L4 L8: History lists everyone by name with "(left)"; Task List rows say when they were due and done', async () => {
  const { historyPeople, itemDoneText } = await import('../../src/views/history.js');
  const state = { people: [{ id: 'z', label: 'Zoe' }, { id: 'a', label: 'Alex', active: false }, { id: 'k', label: 'kim' }] };
  assert.deepEqual(historyPeople(state).map((p) => p.label), ['Alex (left)', 'kim', 'Zoe']);
  const at = (d) => new Date(2026, 11, d, 15).toISOString();
  assert.equal(itemDoneText({ dueDate: '2026-12-18', finishedAt: at(21) }), 'Due 18 Dec · done 21 Dec (3 days late)');
  assert.equal(itemDoneText({ dueDate: '2026-12-18', finishedAt: at(17) }), 'Due 18 Dec · done 17 Dec (in time)');
  assert.equal(itemDoneText({ dueDate: null, finishedAt: at(1) }), 'Done 1 Dec');
});

test('E12 E4: save errors are said in plain words, never as an internal code', async () => {
  const { saveErrorWords } = await import('../../src/views/shared.js');
  assert.match(saveErrorWords({ code: 'folder-unavailable' }), /data folder can't be reached\. Nothing was changed/);
  assert.doesNotMatch(saveErrorWords({ code: 'folder-unavailable' }), /folder-unavailable/);
});
