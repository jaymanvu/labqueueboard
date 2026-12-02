import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enteredMinutes, historyStats, estimateFor } from '../../src/core/estimate.js';
import { job2238, job4410NoCmm, cmmRecords, historyRecord } from '../fixtures/jobs.js';

test('enteredMinutes = setup + parts x min per part', () => {
  assert.equal(enteredMinutes(job2238, 'CMM', 8), 116);
  assert.equal(enteredMinutes(job2238, 'Atos C', 8), 24);
  assert.equal(enteredMinutes({ ...job2238, atosC: { minPerPart: 4 } }, 'Atos C', 8), 32);
  assert.equal(enteredMinutes(job4410NoCmm, 'CMM', 8), null);
});

test('historyStats: median ratio of counted tasks for that job and group', () => {
  const s = historyStats(cmmRecords, '2238', 'cmm', job2238);
  assert.equal(s.n, 4);
  assert.ok(Math.abs(s.ratio - 1.1765) < 0.001, `ratio ${s.ratio}`);
});

test('historyStats ignores excluded, untimed, other jobs and other groups', () => {
  const recs = [
    ...cmmRecords,
    historyRecord('x1', 4, 500, '2026-12-02T08:00:00Z', { excluded: true }),
    historyRecord('x2', 4, null, '2026-12-02T08:00:00Z'),
    historyRecord('x3', 4, 10, '2026-12-02T08:00:00Z', { jobNumber: '1513' }),
    historyRecord('x4', 4, 10, '2026-12-02T08:00:00Z', { machine: 'Atos Q' }),
  ];
  assert.equal(historyStats(recs, '2238', 'cmm', job2238).n, 4);
});

test('historyStats uses only the newest 10', () => {
  const recs = [];
  for (let i = 0; i < 10; i++) recs.push(historyRecord(`n${i}`, 4, 68, `2026-11-${String(10 + i).padStart(2, '0')}T09:00:00Z`));
  recs.push(historyRecord('old', 4, 680, '2026-01-01T09:00:00Z'));
  const s = historyStats(recs, '2238', 'cmm', job2238);
  assert.equal(s.n, 10);
  assert.equal(s.ratio, 1);
});

test('estimateFor uses history only when switched on and at least 3 tasks', () => {
  const s = historyStats(cmmRecords, '2238', 'cmm', job2238);
  const task = { jobNumber: '2238', machine: 'CMM', parts: 4 };
  const jobHist = { ...job2238, estimateFrom: { cmm: 'history' } };
  assert.deepEqual(estimateFor(task, job2238, s), { minutes: 68, source: 'entered' });
  assert.deepEqual(estimateFor(task, jobHist, s), { minutes: 80, source: 'history' });
  assert.deepEqual(estimateFor(task, jobHist, { n: 2, ratio: 1.5 }), { minutes: 68, source: 'entered' });
});

test('estimateFor: a per-task override wins', () => {
  const task = { jobNumber: '2238', machine: 'CMM', parts: 4, estimateOverrideMin: 90 };
  assert.deepEqual(estimateFor(task, job2238, { n: 0, ratio: null }), { minutes: 90, source: 'override' });
});

test('estimateFor with no time for the machine gives null', () => {
  const task = { jobNumber: '4410', machine: 'CMM', parts: 4 };
  assert.deepEqual(estimateFor(task, job4410NoCmm, { n: 0, ratio: null }), { minutes: null, source: 'entered' });
});
