// User review n1: small pure helpers behind the fixes (local-only links, Stats week labels, planned down time soon).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalOnlyPath } from '../../src/core/links.js';
import { axisLabelIndexes, csvForStats, labStats } from '../../src/core/stats.js';
import { downSoon } from '../../src/core/downtime.js';

test('L6: links on this PC\'s own drive or user folders are local-only; shared drives and servers are not', () => {
  for (const p of ['C:\\Users\\alex\\Desktop\\report.pdf', 'c:/temp/x.pdf', 'C:\\', 'D:\\Users\\sam\\Documents\\a.pdf', '\\\\localhost\\c$\\x.pdf']) assert.equal(isLocalOnlyPath(p), true, p);
  for (const p of ['S:\\Jobs\\2238\\GOM report.pdf', '\\\\server\\share\\2238', 'S:\\Users list\\a.pdf', 'M:\\Engineering\\Metrology']) assert.equal(isLocalOnlyPath(p), false, p);
});

test('L8: chart week labels are thinned so they never collide, counted back from the last week', () => {
  const step = (n) => 580 / n;
  assert.deepEqual([...axisLabelIndexes(4, step(4))].sort((a, b) => a - b), [0, 1, 2, 3]);
  const twelve = [...axisLabelIndexes(12, step(12))].sort((a, b) => a - b);
  assert.deepEqual(twelve, [1, 3, 5, 7, 9, 11]);
  const all26 = [...axisLabelIndexes(26, step(26))].sort((a, b) => a - b);
  assert.ok(all26.includes(25), 'the last week is always labelled');
  for (let i = 1; i < all26.length; i++) assert.ok((all26[i] - all26[i - 1]) * step(26) >= 72);
});

test('L9: the CSV says what + means in the median difference', () => {
  const s = labStats({ records: [], now: new Date('2026-12-02T10:42:00'), weeks: 4 });
  const csv = csvForStats(s);
  assert.match(csv.split('\r\n')[0], /Median difference from estimate \(%; \+ = took longer than estimated\)/);
  assert.match(csv, /\+ means the job took longer than estimated/);
});

test('T7: planned down time in the next few days, soonest first; not later ones, not past or current ones', () => {
  const now = new Date('2026-12-02T10:42:00');
  const e = (id, from, to, machine = 'CMM') => ({ id, machine, from, to, reason: 'Maintenance', note: '', by: 'lead', at: '2026-12-01T08:00:00Z' });
  const list = [e('late', '2026-12-05T08:00:00', '2026-12-05T12:00:00'), e('soon', '2026-12-03T13:00:00', '2026-12-03T16:00:00'),
    e('far', '2026-12-20T08:00:00', '2026-12-20T12:00:00'), e('now', '2026-12-02T08:00:00', null), e('other', '2026-12-03T08:00:00', '2026-12-03T09:00:00', 'Atos Q')];
  assert.deepEqual(downSoon(list, 'CMM', now).map((x) => x.id), ['soon', 'late']);
});
