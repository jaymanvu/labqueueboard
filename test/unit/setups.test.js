// 1.6.0: jobs with several setups per machine; one request makes one card per machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, estimateFn } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { progressOf, progressCount, progressWords, setupsTotals, timeLeft } from '../../src/core/estimate.js';
import { UNASSIGNED } from '../../src/core/constants.js';

const clock = (iso = '2026-12-02T09:00:00') => { let t = new Date(iso).getTime(); const f = () => new Date(t); f.advance = (m) => { t += m * 60000; }; return f; };
const CMM = [{ id: 'c1', name: 'Datum A up', minPerPart: 5, setupMin: 20 }, { id: 'c2', name: 'Flipped', minPerPart: 4, setupMin: 15 }, { id: 'c3', name: 'Side bores', minPerPart: 3, setupMin: 10 }];
const ATOS = [{ id: 'a1', name: 'Top', minPerPart: 2, setupMin: 10 }, { id: 'a2', name: 'Bottom', minPerPart: 2, setupMin: 10 }, { id: 'a3', name: 'Side', minPerPart: 1, setupMin: 5 }];
async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const lead = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await Promise.all([lead.ready, alex.ready]);
  // The job's group times are the sums of its setups, so versions before 1.6.0 still see all of them.
  await lead.saveJob({ jobNumber: '6100', partName: 'Housing', cavities: 1, setups: { cmm: CMM, atos: ATOS }, cmm: setupsTotals(CMM), atos: setupsTotals(ATOS) });
  return { store, now, lead, alex };
}
const task = (app, id) => app.state.tasks.find((x) => x.id === id);

test("one request makes one card per machine with ticked setups, linked; each card's time is its setups", async () => {
  const { lead } = await setup();
  const [a, c] = await lead.addRequest({ jobNumber: '6100', parts: 4, reason: 'First article', cards: [{ machine: 'Atos Q', setups: ['a1', 'a2', 'a3'] }, { machine: 'CMM', setups: ['c1', 'c2', 'c3'] }] });
  assert.equal(task(lead, a).machine, 'Atos Q');
  assert.equal(task(lead, c).machine, 'CMM');
  assert.ok(task(lead, a).requestId);
  assert.equal(task(lead, a).requestId, task(lead, c).requestId);
  assert.deepEqual(task(lead, c).setups.map((s) => s.name), ['Datum A up', 'Flipped', 'Side bores']);
  const est = estimateFn(lead.state);
  assert.equal(est(task(lead, c)), (20 + 4 * 5) + (15 + 4 * 4) + (10 + 4 * 3)); // 97
  assert.equal(est(task(lead, a)), (10 + 8) + (10 + 8) + (5 + 4)); // 45
});

test('only some setups: one machine only, with just the ticked setups; none ticked makes no card', async () => {
  const { lead } = await setup();
  const ids = await lead.addRequest({ jobNumber: '6100', parts: 4, reason: 'Re-check', cards: [{ machine: 'Atos Q', setups: [] }, { machine: 'CMM', setups: ['c2'] }] });
  assert.equal(ids.length, 1);
  const t = task(lead, ids[0]);
  assert.deepEqual([t.machine, t.setups.map((s) => s.id), t.requestId ?? null], ['CMM', ['c2'], null], 'a single card is not a request');
  assert.equal(estimateFn(lead.state)(t), 15 + 4 * 4);
  await assert.rejects(() => lead.addRequest({ jobNumber: '6100', parts: 4, reason: 'Re-check', cards: [{ machine: 'CMM', setups: [] }] }), /bad-setups/);
  await assert.rejects(() => lead.addTask({ machine: 'CMM', jobNumber: '6100', parts: 4, reason: 'Re-check', setups: ['zz'] }), /bad-setups/);
  await assert.rejects(() => lead.addTask({ machine: UNASSIGNED, jobNumber: '6100', parts: 4, reason: 'Re-check', setups: ['c1'] }), /bad-setups/);
});

test('the counter counts setups; time left follows; finishing sets them all done and Undo puts the count back', async () => {
  const { lead, alex, now } = await setup();
  const [, c] = await lead.addRequest({ jobNumber: '6100', parts: 4, reason: 'First article', cards: [{ machine: 'Atos Q', setups: ['a1'] }, { machine: 'CMM', setups: ['c1', 'c2', 'c3'] }] });
  await lead.setAssignee(c, 'alex');
  await alex.setOwnStatus(c, 'in_progress');
  assert.deepEqual(progressCount(task(alex, c)), { done: 0, of: 3, unit: 'setups' });
  assert.equal(progressOf(task(alex, c)), null);
  now.advance(40);
  await alex.stepPartsDone(c, 1);
  assert.equal(progressWords(progressOf(task(alex, c))), '1 of 3 setups');
  assert.equal(task(alex, c).setupsDoneBy, 'alex');
  await alex.stepPartsDone(c, 1);
  assert.equal(task(alex, c).setupsDone, 2);
  await alex.setPartsDone(c, 9);
  assert.equal(task(alex, c).setupsDone, 3, 'kept within the setups');
  await alex.setPartsDone(c, 1);
  const left = timeLeft(task(alex, c), estimateFn(alex.state)(task(alex, c)), now());
  assert.ok(left && Number.isFinite(left.minutes));
  await alex.completeOwn(c);
  assert.equal(task(alex, c).setupsDone, 3);
  await alex.undoOwn(c);
  assert.equal(task(alex, c).setupsDone, 1);
});

test('a card with setups moves between the Atos scanners but not to the CMM or to Unassigned', async () => {
  const { lead } = await setup();
  const [a] = await lead.addRequest({ jobNumber: '6100', parts: 2, reason: 'Re-check', cards: [{ machine: 'Atos Q', setups: ['a1', 'a2'] }] });
  await lead.setMachine(a, 'Atos C');
  assert.equal(task(lead, a).machine, 'Atos C');
  await assert.rejects(() => lead.setMachine(a, 'CMM'), /setups-machine/);
  await assert.rejects(() => lead.setMachine(a, UNASSIGNED), /setups-machine/);
});
