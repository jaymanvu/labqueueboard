// Round-2 team view and TV fixes: finished cards below open ones, one style for hours, overdue jobs named on the TV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitDone } from '../../src/core/cards.js';
import { hours, hoursLeft, ordinal } from '../../src/views/shared.js';
import { lateJobWhere, lateJobsText } from '../../src/views/tv.js';

const cards = [{ id: 'a', done: true }, { id: 'b', done: false }, { id: 'c', done: true }, { id: 'd', done: false }];
const opts = (placed) => ({ isDone: (x) => x.done, idOf: (x) => x.id, placed });
const ids = ({ open, done }) => ({ open: open.map((x) => x.id), done: done.map((x) => x.id) });

test('r2 #13 splitDone: finished cards go after the open ones, each group in the order given', () => {
  assert.deepEqual(ids(splitDone(cards, opts({}))), { open: ['b', 'd'], done: ['a', 'c'] });
  assert.deepEqual(ids(splitDone(cards, opts(undefined))), { open: ['b', 'd'], done: ['a', 'c'] });
});

test('r2 #13 splitDone: a card tapped since the name was picked stays in the group it was tapped in', () => {
  // a was just finished in the open list; d was just undone in the Done list: neither moves under the finger.
  assert.deepEqual(ids(splitDone(cards, opts({ a: 'open', d: 'done' }))), { open: ['a', 'b'], done: ['c', 'd'] });
});

test('r2 #25 hours: minutes and hours like the cards under 10 h, whole hours for long queues', () => {
  assert.equal(hours(0), '0 min');
  assert.equal(hours(45), '45 min');
  assert.equal(hours(155), '2 h 35 min');
  assert.equal(hours(120), '2 h');
  assert.equal(hours(599), '9 h 59 min');
  // Clarity round 2 (C2B9): whole hours from 10 h up, so no screen mixes "31.9 h" with "1 h 48 min" (were '10.0 h', '31.9 h').
  assert.equal(hours(600), '10 h');
  assert.equal(hours(1914), '32 h');
  assert.equal(hoursLeft(132), '2 h 12 min left');
});

test('ordinal: places in line', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 19, 21, 22, 23, 101, 111].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '19th', '21st', '22nd', '23rd', '101st', '111th']);
});

test('r2 #18 the TV header names where each overdue job is, two by name and then a count', () => {
  // Clarity round 1 (B6): shorter, so it reads across the lab: "3071 Housing — CMM, 19th" (was "3071 · Housing (CMM, 19th in line)").
  const state = { jobs: new Map([['3071', { partName: 'Housing' }]]) };
  assert.equal(lateJobWhere(state, { jobNumber: '3071', status: 'waiting' }, 'CMM', 18), '3071 Housing — CMM, 19th');
  assert.equal(lateJobWhere(state, { jobNumber: '3071', status: 'in_progress' }, 'Atos Q', -1), '3071 Housing — Atos Q, running');
  assert.equal(lateJobWhere(state, { jobNumber: '3071', status: 'paused' }, 'Atos C', -1), '3071 Housing — Atos C, paused');
  assert.equal(lateJobsText([]), '');
  assert.equal(lateJobsText(['A — CMM, 2nd']), 'A — CMM, 2nd');
  assert.equal(lateJobsText(['A', 'B']), 'A · B');
  assert.equal(lateJobsText(['A', 'B', 'C', 'D']), 'A · B · +2 more');
});
