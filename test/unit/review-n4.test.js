// User review n4 (final round): the History CSV's Done by, down-lane counts, Job library note, History differences,
// one month-name format, notifications per person on a shared PC and At risk + Late told once, the TV's paused day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvForHistory } from '../../src/core/backup.js';
import { fmtDay } from '../../src/core/format.js';
import { notifySnapshot, createNotifier, notifyStep, newNotifyMemory } from '../../src/core/notify.js';
import { shortDate, dateLabel } from '../../src/views/shared.js';
import { downLaneWords } from '../../src/views/calendar.js';
import { histText } from '../../src/views/jobs.js';
import { diffText } from '../../src/views/history.js';
import { pausedSince } from '../../src/views/tv.js';

const names = { alex: 'Alex', lead: 'Lead', sam: 'Sam' };

test('L1: the History CSV\'s Done by names whose work it was, and who marked it done for them', () => {
  const rec = (over) => ({ finishedAt: '2026-12-02T10:00:00Z', jobNumber: '2238', machine: 'CMM', parts: 4, reason: 'First article', estimatedMin: 60, actualMin: 70, excluded: false, ...over });
  const csv = csvForHistory([
    rec({ assignee: 'alex', doneBy: 'lead' }),
    rec({ assignee: 'alex', doneBy: 'alex' }),
    rec({ assignee: null, doneBy: 'sam' }),
  ], new Map(), (id) => names[id]);
  const cells = csv.trim().split('\r\n').slice(1).map((l) => l.split(',')[15]);
  assert.deepEqual(cells, ['Alex (marked done by Lead)', 'Alex', 'Sam']);
});

test('L3: a down machine\'s calendar lane counts its jobs as the board and the TV do', () => {
  const tasks = [{ status: 'in_progress' }, ...Array.from({ length: 25 }, () => ({ status: 'waiting' }))];
  assert.equal(downLaneWords(tasks, { risk: 1 }), '1 running · 25 waiting · 1 at risk');
  assert.equal(downLaneWords([{ status: 'in_progress' }, { status: 'waiting' }], { onlyMine: true, risk: 1, late: 2 }), 'Yours: 1 running · 1 waiting · 1 at risk · 2 late');
});

test('L5: the Job library says the entered time has changed when History and the tasks\' own estimates disagree a lot', () => {
  const stats = { n: 6 };
  assert.equal(histText(stats, { ratio: 5.29, accuracy: { compared: 6, medianPct: 5 } }), '+5% vs their estimates · 6 tasks (your entered time has changed since)');
  assert.equal(histText(stats, { ratio: 1.1, accuracy: { compared: 6, medianPct: 5 } }), '+5% vs their estimates · 6 tasks');
  assert.equal(histText(stats, { ratio: 0.5, accuracy: { compared: 6, medianPct: 20 } }), '+20% vs their estimates · 6 tasks (your entered time has changed since)');
});

test('L6: the History difference reads in h and min', () => {
  assert.equal(diffText(6712), '+111 h 52 min');
  assert.equal(diffText(-12), '−12 min');
  assert.equal(diffText(60), '+1 h');
});

test('L8: one month-name format everywhere ("Sep", never "Sept")', () => {
  assert.equal(fmtDay(new Date(2026, 8, 21)), '21 Sep');
  assert.equal(fmtDay(new Date(2026, 8, 22), { weekday: true }), 'Tue 22 Sep');
  assert.equal(fmtDay(new Date(2026, 8, 22), { year: true }), '22 Sep 2026');
  assert.equal(shortDate('2026-09-22'), '22 Sep');
  assert.equal(dateLabel('2027-09-22', new Date(2026, 11, 2)), '22 Sep 2027');
});

const T0 = Date.parse('2026-12-02T10:00:00Z');
const iso = (min) => new Date(T0 + min * 60000).toISOString();
const jobs = new Map([['2238', { jobNumber: '2238', partName: 'Gear' }]]);
const people = [{ id: 'lead', label: 'Lead' }, { id: 'alex', label: 'Alex' }, { id: 'sam', label: 'Sam' }];
const board = (over = {}) => notifySnapshot({ tasks: [], comments: [], downtime: [], completions: {}, people, jobs, settings: {}, ...over });

test('T1: on a shared PC a machine marked down is told to each person with jobs on it, not only the first one', () => {
  const tasks = [
    { id: 't1', machine: 'CMM', jobNumber: '2238', parts: 4, status: 'waiting', assignee: 'alex', createdAt: iso(-60), createdBy: 'lead', statusLog: [] },
    { id: 't2', machine: 'CMM', jobNumber: '2238', parts: 4, status: 'waiting', assignee: 'sam', createdAt: iso(-60), createdBy: 'lead', statusLog: [] },
  ];
  const down = { id: 'd1', machine: 'CMM', from: iso(-1), to: null, reason: 'Breakdown', note: '', by: 'lead', at: iso(-1) };
  const n = createNotifier();
  n.update(board({ tasks }), { me: 'alex', role: 'team', now: T0 - 120000 });
  const alex = n.update(board({ tasks, downtime: [down] }), { me: 'alex', role: 'team', now: T0 });
  assert.equal(alex.length, 1);
  assert.equal(alex[0].title, 'CMM is down');
  // Alex walks away; Sam picks their name a few minutes later.
  const sam = n.update(board({ tasks, downtime: [down] }), { me: 'sam', role: 'team', now: T0 + 3 * 60000 });
  assert.equal(sam.length, 1, 'Sam is told too');
  assert.equal(sam[0].forUser, 'sam');
  // Still only once per person.
  assert.deepEqual(n.update(board({ tasks, downtime: [down] }), { me: 'sam', role: 'team', now: T0 + 4 * 60000 }), []);
});

test('L7: a job that is At risk and Late in the same check is told once, as Late', () => {
  const ev = (state) => ({ key: `risk:t1:${state}`, kind: 'risk', state, taskId: 't1', at: T0, forUser: null, label: '2894 · Bracket', title: `${state === 'late' ? 'Late' : 'At risk'}: 2894 · Bracket`, body: '' });
  const r = notifyStep(newNotifyMemory(), [ev('risk'), ev('late')], { now: T0, me: 'lead' });
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].title, 'Late: 2894 · Bracket');
  assert.equal(r.notes[0].count, 1);
  // Held back and joined later: still once.
  const first = notifyStep(newNotifyMemory(), [{ ...ev('risk'), taskId: 't9', key: 'risk:t9:risk' }], { now: T0, me: 'lead' });
  const later = notifyStep(first.mem, [ev('risk')], { now: T0 + 1000, me: 'lead' });
  const joined = notifyStep(later.mem, [ev('late')], { now: T0 + 40000, me: 'lead' });
  assert.equal(joined.notes.length, 1);
  assert.equal(joined.notes[0].title, 'Late: 2894 · Bracket');
});

test('T2: the TV says the day a job was paused when it isn\'t today', () => {
  const now = new Date(2026, 11, 9, 10, 0);
  assert.equal(pausedSince(new Date(2026, 11, 9, 9, 15), now), '9:15 am');
  assert.equal(pausedSince(new Date(2026, 11, 7, 9, 15), now), 'Mon 7 Dec, 9:15 am');
});
