import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDone, toHistoryRecord } from '../../src/core/tasks.js';
import { job2238 } from '../fixtures/jobs.js';

const alexId = 'user-alex';
const samId = 'user-sam';
const at = '2026-12-02T10:20:00Z';
const taskAlex = { id: 't1', machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: alexId, status: 'in_progress' };

test('a completion counts only from the current assignee', () => {
  assert.deepEqual(isDone(taskAlex, { [alexId]: { t1: at } }), { done: true, at, by: alexId });
  assert.equal(isDone(taskAlex, { [samId]: { t1: at } }).done, false);
  assert.equal(isDone({ ...taskAlex, assignee: samId }, { [alexId]: { t1: at } }).done, false);
  assert.equal(isDone({ ...taskAlex, assignee: null }, { [alexId]: { t1: at } }).done, false);
});

test('an admin-set Done counts', () => {
  assert.deepEqual(isDone({ ...taskAlex, status: 'done', doneAt: at, doneBy: 'lead' }, {}), { done: true, at, by: 'lead' });
});

test('toHistoryRecord fills estimate and actual time', () => {
  const task = { ...taskAlex, statusLog: [{ status: 'in_progress', at: '2026-12-02T10:00:00Z' }] };
  const r = toHistoryRecord(task, job2238, { done: true, at, by: alexId }, 24);
  assert.deepEqual(r, {
    taskId: 't1', title: null, description: '', dueDate: null, createdAt: null, createdBy: null, repeat: null, dueLog: [], descriptionConflicts: [], comments: [],
    machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', reasonOther: null, neededBy: null, requestedBy: '', // n3 L2: records keep Needed by for the CSV
    assignee: alexId, startedAt: '2026-12-02T10:00:00Z', finishedAt: at, doneBy: alexId, estimatedMin: 24, actualMin: 20, excluded: false,
  });
});

test('a never-started task is recorded without actual time and excluded', () => {
  const r = toHistoryRecord({ ...taskAlex, statusLog: [{ status: 'waiting', at: '2026-12-02T08:00:00Z' }] }, job2238, { done: true, at, by: alexId }, 24);
  assert.equal(r.actualMin, null);
  assert.equal(r.excluded, true);
});
