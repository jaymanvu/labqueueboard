// 1.8.0: where a bar dragged on the Calendar lands in its machine's line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landingInLane } from '../../src/views/calDrag.js';

const t = (id, status = 'waiting', urgent = false) => ({ id, status, urgent });
const queue = [t('run', 'in_progress'), t('hold', 'paused'), t('u1', 'waiting', true), t('u2', 'waiting', true), t('a'), t('b'), t('c')];
const bars = queue.map((x, i) => ({ id: x.id, mid: 50 + i * 100 }));
const by = (id) => queue.find((x) => x.id === id);

test('a bar lands before the first waiting bar to the right of the pointer, or at the end', () => {
  assert.equal(landingInLane(by('c'), queue, bars, 460), 'b');
  assert.equal(landingInLane(by('a'), queue, bars, 560), 'c');
  assert.equal(landingInLane(by('a'), queue, bars, 9999), null);
});
test('running, paused and urgent jobs are never passed; an urgent job stays among the urgent ones', () => {
  assert.equal(landingInLane(by('c'), queue, bars, 0), 'a', 'first among the ordinary waiting jobs');
  assert.equal(landingInLane(by('u2'), queue, bars, 0), 'u1');
  assert.equal(landingInLane(by('u1'), queue, bars, 9999), 'a', 'last of the urgent ones, before the ordinary ones');
});
test('with only some bars on show, after the last one means right behind it, not the end of the line', () => {
  assert.equal(landingInLane(by('b'), queue, bars.filter((x) => ['a', 'b'].includes(x.id)), 9999), 'c');
  assert.equal(landingInLane(by('c'), queue, bars.filter((x) => ['a', 'c'].includes(x.id)), 9999), 'b');
});
