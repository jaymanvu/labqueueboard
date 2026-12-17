// Lab stats (src/core/stats.js): per machine and per week, Task List, down time, CSV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labStats, statWeeks, weekStart, machineRow, taskListRow, downHoursIn, csvForStats, spanText, pctText, shareText } from '../../src/core/stats.js';
import { toHistoryRecord } from '../../src/core/tasks.js';

// Local times. Wed 2 Dec 2026; its week starts Mon 30 Nov.
const local = (m, d, h = 0, min = 0) => new Date(2026, m - 1, d, h, min);
const iso = (m, d, h = 0, min = 0) => local(m, d, h, min).toISOString();
const NOW = local(12, 2, 12);
const rec = (machine, finished, extra = {}) => ({ taskId: `r${Math.random()}`, machine, jobNumber: '2238', parts: 4, finishedAt: finished, estimatedMin: 60, actualMin: 60, excluded: false, ...extra });

test('weeks run Monday to Monday and end with this week', () => {
  assert.deepEqual(weekStart(NOW), local(11, 30));
  const ws = statWeeks(NOW, 4);
  assert.deepEqual(ws.map((w) => w.id), ['2026-W46', '2026-W47', '2026-W48', '2026-W49']);
  assert.deepEqual(ws[0].start, local(11, 9));
  assert.deepEqual(ws[3].end, local(12, 7));
  assert.equal(ws[3].label, '30 Nov');
  assert.equal(statWeeks(NOW, 12).length, 12);
  assert.equal(statWeeks(NOW, 26)[0].label, '8 Jun');
});

test('jobs, parts and measured hours per machine and week', () => {
  const records = [
    rec('CMM', iso(12, 1, 10), { parts: 8, actualMin: 90 }),
    rec('CMM', iso(12, 2, 9), { parts: 4, actualMin: 30 }),
    rec('CMM', iso(11, 25, 9), { parts: 2, actualMin: 60 }),
    rec('Atos Q', iso(11, 30, 8), { parts: 16, actualMin: 45 }),
    rec('CMM', iso(10, 1, 9)), // before the range
    rec('Task List', iso(12, 1, 9), { actualMin: null }),
  ];
  const s = labStats({ records, now: NOW, weeks: 4 });
  const cmm = s.machines.CMM;
  assert.deepEqual(cmm.byWeek.map((r) => r.jobs), [0, 0, 1, 2]);
  assert.deepEqual(cmm.byWeek.map((r) => r.parts), [0, 0, 2, 12]);
  assert.equal(cmm.byWeek[3].hours, 2);
  assert.equal(cmm.total.jobs, 3);
  assert.equal(cmm.total.hours, 3);
  assert.equal(s.machines['Atos Q'].total.parts, 16);
  assert.equal(s.machines['Atos C'].total.jobs, 0);
  assert.equal(s.all.total.jobs, 4, 'Task List items are not machine jobs');
  assert.deepEqual(s.all.byWeek.map((r) => r.jobs), [0, 0, 1, 3]);
  assert.equal(s.taskList.total.done, 1);
});

test('average wait from added to started and from added to finished; records without times are left out', () => {
  const r = machineRow([
    rec('CMM', iso(12, 2, 12), { createdAt: iso(12, 1, 8), startedAt: iso(12, 1, 10) }), // wait 2 h, flow 28 h
    rec('CMM', iso(12, 2, 12), { createdAt: iso(12, 2, 8), startedAt: iso(12, 2, 12) }), // wait 4 h, flow 4 h
    rec('CMM', iso(12, 2, 12)), // older record: no times
  ]);
  assert.equal(r.avgWaitH, 3);
  assert.equal(r.waitN, 2);
  assert.equal(r.avgFlowH, 16);
  assert.equal(r.jobs, 3);
  assert.equal(machineRow([]).avgWaitH, null);
});

test('estimate accuracy: median % difference and share within ±20%; excluded records count for throughput only', () => {
  const r = machineRow([
    rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 110 }), // +10
    rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 150 }), // +50
    rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 80 }), // −20 (counts as within)
    rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 300, excluded: true }),
    rec('CMM', iso(12, 1), { estimatedMin: null, actualMin: 40 }),
  ]);
  assert.equal(r.compared, 3);
  assert.equal(r.medianPct, 10);
  assert.equal(r.withinShare, 2 / 3);
  assert.equal(r.excluded, 1);
  assert.equal(r.jobs, 5, 'the excluded job still counts as completed');
  assert.equal(r.hours, (110 + 150 + 80 + 300 + 40) / 60, 'and its hours count');
  const even = machineRow([rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 90 }), rec('CMM', iso(12, 1), { estimatedMin: 100, actualMin: 130 })]);
  assert.equal(even.medianPct, 10);
  assert.equal(machineRow([rec('CMM', iso(12, 1), { excluded: true })]).medianPct, null);
});

