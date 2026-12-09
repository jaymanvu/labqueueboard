// Round-2 review fixes: jobs first used on the Task List, job-number hints, 0000 off the machines,
// deleting an unused job, Add task due date/description, who gets credit for finished work, and the
// "Unassigned" / "To do" words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { OPEN_LABEL, GENERAL_JOB } from '../../src/core/constants.js';
import { cavitiesText, partsPerShotOf, similarJobs, itemJobInfo, parseQuantity } from '../../src/core/jobs.js';
import { deriveAddForm, newAddForm } from '../../src/views/addTask.js';
import { newItemForm } from '../../src/views/taskList.js';
import { doneByText, statusLabel, nameOf } from '../../src/views/shared.js';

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
  await admin.ensureDefaults();
  await admin.addPerson({ userId: 'alex', label: 'Alex' });
  await admin.addPerson({ userId: 'lead', label: 'Lead' });
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 } });
  return { store, now, admin, team };
}
const form = (state, patch) => ({ ...newAddForm(state), ...patch });

test('cavitiesText and partsPerShotOf: plurals, and "cavities not set" for a job without them', () => {
  assert.equal(cavitiesText({ cavities: 1, partsPerShot: 1 }), '1 cavity · 1 part per shot');
  assert.equal(cavitiesText({ cavities: 4, partsPerShot: 3 }), '4 cavities · 3 parts per shot');
  assert.equal(cavitiesText({ cavities: null, partsPerShot: null }), 'cavities not set');
  assert.equal(partsPerShotOf({ partsPerShot: null }), null);
  assert.equal(partsPerShotOf({ partsPerShot: 2 }), 2);
  assert.ok(parseQuantity('10', 'shots', partsPerShotOf({ partsPerShot: null })).error, 'shots wait for cavities');
});

test('similarJobs and itemJobInfo: leading zeros, slips and a shared part name point at the known job', () => {
  const jobs = new Map([['2238', { jobNumber: '2238', partName: 'Gear' }], ['3071', { jobNumber: '3071', partName: 'Housing' }], [GENERAL_JOB, { jobNumber: GENERAL_JOB, partName: 'General / odd jobs' }]]);
  assert.deepEqual(similarJobs(jobs, '00002238').map((x) => [x.job.jobNumber, x.why]), [['2238', 'zeros']]);
  assert.deepEqual(similarJobs(jobs, '22 38').map((x) => x.why), ['zeros']);
  assert.deepEqual(similarJobs(jobs, '2283').map((x) => [x.job.jobNumber, x.why]), [['2238', 'slip']]);
  assert.deepEqual(similarJobs(jobs, '2239').map((x) => x.why), ['slip']);
  assert.deepEqual(similarJobs(jobs, 'abc', 'housing').map((x) => [x.job.jobNumber, x.why]), [['3071', 'part']]);
  assert.deepEqual(similarJobs(jobs, '2238'), [], 'a known job needs no hint');
  assert.deepEqual(similarJobs(jobs, '0'), [], '0000 is never suggested');
  assert.deepEqual(similarJobs(jobs, '9911'), []);
  const blank = itemJobInfo(jobs, '  ');
  assert.equal(blank.jn, GENERAL_JOB);
  assert.equal(blank.isNew, false);
  const z = itemJobInfo(jobs, '02238');
  assert.equal(z.isNew, true);
  assert.equal(z.zeros.jobNumber, '2238');
  assert.equal(itemJobInfo(jobs, '2283').zeros, null);
});

test('a job first added from the Task List has no cavities; the first Add task asks for them', async () => {
  const { admin, team } = await setup();
  await admin.addTaskListItem({ title: 'Gauge study', jobNumber: '5550', newJobPart: 'Cover', assignee: 'alex' });
  const job = admin.state.jobs.get('5550');
  assert.equal(job.cavities, null);
  assert.equal(job.partsPerShot, null);
  await team.addTaskListItem({ title: 'Mine', jobNumber: 'abc', newJobPart: 'Clip', assignee: 'alex' });
  assert.equal(admin.state.jobs.get('abc').partsPerShot, null, 'letters are allowed');

  let d = deriveAddForm(admin.state, form(admin.state, { job: '5550', qty: '10', unit: 'shots', tpp: '3' }));
  assert.equal(d.needs, 'missing-time');
  assert.equal(d.needsCavities, true);
  assert.ok(d.errors.some(([k]) => k === 'cavities'));
  assert.ok(d.errors.some(([k]) => k === 'qty'), 'no "10 shots = 10 parts" guess');
  d = deriveAddForm(admin.state, form(admin.state, { job: '5550', qty: '10', unit: 'shots', tpp: '3', cavities: '2' }));
  assert.deepEqual(d.errors, []);
  assert.equal(d.parts, 20);
  assert.equal(d.job.partsPerShot, 2);
  // A known job with cavities asks nothing more.
  d = deriveAddForm(admin.state, form(admin.state, { job: '2238', qty: '2', unit: 'shots' }));
  assert.equal(d.needsCavities, false);
  assert.equal(d.parts, 8);
});

