import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMinutes, fmtClock, fmtHhmm, fmtHour } from '../../src/core/format.js';
import { MACHINES, HISTORY_WINDOW, HISTORY_MIN, DEFAULT_REASONS, STATUS_LABEL } from '../../src/core/constants.js';

test('fmtMinutes', () => {
  assert.equal(fmtMinutes(24), '24 min');
  assert.equal(fmtMinutes(60), '1 h');
  assert.equal(fmtMinutes(116), '1 h 56 min');
  assert.equal(fmtMinutes(null), '—');
});

test('fmtClock gives the local time on the 12-hour clock (r2 #33: one format across the app)', () => {
  assert.equal(fmtClock(new Date(2026, 11, 2, 9, 5)), '9:05 am');
  assert.equal(fmtClock(new Date(2026, 11, 2, 0, 5)), '12:05 am');
  assert.equal(fmtClock(new Date(2026, 11, 2, 12, 0)), '12:00 pm');
  assert.equal(fmtClock(new Date(2026, 11, 2, 16, 30)), '4:30 pm');
});

test('fmtHhmm and fmtHour: stored times and the hour scale on the same clock', () => {
  assert.equal(fmtHhmm('08:00'), '8:00 am');
  assert.equal(fmtHhmm('16:30'), '4:30 pm');
  assert.equal(fmtHhmm(''), '');
  assert.deepEqual([8, 12, 15, 0].map(fmtHour), ['8 am', '12 pm', '3 pm', '12 am']);
});

test('constants match the spec', () => {
  assert.deepEqual(MACHINES, ['Atos Q', 'Atos C', 'CMM']);
  assert.equal(HISTORY_WINDOW, 10);
  assert.equal(HISTORY_MIN, 3);
  assert.deepEqual(DEFAULT_REASONS, ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check']);
  assert.equal(STATUS_LABEL.in_progress, 'In progress');
});