test('down time hours per week, clipped to the week and to now', () => {
  const list = [
    { id: 'd1', machine: 'CMM', from: iso(11, 29, 20), to: iso(11, 30, 2), reason: 'Breakdown' }, // 4 h in W48, 2 h in W49
    { id: 'd2', machine: 'CMM', from: iso(12, 2, 9), to: null, reason: 'Calibration' }, // still down: 3 h up to noon
    { id: 'd3', machine: 'CMM', from: iso(12, 3, 8), to: iso(12, 3, 12), reason: 'Maintenance' }, // planned ahead: not yet
    { id: 'd4', machine: 'Atos C', from: iso(12, 1, 8), to: iso(12, 1, 9), reason: 'Maintenance' },
  ];
  assert.equal(downHoursIn(list, 'CMM', local(11, 23), local(11, 30), NOW), 4);
  assert.equal(downHoursIn(list, 'CMM', local(11, 30), local(12, 7), NOW), 5);
  const s = labStats({ records: [], downtime: list, now: NOW, weeks: 4 });
  assert.deepEqual(s.machines.CMM.byWeek.map((r) => r.downHours), [0, 0, 4, 5]);
  assert.equal(s.machines.CMM.total.downHours, 9);
  assert.equal(s.all.total.downHours, 10);
});

test('Task List: items completed, overdue at completion, average days late', () => {
  const tl = (finished, dueDate) => rec('Task List', finished, { dueDate, actualMin: null, excluded: true });
  const r = taskListRow([
    tl(iso(12, 2, 9), '2026-12-02'), // on the day: in time
    tl(iso(12, 2, 9), '2026-11-29'), // 3 days late
    tl(iso(12, 1, 23, 30), '2026-11-30'), // 1 day late (local date)
    tl(iso(12, 1, 9), null),
  ]);
  assert.deepEqual(r, { done: 4, withDue: 3, overdue: 2, avgDaysLate: 2 });
  assert.deepEqual(taskListRow([]), { done: 0, withDue: 0, overdue: 0, avgDaysLate: null });
});

test('history records now keep when the task was first started', () => {
  const r = toHistoryRecord({ id: 't1', machine: 'CMM', jobNumber: '2238', parts: 4, createdAt: iso(12, 1, 8), statusLog: [
    { status: 'waiting', at: iso(12, 1, 8) }, { status: 'in_progress', at: iso(12, 1, 11) }, { status: 'paused', at: iso(12, 1, 12) }, { status: 'in_progress', at: iso(12, 1, 13) },
  ] }, null, { done: true, at: iso(12, 1, 14) }, 60);
  assert.equal(r.startedAt, iso(12, 1, 11));
  const item = toHistoryRecord({ id: 'l1', machine: 'Task List', title: 'x', statusLog: [] }, null, { done: true, at: iso(12, 1, 14) }, null);
  assert.equal(item.startedAt, null);
});

test('CSV: a row per machine per week, totals, the Task List and the footnote', () => {
  const s = labStats({ records: [rec('CMM', iso(12, 1, 10), { parts: 8, actualMin: 90, estimatedMin: 60 }), rec('Task List', iso(12, 1, 9), { dueDate: '2026-11-28' })], now: NOW, weeks: 4 });
  const csv = csvForStats(s);
  const lines = csv.trim().split('\r\n');
  assert.match(lines[0], /^Week starting,Week,Machine,Jobs completed,Parts measured,Measured hours/);
  assert.ok(lines.includes('2026-11-30,2026-W49,CMM,1,8,1.5,,,1,50,0,0,0'), csv);
  // n3 L3: the Total rows leave "Week starting" blank (it holds dates only) and say Total in the Week column.
  assert.ok(lines.includes(',Total,CMM,1,8,1.5,,,1,50,0,0,0'));
  assert.ok(lines.includes(',Total,All machines,1,8,1.5,,,1,50,0,0,0'));
  assert.ok(lines.includes('2026-11-30,2026-W49,Task List,1,1,1,3'));
  assert.match(csv, /not counted/);
  assert.equal(lines.filter((l) => /,CMM,/.test(l)).length, 5);
  // n2 L5: down time in clock hours and in lab working hours, each labelled.
  assert.match(lines[0], /,"Down time, clock hours \(h\)",Down time in lab working hours \(h\)$/);
});

test('numbers in words', () => {
  assert.equal(spanText(null), '—');
  assert.equal(spanText(5.54), '5.5 h');
  assert.equal(spanText(72), '3 days');
  assert.equal(pctText(12.4), '+12%');
  assert.equal(pctText(-5), '−5%');
  assert.equal(pctText(0.2), '0%');
  assert.equal(shareText(2 / 3), '67%');
});
