import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJobNumber, parseQuantity, groupFor, jobNeeds } from '../../src/core/jobs.js';
import { job2238, job4410NoCmm } from '../fixtures/jobs.js';

test('normalizeJobNumber trims and keeps the text as typed', () => {
  assert.equal(normalizeJobNumber(' 2238 '), '2238');
  assert.equal(normalizeJobNumber('02238'), '02238');
  assert.equal(normalizeJobNumber('2238A'), '2238A');
  assert.equal(normalizeJobNumber('   '), null);
  assert.equal(normalizeJobNumber(undefined), null);
});

test('parseQuantity converts shots and rejects bad input', () => {
  assert.deepEqual(parseQuantity('8', 'parts', 4), { parts: 8 });
  assert.deepEqual(parseQuantity(' 2 ', 'shots', 4), { parts: 8 });
  for (const bad of ['', '0', '-3', '2.5', 'abc']) {
    assert.ok(parseQuantity(bad, 'parts', 4).error, `expected error for "${bad}"`);
  }
  assert.ok(parseQuantity('2', 'shots', null).error);
  assert.ok(parseQuantity('2', 'shots', 0).error);
});

test('groupFor: Atos C shares atos unless the job has its own Atos C time', () => {
  assert.equal(groupFor('Atos Q', job2238), 'atos');
  assert.equal(groupFor('Atos C', job2238), 'atos');
  assert.equal(groupFor('Atos C', { ...job2238, atosC: { minPerPart: 4 } }), 'atosC');
  assert.equal(groupFor('CMM', job2238), 'cmm');
});

test('jobNeeds', () => {
  assert.equal(jobNeeds(undefined, 'CMM'), 'new');
  assert.equal(jobNeeds(job4410NoCmm, 'CMM'), 'missing-time');
  assert.equal(jobNeeds(job4410NoCmm, 'Atos C'), 'ok');
  assert.equal(jobNeeds(job2238, 'CMM'), 'ok');
});

import { jobDocId } from '../../src/core/jobs.js';

test('jobDocId makes any job number a safe, distinct document id', () => {
  assert.equal(jobDocId('2238'), '2238');
  assert.equal(jobDocId('02238'), '02238');
  assert.equal(jobDocId('2238/1'), '2238~2F1');
  assert.equal(jobDocId('2238 A'), '2238~20A');
  assert.equal(jobDocId('.'), '~2E');
  assert.notEqual(jobDocId('a~20'), jobDocId('a '));
});
