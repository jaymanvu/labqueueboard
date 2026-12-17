// Clarity review round 2: the shared time-left rule (C2B2, C2A4), the one "over" threshold (C2A1), whole hours (C2B9),
// Start asking first (C2A2), the set-up list (C2A3), parts done on completing (C2B12) and Start / Pause wording (C2B1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { timeLeft, rateReady, queueMinutes } from '../../src/core/estimate.js';
import { leftText, leftWords, pausedText, bigOver, overNote, leftTitle, hours, startWarning } from '../../src/views/shared.js';
import { setupSteps } from '../../src/views/board.js';

const at = (h, m = 0) => new Date(2026, 11, 2, h, m).toISOString(); // Wed 2 Dec 2026, local time
const NOW = new Date(2026, 11, 2, 10, 42);
const job = (over = {}) => ({ id: 'r', machine: 'Atos Q', jobNumber: '2238', parts: 8, status: 'in_progress', statusLog: [{ status: 'in_progress', at: at(8, 30) }], ...over });

test('C2B2: the rate per part is used only once 2 parts, or a quarter of them, are done', () => {
  assert.equal(rateReady({ done: 1, of: 8 }), false);
  assert.equal(rateReady({ done: 2, of: 8 }), true);
  assert.equal(rateReady({ done: 1, of: 4 }), true, 'a quarter of 4');
  assert.equal(rateReady({ done: 1, of: 40 }), false);
  // 1 of 8 parts in 2 h 12 min on a 24 min estimate: not 15 h 24 min left (the old rule), but over by 1 h 48 min.
  const one = timeLeft(job({ partsDone: 1 }), 24, NOW);
  assert.equal(one.minutes, 0);
  assert.equal(leftText(one), 'over by 1 h 48 min');
  assert.deepEqual(one.progress, { done: 1, of: 8 }, 'the progress bar still shows it');
  // Before any time is past the estimate: the estimate minus the time worked, never below zero.
  assert.equal(leftText(timeLeft(job({ partsDone: 1 }), 200, NOW)), '1 h 8 min left');
  // 2 of 8: the rate, with "~" (every screen uses leftText).
  const two = timeLeft(job({ partsDone: 2 }), 24, NOW);
  assert.equal(two.basis, 'rate');
  assert.equal(leftText(two), '~6 h 36 min left');
  assert.equal(queueMinutes([job({ partsDone: 2 })], () => 24, NOW), 396);
});

test('C2A4: a paused job keeps its time worked; it is not reset to its whole estimate', () => {
  const paused = job({ status: 'paused', statusLog: [{ status: 'in_progress', at: at(8, 30) }, { status: 'paused', at: at(9, 15) }] });
  const left = timeLeft(paused, 24, NOW);
  assert.deepEqual([left.worked, left.minutes, left.over, left.paused], [45, 0, 21, true]);
  assert.equal(pausedText(left), 'Paused · over by 21 min');
  assert.equal(pausedText(timeLeft(paused, 60, NOW)), 'Paused · 15 min left');
  assert.equal(leftText(left), null, 'not running: no running words');
  assert.equal(bigOver(left, 24), false, 'paused work is not running over');
  assert.equal(queueMinutes([paused], () => 60, NOW), 15, 'the column totals and the forecast count what is left');
  // With enough parts done the paused job keeps its rate: 4 in 45 min, 4 to go.
  assert.equal(pausedText(timeLeft({ ...paused, partsDone: 4 }, 24, NOW)), 'Paused · ~45 min left');
});

test('C2A1: one "over" threshold, 1.5x the estimate, said in the time\'s tooltip; a note only where the words don\'t say over', () => {
  const plain = timeLeft(job(), 24, NOW); // 132 min on 24
  assert.equal(bigOver(plain, 24), true);
  assert.equal(overNote(plain, 24), '', '"over by 1 h 48 min" already says it');
  const rate = timeLeft(job({ partsDone: 2 }), 24, NOW);
  assert.equal(overNote(rate, 24), 'over its estimate');
  assert.equal(bigOver(timeLeft(job(), 90, NOW), 90), false, '132 min on 90 is under 1.5x');
  assert.match(leftTitle(24), /turns amber once the job has worked more than 1\.5× its estimate \(36 min for this 24 min job\)/);
});

test('C2B9: queue hours are whole from 10 h up, never decimal', () => {
  assert.equal(hours(599), '9 h 59 min');
  assert.equal(hours(1890), '32 h');
  assert.equal(hours(8412), '140 h');
});