test('0000 is for Task List items: Add task refuses it, and so does addTask', async () => {
  const { admin } = await setup();
  const d = deriveAddForm(admin.state, form(admin.state, { job: '0000', qty: '4', tpp: '3' }));
  assert.equal(d.general, true);
  assert.equal(d.needs, null, 'no "has no Atos time yet" box');
  assert.equal(d.errors[0][1], 'Use a real job number for machine work (0000 is for Task List items).');
  await assert.rejects(() => admin.addTask({ machine: 'Atos Q', jobNumber: '0000', parts: 4, reason: 'Re-check', job: { jobNumber: '0000', atos: { minPerPart: 3 } } }), /general-job/);
});

test('Add task saves an optional due date and description; a bad date is refused', async () => {
  const { admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', dueDate: '2026-12-11', description: ' Customer deadline ' });
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.equal(t.dueDate, '2026-12-11');
  assert.equal(t.description, 'Customer deadline');
  assert.deepEqual(t.dueLog, []);
  await assert.rejects(() => admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', dueDate: '0002-12-11' }), /bad-date/);
  const d = deriveAddForm(admin.state, form(admin.state, { job: '2238', qty: '8', dueDate: '2026-02-30' }));
  assert.ok(d.errors.some(([k]) => k === 'dueDate'));
});

test('deleteJob: only the admin, only a job no task or history uses, never 0000', async () => {
  const { admin, team } = await setup();
  await admin.addTaskListItem({ title: 'Typo', jobNumber: '2283', newJobPart: 'Gear', assignee: 'alex' });
  await admin.saveJob({ jobNumber: '7781', partName: 'Lid', cavities: 2 });
  assert.equal(admin.jobUnused('2283'), false);
  await assert.rejects(() => admin.deleteJob('2283'), /job-in-use/);
  await assert.rejects(() => admin.deleteJob(GENERAL_JOB), /not-allowed/);
  await assert.rejects(() => team.deleteJob('7781'), /not-allowed/);
  assert.equal(admin.jobUnused('7781'), true);
  await admin.deleteJob('7781');
  assert.equal(admin.state.jobs.get('7781'), undefined);
});

test('finished work is credited to the assignee, "marked done by" whoever else marked it; doneBy stays', async () => {
  const { admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', assignee: 'alex' });
  await admin.setStatus(id, 'done');
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.equal(t.doneBy, 'lead', 'who acted is still recorded');
  const s = admin.state;
  assert.equal(doneByText(s, t, 'lead'), 'Alex · marked done by Lead');
  assert.equal(doneByText(s, t, 'alex'), 'Alex');
  assert.equal(doneByText(s, { assignee: null }, 'lead'), 'done by Lead');
  assert.equal(doneByText(s, { assignee: null }, null), 'Unassigned');
});

test('one word for no assignee, and Task List items are "To do", not "Waiting"', () => {
  assert.equal(OPEN_LABEL, 'Unassigned');
  assert.equal(nameOf({ people: [] }, null), 'Unassigned');
  assert.equal(statusLabel({ machine: 'Task List', status: 'waiting' }), 'To do');
  assert.equal(statusLabel({ machine: 'Atos Q', status: 'waiting' }), 'Waiting');
  assert.equal(statusLabel({ machine: 'Task List', status: 'waiting' }, 'paused'), 'Paused');
});

test('the Add Task List item form starts with a blank job number (blank = 0000) and the given assignee', () => {
  const f = newItemForm({}, 'priya');
  assert.equal(f.jobNumber, '');
  assert.equal(f.assignee, 'priya');
});
