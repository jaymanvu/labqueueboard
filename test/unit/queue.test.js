import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderQueue, backlogMinutes, rankAtEnd, rankForMove, canMove } from '../../src/core/tasks.js';

const t = (id, jobNumber, status, rank, extra = {}) => ({ id, jobNumber, machine: 'Atos Q', status, rank, ...extra });
const atosQ = [
  t('d', '4410', 'waiting', 4),
  t('c', '3071', 'waiting', 3),
  t('b', '1513', 'waiting', 2, { urgent: true }),
  t('a', '2238', 'in_progress', 1),
  t('x', '2894', 'done', 0),
  t('y', '2894', 'waiting', 0, { machine: 'CMM' }),
];
const minutes = { a: 24, b: 48, c: 20, d: 64, x: 20, y: 95 };
const est = (task) => minutes[task.id];
const jobs = (list) => list.map((x) => x.jobNumber);

test('orderQueue: running, paused, then urgent waiting, then by rank', () => {
  assert.deepEqual(jobs(orderQueue(atosQ, 'Atos Q')), ['2238', '1513', '3071', '4410']);
  const withPaused = [...atosQ, t('p', '9999', 'paused', 9)];
  assert.deepEqual(jobs(orderQueue(withPaused, 'Atos Q')), ['2238', '9999', '1513', '3071', '4410']);
});

test('marking 4410 urgent puts it right after 1513', () => {
  const list = atosQ.map((x) => (x.id === 'd' ? { ...x, urgent: true } : x));
  assert.deepEqual(jobs(orderQueue(list, 'Atos Q')), ['2238', '1513', '4410', '3071']);
});

test('backlogMinutes sums running, paused and waiting; nulls count 0', () => {
  assert.equal(backlogMinutes(atosQ, 'Atos Q', est), 156);
  assert.equal(backlogMinutes([...atosQ, t('n', '4410', 'waiting', 5)], 'Atos Q', (x) => (x.id === 'n' ? null : est(x))), 156);
});

test('rankAtEnd puts a new task last in its urgency group', () => {
  const urgentNew = t('u', '7777', 'waiting', rankAtEnd(atosQ, 'Atos Q', true), { urgent: true });
  assert.deepEqual(jobs(orderQueue([...atosQ, urgentNew], 'Atos Q')), ['2238', '1513', '7777', '3071', '4410']);
  const plainNew = t('n', '8888', 'waiting', rankAtEnd(atosQ, 'Atos Q', false));
  assert.deepEqual(jobs(orderQueue([...atosQ, plainNew], 'Atos Q')).at(-1), '8888');
  assert.equal(rankAtEnd([], 'CMM', false), 1);
});

test('rankForMove swaps with the neighbour inside the same urgency group', () => {
  assert.equal(rankForMove(atosQ, 'Atos Q', 'c', -1), null); // top of the non-urgent group
  assert.equal(rankForMove(atosQ, 'Atos Q', 'b', 1), null);  // only urgent task
  assert.equal(rankForMove(atosQ, 'Atos Q', 'd', 1), null);  // bottom
  const r = rankForMove(atosQ, 'Atos Q', 'c', 1);
  const moved = atosQ.map((x) => (x.id === 'c' ? { ...x, rank: r } : x));
  assert.deepEqual(jobs(orderQueue(moved, 'Atos Q')), ['2238', '1513', '4410', '3071']);
  const r2 = rankForMove(moved, 'Atos Q', 'c', -1);
  const back = moved.map((x) => (x.id === 'c' ? { ...x, rank: r2 } : x));
  assert.deepEqual(jobs(orderQueue(back, 'Atos Q')), ['2238', '1513', '3071', '4410']);
});

import { rankBefore } from '../../src/core/tasks.js';

test('rankBefore drops a waiting task just above another in the same urgency group', () => {
  const r = rankBefore(atosQ, 'Atos Q', 'd', 'c');
  const moved = atosQ.map((x) => (x.id === 'd' ? { ...x, rank: r } : x));
  assert.deepEqual(jobs(orderQueue(moved, 'Atos Q')), ['2238', '1513', '4410', '3071']);
  assert.equal(rankBefore(atosQ, 'Atos Q', 'd', 'b'), null); // different urgency group
  assert.equal(rankBefore(atosQ, 'Atos Q', 'd', 'a'), null); // running task
  assert.equal(rankBefore(atosQ, 'Atos Q', 'd', 'd'), null);
});

test('canMove: the arrows are off at either end of an urgency group and for running tasks (#7)', () => {
  assert.equal(canMove(atosQ, 'Atos Q', 'b', -1), false); // first urgent task
  assert.equal(canMove(atosQ, 'Atos Q', 'b', 1), false);  // can't go below into the non-urgent ones
  assert.equal(canMove(atosQ, 'Atos Q', 'c', -1), false); // can't pass the urgent task above
  assert.equal(canMove(atosQ, 'Atos Q', 'c', 1), true);
  assert.equal(canMove(atosQ, 'Atos Q', 'd', -1), true);
  assert.equal(canMove(atosQ, 'Atos Q', 'd', 1), false);  // last
  assert.equal(canMove(atosQ, 'Atos Q', 'a', 1), false);  // in progress
});