test('C2A2: Start asks first when the machine is already running a job or the job is not first in line', () => {
  const state = {
    tasks: [
      { id: 'a', machine: 'Atos Q', jobNumber: '2238', status: 'in_progress', assignee: 'alex', rank: 1 },
      { id: 'b', machine: 'Atos Q', jobNumber: '1513', status: 'waiting', rank: 2 },
      { id: 'c', machine: 'Atos Q', jobNumber: '3071', status: 'waiting', rank: 3 },
      { id: 'd', machine: 'CMM', jobNumber: '3071', status: 'waiting', rank: 1 },
      { id: 'e', machine: 'CMM', jobNumber: '1513', status: 'waiting', rank: 2 },
    ],
    completions: {}, people: [{ id: 'alex', label: 'Alex' }],
    jobs: new Map([['2238', { partName: 'Gear' }], ['1513', { partName: 'Lever' }], ['3071', { partName: 'Housing' }]]),
  };
  assert.equal(startWarning(state, state.tasks[1]), 'Atos Q is already running 2238 · Gear (Alex).');
  assert.equal(startWarning(state, state.tasks[2]), 'Atos Q is already running 2238 · Gear (Alex), and this job is 2nd in line.');
  assert.equal(startWarning(state, state.tasks[3]), null, 'first in line on a free machine: Start stays primary');
  assert.equal(startWarning(state, state.tasks[4]), 'This job is 2nd in line.');
});

test('C2A3: the set-up list: yourself first, People once one other person is added, hours once confirmed', () => {
  const base = { me: { userId: 'lead' }, people: [], jobs: new Map([['0000', {}]]), hoursDoc: null, settings: {} };
  const done = (s) => Object.fromEntries(setupSteps(s).map((x) => [x.key, x.done]));
  assert.deepEqual(done(base), { me: false, people: false, jobs: false, hours: false });
  assert.deepEqual(done({ ...base, people: [{ id: 'lead', label: 'Lead' }] }), { me: true, people: false, jobs: false, hours: false });
  assert.equal(done({ ...base, people: [{ id: 'lead', label: 'Lead' }, { id: 'alex', label: 'Alex' }] }).people, true, 'one person added');
  assert.equal(done({ ...base, people: [{ id: 'alex', label: 'Alex' }] }).people, true, 'one person, even before you are on the list');
  assert.equal(done({ ...base, settings: { labHoursOk: true } }).hours, true, '"These hours are right"');
});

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
  await admin.addPerson({ userId: 'lead', label: 'Lead' });
  await admin.addPerson({ userId: 'alex', label: 'Alex' });
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4, atos: { minPerPart: 3 }, estimateFrom: {} });
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  return { now, admin, team, store };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('C2B12: completing with fewer parts recorded sets parts done to the full count; Undo and Reopen put it back', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', assignee: 'alex' });
  await admin.setStatus(id, 'in_progress');
  await settle();
  await team.setPartsDone(id, 3);
  await settle();
  await team.completeOwn(id);
  await settle();
  assert.equal(team.state.tasks.find((t) => t.id === id).partsDone, 8);
  await team.undoOwn(id);
  await settle();
  assert.equal(team.state.tasks.find((t) => t.id === id).partsDone, 3, 'Undo puts the recorded number back');
  // The admin completing one with none recorded: all 8; Reopen: none again.
  const id2 = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', assignee: 'alex' });
  await admin.setStatus(id2, 'in_progress');
  await settle();
  await admin.setStatus(id2, 'done');
  await settle();
  assert.equal(admin.state.tasks.find((t) => t.id === id2).partsDone, 8);
  await admin.reopen(id2);
  await settle();
  assert.equal(admin.state.tasks.find((t) => t.id === id2).partsDone ?? null, null);
});

test('C2A3: "These hours are right" is remembered in settings', async () => {
  const { admin } = await setup();
  await admin.confirmLabHours();
  await settle();
  assert.equal(admin.state.settings.labHoursOk, true);
});

// C2B1, changed by the owner after round 2: technicians start, pause and resume their own machine jobs (the "lab lead
// starts and pauses jobs" line is gone). Only their own jobs, only the three steps, and the log says who.
test('C2B1: a team member starts, pauses and resumes their own machine job; not someone else\'s, not a Task List item', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', assignee: 'alex' });
  await settle();
  await team.setOwnStatus(id, 'in_progress');
  await settle();
  let t = team.state.tasks.find((x) => x.id === id);
  assert.equal(t.status, 'in_progress');
  assert.equal(t.statusLog.at(-1).by, 'alex', 'the log records who started it');
  await team.setOwnStatus(id, 'paused');
  await settle();
  assert.equal(team.state.tasks.find((x) => x.id === id).status, 'paused');
  await team.setOwnStatus(id, 'in_progress');
  await settle();
  assert.equal(team.state.tasks.find((x) => x.id === id).status, 'in_progress');
  await assert.rejects(team.setOwnStatus(id, 'done'), /not-allowed/, 'completing goes through completeOwn');
  await assert.rejects(team.setOwnStatus(id, 'waiting'), /not-allowed/);
  const other = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check' });
  await settle();
  await assert.rejects(team.setOwnStatus(other, 'in_progress'), /not-yours/);
  assert.equal(leftWords({ minutes: 24, over: 0 }), '24 min left');
});
