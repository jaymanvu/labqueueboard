// 1.16.0: "Other" tasks — machine work that isn't a parts job, with a typed time and an MSC number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, estimateFn, historyRecords, statsFor } from '../../src/app/app.js';
import { foldFinished } from '../../src/app/fold.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { UNASSIGNED } from '../../src/core/constants.js';
import { mscClashes, mscId, mscNumber, nextMsc } from '../../src/core/other.js';
import { machineRow } from '../../src/core/stats.js';
import { csvForHistory } from '../../src/core/backup.js';
import { progressCount } from '../../src/core/estimate.js';
import { titleOf, workWords } from '../../src/views/shared.js';
import { deriveOtherForm, newAddForm } from '../../src/views/addTask.js';

async function setup() {
  const store = createMemoryAdapter();
  let at = new Date('2026-12-02T09:00:00').getTime();
  const now = () => new Date(at); now.advance = (m) => { at += m * 60000; };
  const lead = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await lead.ready;
  await lead.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 } });
  return { store, now, lead, t: (id) => lead.state.tasks.find((x) => x.id === id) };
}

test('it has a title, a typed time and its own number; job and machine are optional', async () => {
  const { lead, t } = await setup();
  const a = await lead.addOther({ machine: 'CMM', title: ' Check thread gauges ', minutes: 45 });
  const b = await lead.addOther({ machine: UNASSIGNED, title: 'Fixture check', minutes: 90, jobNumber: '2238' });
  assert.deepEqual([t(a).mr, t(b).mr], ['MSC-000001', 'MSC-000002']);
  assert.deepEqual([titleOf(lead.state, t(a)), titleOf(lead.state, t(b))], ['Check thread gauges', '2238 · Fixture check']);
  assert.equal(workWords(t(a)), 'Other');
  assert.deepEqual([t(a), t(b)].map(estimateFn(lead.state)), [45, 90]);
  assert.equal(progressCount(t(a)), null, 'no parts to count');
  await assert.rejects(() => lead.addOther({ machine: 'CMM', title: ' ', minutes: 5 }), /bad-title/);
  await assert.rejects(() => lead.addOther({ machine: 'CMM', title: 'x', minutes: 0 }), /bad-minutes/);
  await assert.rejects(() => lead.addOther({ machine: 'CMM', title: 'x', minutes: 5, jobNumber: '9999' }), /job-missing/);
  await assert.rejects(() => lead.setOverride(a, null), /bad-minutes/);
  // It goes to any machine without asking for the job's times (2238 has none on the CMM).
  await lead.setMachine(b, 'CMM');
  assert.equal(t(b).machine, 'CMM');
  await lead.updateCard(a, { title: 'Ring gauges' });
  assert.deepEqual([t(a).title, t(a).reasonOther], ['Ring gauges', 'Ring gauges']);
  await assert.rejects(() => lead.updateCard(a, { parts: 3 }), /not-allowed/);
});

test('it counts as machine time, never as parts or toward its job\'s estimates', async () => {
  const { lead, now, store, t } = await setup();
  const id = await lead.addOther({ machine: 'Atos Q', title: 'Fixture check', minutes: 30, jobNumber: '2238' });
  await lead.setStatus(id, 'in_progress'); now.advance(40); await lead.setStatus(id, 'done');
  assert.equal(t(id).partsDone, undefined);
  assert.equal(statsFor(lead.state, '2238', 'atos').n, 0);
  now.advance(3 * 24 * 60);
  await foldFinished(lead, store, 'pc', { now: now(), finishedBefore: now() });
  assert.equal(lead.state.tasks.length, 0);
  const [r] = historyRecords(lead.state);
  assert.deepEqual([r.other, r.title, r.mr, r.estimatedMin, r.actualMin, r.excluded], [true, 'Fixture check', 'MSC-000001', 30, 40, true]);
  const row = machineRow([r]);
  assert.deepEqual([row.jobs, row.parts], [1, 0]);
  assert.ok(row.hours > 0.6);
  assert.match(csvForHistory([r], lead.state.jobs), /Atos Q,,Other task,/);
  // Even counted by an older version, it stays out of the job's estimates.
  await lead.setExcluded(lead.state.historyWeeks[0], id, false);
  assert.equal(statsFor(lead.state, '2238', 'atos').n, 0);
  assert.equal(nextMsc(lead.state), 2);
});

test('a number is never given out twice, not even after its task was deleted; a clash between two PCs is settled', async () => {
  const { lead, store, t } = await setup();
  const a = await lead.addOther({ machine: 'CMM', title: 'A', minutes: 5 });
  await lead.deleteTask(a);
  const b = await lead.addOther({ machine: 'CMM', title: 'B', minutes: 5 });
  assert.equal(t(b).mr, 'MSC-000002');
  await store.setDoc('tasks/zz', { ...t(b), id: undefined, title: 'C', createdAt: '2026-12-02T09:00:01.000Z', mr: 'MSC-000002' });
  const first = t(b).createdAt < t('zz').createdAt ? b : 'zz';
  assert.deepEqual(mscClashes(lead.state).map((x) => x.mr), ['MSC-000003']);
  assert.equal(await lead.fixMscClashes(), 1);
  assert.equal(t(first).mr, 'MSC-000002', 'the one added first keeps it');
  assert.equal(await lead.fixMscClashes(), 0);
  assert.equal(nextMsc(lead.state), 4);
  const pair = { tasks: [{ id: 'x', mr: 'MSC-000001', requestId: 'r' }, { id: 'y', mr: 'MSC-000001', requestId: 'r' }], history: [], numbers: {} };
  assert.deepEqual(mscClashes(pair), [], 'the cards of one request share a number');
  assert.deepEqual([mscId(12), mscNumber('MSC-000012'), mscNumber('MR-000012')], ['MSC-000012', 12, 0]);
});

test('the form: hours or minutes, a wrong job number, a new job', async () => {
  const { lead } = await setup();
  const f = { ...newAddForm(lead.state), kind: 'other' };
  const keys = (x) => deriveOtherForm(lead.state, { ...f, ...x }).errors.map(([k]) => k);
  assert.deepEqual(keys({}), ['title', 'time']);
  assert.deepEqual(keys({ title: 'x', time: '1.5' }), []);
  assert.equal(deriveOtherForm(lead.state, { ...f, time: '1.5', timeUnit: 'h' }).minutes, 90);
  assert.deepEqual(keys({ title: 'x', time: '0' }), ['time']);
  assert.deepEqual(keys({ title: 'x', time: '5', job: '7777' }), ['partName']);
  assert.deepEqual(keys({ title: 'x', time: '5', job: '2238' }), []);
});
