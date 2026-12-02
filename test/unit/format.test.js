import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMinutes, fmtClock } from '../../src/core/format.js';
import { MACHINES, HISTORY_WINDOW, HISTORY_MIN, DEFAULT_REASONS, STATUS_LABEL } from '../../src/core/constants.js';

test('fmtMinutes', () => {
  assert.equal(fmtMinutes(24), '24 min');
  assert.equal(fmtMinutes(60), '1 h');
  assert.equal(fmtMinutes(116), '1 h 56 min');
  assert.equal(fmtMinutes(null), '—');
});

test('fmtClock gives local HH:MM', () => {
  assert.equal(fmtClock(new Date(2026, 11, 2, 9, 5)), '09:05');
});

test('constants match the spec', () => {
  assert.deepEqual(MACHINES, ['Atos Q', 'Atos C', 'CMM']);
  assert.equal(HISTORY_WINDOW, 10);
  assert.equal(HISTORY_MIN, 3);
  assert.deepEqual(DEFAULT_REASONS, ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check']);
  assert.equal(STATUS_LABEL.in_progress, 'In progress');
});
