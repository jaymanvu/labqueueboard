import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actualMinutes, isoWeekId } from '../../src/core/time.js';

const at = (hhmm) => `2026-12-02T${hhmm}:00Z`;

test('actualMinutes sums in-progress spans and skips paused time', () => {
  const log = [
    { status: 'waiting', at: at('08:00') },
    { status: 'in_progress', at: at('09:00') },
    { status: 'paused', at: at('09:30') },
    { status: 'in_progress', at: at('10:00') },
  ];
  assert.equal(actualMinutes(log, at('10:20')), 50);
});

test('actualMinutes is null when the task never ran', () => {
  assert.equal(actualMinutes([{ status: 'waiting', at: at('08:00') }], at('10:00')), null);
  assert.equal(actualMinutes(undefined, at('10:00')), null);
});

test('actualMinutes tolerates an out-of-order log', () => {
  const log = [
    { status: 'paused', at: at('09:30') },
    { status: 'in_progress', at: at('09:00') },
  ];
  assert.equal(actualMinutes(log, at('10:00')), 30);
});

test('isoWeekId', () => {
  assert.equal(isoWeekId(new Date('2026-12-02T12:00:00Z')), '2026-W49');
  assert.equal(isoWeekId(new Date('2027-01-01T12:00:00Z')), '2026-W53');
  assert.equal(isoWeekId(new Date('2026-01-01T12:00:00Z')), '2026-W01');
});
