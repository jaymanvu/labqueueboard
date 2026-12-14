// Clarity review round 1: "New" only for recent news (B8), the drawer's risk line (A3), estimate words (A5),
// big overruns (A7 / B7). The shared time-left rule (B1) is covered in features.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, NEW_FOR_MS } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { riskWords } from '../../src/views/cardDetail.js';
import { bigOver } from '../../src/views/shared.js';
import { timeLeft } from '../../src/core/estimate.js';

function clock(start = '2026-12-08T09:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  return now;
}
async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  return { now, admin, team };
}

test('B8: a card given to me or commented on is New for two days; older news is not New (first use, after a holiday)', async () => {
  const { now, admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  assert.equal(team.isUnread(id), true, 'just given to me');
  now.advance(NEW_FOR_MS + 60000);
  assert.equal(team.isUnread(id), false, 'given three days ago and never opened: not New any more');
  await admin.addComment(id, 'Any update?');
  assert.equal(team.isUnread(id), true, 'a fresh comment is New');
  await team.markSeen(id);
  assert.equal(team.isUnread(id), false, 'opened');
  now.advance(60000);
  await admin.addComment(id, 'Thanks');
  now.advance(NEW_FOR_MS + 60000);
  assert.equal(team.isUnread(id), false, 'a comment from three days ago is not New');
  // Reassigned to me (after I opened it) by someone else, recently: New.
  await admin.setAssignee(id, null);
  await admin.setAssignee(id, 'alex');
  assert.equal(team.isUnread(id), true);
});

test('A3: the drawer says Late / At risk on its own line, without repeating the Needed by date', () => {
  const expected = new Date(2026, 11, 15, 10, 0);
  assert.equal(riskWords({ state: 'risk', neededBy: '2026-12-03', expected, unknown: false, beyond: false }), 'At risk: expected Tue 15 Dec');
  assert.equal(riskWords({ state: 'late', neededBy: '2026-12-01', expected, unknown: false, beyond: false }), 'Late: expected Tue 15 Dec');
  assert.equal(riskWords({ state: 'risk', neededBy: '2026-12-03', expected: null, unknown: true, beyond: false }), 'At risk: finish unknown while the machine is down');
  assert.equal(riskWords({ state: 'late', neededBy: '2026-12-01', expected: null, unknown: false, beyond: false }), 'Late');
});

test('A7 B7: a running job more than half again over its estimate is a big overrun', () => {
  const at = (h, m) => new Date(2026, 11, 2, h, m).toISOString();
  const t = { machine: 'CMM', status: 'in_progress', parts: 2, statusLog: [{ status: 'in_progress', at: at(9, 0) }] };
  const now = new Date(2026, 11, 2, 10, 0);
  assert.equal(bigOver(timeLeft(t, 39, now), 39), true, '60 min on a 39 min estimate');
  assert.equal(bigOver(timeLeft(t, 40, now), 40), false, 'exactly 1.5x is not yet');
  assert.equal(bigOver(timeLeft({ ...t, status: 'paused' }, 10, now), 10), false, 'paused work is not running over');
});
