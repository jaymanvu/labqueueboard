// 1.5.0: the Unassigned bucket — machine tasks with no machine yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, estimateFn } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { UNASSIGNED, MACHINES } from '../../src/core/constants.js';
import { forecast } from '../../src/core/calendar.js';
import { orderQueue } from '../../src/core/tasks.js';

const clock = (iso = '2026-12-02T09:00:00') => { let t = new Date(iso).getTime(); const f = () => new Date(t); f.advance = (m) => { t += m * 60000; }; return f; };
async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const lead = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await Promise.all([lead.ready, alex.ready]);
  // Gear: 3 min a part on the Atos, 12 + 20 setup on the CMM. Clip: Atos only. Lever: no times yet.
  await lead.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 } });
  await lead.saveJob({ jobNumber: '4410', partName: 'Clip', cavities: 16, atos: { minPerPart: 2 } });
  await lead.saveJob({ jobNumber: '1513', partName: 'Lever', cavities: 2 });
  return { store, now, lead, alex };
}

test('a task can be added with no machine yet, even for a job with no times; it waits in Unassigned', async () => {
  const { lead, alex } = await setup();
  const a = await lead.addTask({ machine: UNASSIGNED, jobNumber: '2238', parts: 8, reason: 'First article' });
  const b = await alex.addTask({ machine: UNASSIGNED, jobNumber: '1513', parts: 4, reason: 'Re-check' });
  await assert.rejects(() => lead.addTask({ machine: 'Atos X', jobNumber: '2238', parts: 8, reason: 'Re-check' }), /bad-machine/);
  assert.deepEqual(orderQueue(lead.state.tasks, UNASSIGNED).map((t) => t.id), [a, b]);
  for (const m of MACHINES) assert.equal(orderQueue(lead.state.tasks, m).length, 0, `not on ${m}`);
});

test('its estimate is the longest of its machine times; none for a job with no times', async () => {
  const { lead } = await setup();
  const a = await lead.addTask({ machine: UNASSIGNED, jobNumber: '2238', parts: 8, reason: 'First article' });
  const b = await lead.addTask({ machine: UNASSIGNED, jobNumber: '1513', parts: 4, reason: 'Re-check' });
  const est = estimateFn(lead.state);
  const t = (id) => lead.state.tasks.find((x) => x.id === id);
  assert.equal(est(t(a)), 20 + 8 * 12, 'the CMM time (116 min), longer than the Atos (24 min)');
  assert.equal(est(t(b)), null);
  await lead.setOverride(a, 30);
  assert.equal(estimateFn(lead.state)(t(a)), 30, 'a time set by hand wins');
});

test('it can\'t be started or finished until it has a machine; moving it there asks for missing times', async () => {
  const { lead, alex } = await setup();
  const a = await lead.addTask({ machine: UNASSIGNED, jobNumber: '4410', parts: 16, reason: 'Re-check' });
  await assert.rejects(() => lead.setStatus(a, 'in_progress'), /no-machine/);
  await assert.rejects(() => lead.setStatus(a, 'done'), /no-machine/);
  await lead.setAssignee(a, 'alex');
  await assert.rejects(() => alex.setOwnStatus(a, 'in_progress'), /no-machine/);
  await assert.rejects(() => alex.completeOwn(a), /no-machine/);
  await assert.rejects(() => alex.setMachine(a, 'CMM'), /time-missing/, 'Clip has no CMM time');
  await alex.dropTask(a, { to: 'Atos Q' });
  const t = lead.state.tasks.find((x) => x.id === a);
  assert.deepEqual([t.machine, t.movedBy], ['Atos Q', 'alex']);
  await alex.setOwnStatus(a, 'in_progress');
  await assert.rejects(() => lead.setMachine(a, UNASSIGNED), /started/, 'running work keeps its machine');
});

test('a waiting task can go back to Unassigned; Task List items can\'t', async () => {
  const { lead } = await setup();
  const a = await lead.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article' });
  await lead.dropTask(a, { to: UNASSIGNED });
  assert.equal(lead.state.tasks.find((x) => x.id === a).machine, UNASSIGNED);
  const item = await lead.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await assert.rejects(() => lead.setMachine(item, UNASSIGNED), /not-allowed/);
});

test('the forecast leaves Unassigned off every machine and gives its total, laid in the lab\'s hours', async () => {
  const { lead, now } = await setup();
  await lead.addTask({ machine: UNASSIGNED, jobNumber: '2238', parts: 8, reason: 'First article' }); // 116 min
  await lead.addTask({ machine: UNASSIGNED, jobNumber: '4410', parts: 16, reason: 'Re-check' }); // 32 min
  await lead.addTask({ machine: UNASSIGNED, jobNumber: '1513', parts: 4, reason: 'Re-check' }); // no estimate
  await lead.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check' });
  const f = forecast({ tasks: lead.state.tasks, completions: lead.state.completions, hours: lead.state.hours, now: now(), estimateOf: estimateFn(lead.state) });
  assert.deepEqual(MACHINES.map((m) => f.machines[m].blocks.length), [0, 0, 1]);
  assert.equal(f.unassigned.tasks.length, 3);
  assert.equal(f.unassigned.totalMinutes, 148);
  assert.equal(f.unassigned.noEstimate, 1);
  assert.ok(f.unassigned.segments.length >= 1);
  assert.equal(Math.round((f.unassigned.end - now()) / 60000), 148, 'all inside the day');
});
