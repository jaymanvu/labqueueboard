// v1.2: machine down time, "Needed by" risk and parts-done progress.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast, untilText } from '../../src/core/calendar.js';
import { timeLeft, queueMinutes, progressOf } from '../../src/core/estimate.js';
import {
  normalizeDowntime, downProblem, downNow, downAhead, downPast, downWindows, downText, plannedText, pastText, fromLocalInput, toLocalInput,
} from '../../src/core/downtime.js';
import { neededByRisk, risksIn, riskLabel, riskText } from '../../src/core/risk.js';
import { canEditField, canSetProgress } from '../../src/core/cards.js';
import { leftText, bigOver } from '../../src/views/shared.js';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';

// Local times. 2 Dec 2026 is a Wednesday; normal hours Mon-Fri 8:00 am - 4:30 pm.
const local = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d, h = 0, m = 0) => local(d, h, m).toISOString();
const WED = local(2, 10, 0);
const task = (id, machine, est, extra = {}) => ({ id, machine, status: 'waiting', rank: Number(id.replace(/\D/g, '')) || 1, est, statusLog: [], ...extra });
const estimateOf = (t) => t.est ?? null;
const run = (tasks, { downtime = [], now = WED } = {}) => forecast({ tasks, completions: {}, hours: null, now, estimateOf, downtime: normalizeDowntime({ list: downtime }) });
const down = (id, machine, from, to, reason = 'Calibration', note = '') => ({ id, machine, from, to, reason, note, by: 'lead' });
const hm = (d) => [d.getDate(), d.getHours() * 60 + d.getMinutes()];

// ---- forecast with down time ----

test('a planned down window is skipped: work stops at its start and goes on when the machine is back', () => {
  // CMM down Wed 11:00 am - 1:00 pm. A 120 min job from 10:00: 60 min before, 60 min after 1:00 pm.
  const f = run([task('t1', 'CMM', 120), task('t2', 'CMM', 30)], { downtime: [down('d1', 'CMM', iso(2, 11), iso(2, 13))] });
  const [a, b] = f.machines.CMM.blocks;
  assert.deepEqual(a.segments.map((s) => [hm(s.start), hm(s.end)]), [[[2, 600], [2, 660]], [[2, 780], [2, 840]]]);
  assert.deepEqual(a.end, local(2, 14, 0));
  assert.deepEqual(b.start, local(2, 14, 0));
  assert.deepEqual(f.machines.CMM.bookedUntil, local(2, 14, 30));
  assert.equal(f.machines.CMM.down, null, 'not down right now');
  assert.equal(f.machines.CMM.downWindows.length, 1);
  // The other machines are not affected.
  const g = run([task('t1', 'Atos Q', 120)], { downtime: [down('d1', 'CMM', iso(2, 11), iso(2, 13))] });
  assert.deepEqual(g.machines['Atos Q'].bookedUntil, local(2, 12, 0));
});

test('down now with a back time: the queue starts when the machine is back, over several days if needed', () => {
  // Down since 9:00 am, back Thu 10:00 am.
  const f = run([task('t1', 'Atos C', 90)], { downtime: [down('d1', 'Atos C', iso(2, 9), iso(3, 10), 'Breakdown')] });
  const fm = f.machines['Atos C'];
  assert.equal(fm.down.id, 'd1');
  assert.deepEqual(fm.blocks[0].start, local(3, 10, 0));
  assert.deepEqual(fm.bookedUntil, local(3, 11, 30));
  assert.equal(untilText(fm), 'Booked until Thu 3 Dec, 11:30 am');
});

test('down now with no back time: finish times are unknown until the admin ends it', () => {
  const f = run([task('t1', 'CMM', 60), task('t2', 'CMM', 30)], { downtime: [down('d1', 'CMM', iso(2, 9), null, 'Breakdown')] });
  const fm = f.machines.CMM;
  assert.equal(fm.unknown, true);
  assert.equal(fm.bookedUntil, null);
  assert.equal(fm.beyond, false);
  assert.deepEqual(fm.blocks.map((b) => [b.unknown, b.end]), [[true, null], [true, null]]);
  assert.equal(fm.totalMinutes, 90, 'the hours left still count');
  assert.equal(untilText(fm), 'Finish unknown while down');
  // Ended (to set in the past): back to a normal forecast.
  const g = run([task('t1', 'CMM', 60)], { downtime: [down('d1', 'CMM', iso(2, 9), iso(2, 9, 30), 'Breakdown')] });
  assert.equal(g.machines.CMM.unknown, false);
  assert.equal(g.machines.CMM.down, null);
  assert.deepEqual(g.machines.CMM.bookedUntil, local(2, 11, 0));
});

test('down time planned ahead with no end in the middle of a job leaves the rest unknown', () => {
  const f = run([task('t1', 'CMM', 120), task('t2', 'CMM', 30)], { downtime: [{ ...down('d1', 'CMM', iso(2, 11), null), to: null }] });
  const [a, b] = f.machines.CMM.blocks;
  assert.equal(a.unknown, true);
  assert.deepEqual(a.segments.map((s) => [hm(s.start), hm(s.end)]), [[[2, 600], [2, 660]]], 'the part before the down time is still shown');
  assert.equal(b.unknown, true);
  assert.equal(b.start, null);
});

// ---- down time helpers ----

test('down time: checks in plain words', () => {
  const list = normalizeDowntime({ list: [down('d1', 'CMM', iso(2, 9), null)] });
  assert.equal(downProblem({ kind: 'now', machine: 'Lathe', reason: 'Calibration' }, [], WED), 'Pick a machine.');
  assert.equal(downProblem({ kind: 'now', machine: 'CMM', reason: 'Lunch' }, [], WED), 'Pick a reason.');
  assert.equal(downProblem({ kind: 'now', machine: 'CMM', reason: 'Other', note: ' ' }, [], WED), 'Say what the down time is for.');
  assert.equal(downProblem({ kind: 'now', machine: 'CMM', reason: 'Calibration', to: iso(2, 9) }, [], WED), 'The back time must be later than now.');
  assert.equal(downProblem({ kind: 'now', machine: 'CMM', reason: 'Calibration' }, list, WED), 'The CMM is already down. End that down time first.');
  assert.equal(downProblem({ kind: 'now', machine: 'Atos Q', reason: 'Calibration' }, list, WED), null);
  assert.equal(downProblem({ kind: 'planned', machine: 'CMM', reason: 'Maintenance', from: iso(3, 8) }, [], WED), 'Enter when the down time starts and when the machine is back.');
  assert.equal(downProblem({ kind: 'planned', machine: 'CMM', reason: 'Maintenance', from: iso(3, 12), to: iso(3, 8) }, [], WED), 'The back time must be after the start.');
  assert.equal(downProblem({ kind: 'planned', machine: 'CMM', reason: 'Maintenance', from: iso(1, 8), to: iso(1, 12) }, [], WED), 'That time has passed, so it would not change anything. Check the times.');
  assert.equal(downProblem({ kind: 'planned', machine: 'CMM', reason: 'Maintenance', from: iso(3, 8), to: iso(3, 12) }, [], WED), null);
});

test('down time: now, ahead, past, windows and the words on every screen', () => {
  const list = normalizeDowntime({ list: [
    down('p1', 'CMM', iso(1, 8), iso(1, 11, 30), 'Maintenance', 'Probe change'),
    down('n1', 'CMM', iso(2, 9), iso(2, 14), 'Calibration'),
    down('a1', 'CMM', iso(4, 8), iso(4, 12), 'Maintenance'),
    down('bad', 'Lathe', iso(2, 9), null),
    down('bad2', 'CMM', iso(2, 9), iso(2, 8)),
  ] });
  assert.deepEqual(list.map((e) => e.id), ['p1', 'n1', 'a1'], 'unknown machines and back-before-start are dropped');
  assert.equal(downNow(list, 'CMM', WED).id, 'n1');
  assert.equal(downNow(list, 'Atos Q', WED), null);
  assert.deepEqual(downAhead(list, 'CMM', WED).map((e) => e.id), ['a1']);
  assert.deepEqual(downPast(list, 'CMM', WED).map((e) => e.id), ['p1']);
  assert.deepEqual(downWindows(list, 'CMM', WED).map((w) => w.entry.id), ['n1', 'a1']);
  assert.equal(downText(downNow(list, 'CMM', WED), WED), 'Down — Calibration, back 2:00 pm');
  assert.equal(downText({ reason: 'Breakdown', to: null }, WED), 'Down — Breakdown, back time not known');
  assert.equal(downText({ reason: 'Other', note: 'Moved to bay 2', to: iso(3, 9) }, WED), 'Down — Moved to bay 2, back Thu 3 Dec, 9:00 am');
  assert.equal(plannedText(list[2], WED), 'Planned down — Maintenance, Fri 4 Dec, 8:00 am to 12:00 pm');
  assert.equal(pastText(list[0]), 'Tue 1 Dec, 8:00 am – 11:30 am (3 h 30 min)');
  assert.equal(fromLocalInput('2026-12-03T14:05'), iso(3, 14, 5));
  assert.equal(fromLocalInput('nonsense'), null);
  assert.equal(toLocalInput(iso(3, 14, 5)), '2026-12-03T14:05');
});

// ---- Needed by: at risk / late ----

test('needed-by risk: in time, at risk, late, unknown while down and past the forecast', () => {
  const today = '2026-12-02';
  const block = (end, extra = {}) => ({ end, start: end, unknown: false, beyond: false, ...extra });
  assert.equal(neededByRisk({}, block(local(3, 9)), { today }), null, 'no Needed by date');
  assert.equal(neededByRisk({ neededBy: '2026-12-03' }, block(local(3, 16)), { today }), null, 'finishing on the day is in time');
  const r = neededByRisk({ neededBy: '2026-12-03' }, block(local(4, 9)), { today });
  assert.equal(r.state, 'risk');
  assert.equal(riskLabel(r), 'At risk');
  assert.equal(riskText(r), 'expected Fri 4 Dec, needed Thu 3 Dec');
  const late = neededByRisk({ neededBy: '2026-12-01' }, block(local(2, 11)), { today });
  assert.equal(late.state, 'late');
  assert.equal(riskLabel(late), 'Late');
  const unk = neededByRisk({ neededBy: '2026-12-08' }, block(null, { unknown: true }), { today });
  assert.equal(unk.state, 'risk');
  assert.equal(riskText(unk), 'expected: unknown while the machine is down, needed Tue 8 Dec');
  const horizonEnd = local(2 + 122, 0);
  assert.equal(neededByRisk({ neededBy: '2027-01-15' }, block(null, { beyond: true }), { today, horizonEnd }).state, 'risk');
  assert.equal(neededByRisk({ neededBy: '2028-01-15' }, block(null, { beyond: true }), { today, horizonEnd }), null, 'needed after the forecast: nothing to say');
  assert.equal(neededByRisk({ neededBy: '2026-12-03' }, null, { today }), null, 'no forecast block (finished)');
});

test('needed-by risk from the forecast, including a machine that is down', () => {
  const tasks = [task('t1', 'CMM', 600, { neededBy: '2026-12-02' }), task('t2', 'CMM', 30, { neededBy: '2026-12-04' }), task('q1', 'Atos Q', 30, { neededBy: '2026-12-02' })];
  const f = run(tasks);
  const risks = risksIn(f, '2026-12-02');
  assert.deepEqual([...risks.keys()].sort(), ['t1']);
  assert.equal(riskText(risks.get('t1')), 'expected Thu 3 Dec, needed Wed 2 Dec');
  const g = run(tasks, { downtime: [down('d1', 'Atos Q', iso(2, 9), null, 'Breakdown')] });
  assert.equal(risksIn(g, '2026-12-02').get('q1').unknown, true);
});

// ---- parts done ----

test('time left uses parts done when recorded: the real rate per part (time worked / parts done x parts to do)', () => {
  const running = task('r', 'CMM', 80, { status: 'in_progress', parts: 8, statusLog: [{ status: 'in_progress', at: local(2, 9, 0).toISOString() }] });
  // Without progress: estimate - worked (60 min worked).
  assert.deepEqual(timeLeft(running, 80, WED), { minutes: 20, worked: 60, over: 0, running: true });
  // 2 of 8 done in 60 min: 30 min a part, 6 parts to go = 3 h, whatever the estimate says (B1: it used to be 60 min).
  assert.deepEqual(timeLeft({ ...running, partsDone: 2 }, 80, WED), { minutes: 180, worked: 60, over: 0, running: true, basis: 'rate', progress: { done: 2, of: 8 } });
  // Over its estimate with parts still to do: one number only, the time left at the real rate (10 min a part x 2).
  const over = timeLeft({ ...running, partsDone: 6 }, 40, WED);
  assert.deepEqual([over.minutes, over.over], [20, 20]);
  // Clarity round 2 (C2B2): 6 of 8 parts is enough for the rate, and a figure from it starts with "~" (was '20 min left').
  assert.equal(leftText(over), '~20 min left');
  // All parts done: nothing left, and an overrun is said on its own. Without progress the old words stay.
  assert.equal(timeLeft({ ...running, partsDone: 8 }, 80, WED).minutes, 0);
  assert.equal(leftText(timeLeft({ ...running, partsDone: 8 }, 40, WED)), 'over by 20 min');
  assert.equal(leftText(timeLeft(running, 40, WED)), 'over by 20 min');
  // Clarity round 2 (C2B2): "~" on a figure from the rate per part (was '3 h left').
  assert.equal(leftText(timeLeft({ ...running, partsDone: 2 }, 80, WED)), '~3 h left');
  // 0, missing or nonsense falls back to the time worked; more than the parts counts as all.
  assert.equal(timeLeft({ ...running, partsDone: 0 }, 80, WED).minutes, 20);
  assert.equal(progressOf({ parts: 8, partsDone: 'x' }), null);
  assert.deepEqual(progressOf({ parts: 8, partsDone: 12 }), { done: 8, of: 8 });
  // A paused task keeps its rate: 4 parts in the 40 min worked before the pause, 4 to go = 40 min.
  const paused = { ...running, status: 'paused', partsDone: 4, statusLog: [...running.statusLog, { status: 'paused', at: local(2, 9, 40).toISOString() }] };
  assert.equal(timeLeft(paused, 80, WED).minutes, 40);
  // Parts recorded before any time was worked: the estimate's share of parts still to do.
  assert.equal(timeLeft({ ...running, status: 'waiting', statusLog: [], partsDone: 2 }, 80, WED).minutes, 60);
  // Queue totals use the same rule (60 min for 4 parts, 4 to go = 60, plus 30 waiting).
  assert.equal(queueMinutes([{ ...running, partsDone: 4 }, task('w', 'CMM', 30)], (t) => (t.id === 'r' ? 80 : 30), WED), 90);
});

test('B1: the reviewer\'s case says one number: 2 of 7 parts in 2 h 12 min on a 24 min estimate is about 5 h 30 min left', () => {
  const t = task('r', 'Atos Q', 24, { status: 'in_progress', parts: 7, partsDone: 2, statusLog: [{ status: 'in_progress', at: local(2, 8, 0).toISOString() }] });
  const NOW = local(2, 10, 12);
  const left = timeLeft(t, 24, NOW);
  assert.equal(left.worked, 132);
  assert.equal(left.minutes, 330);
  // Clarity round 2 (C2B2): a figure from the rate per part starts with "~" on every screen (was '5 h 30 min left').
  assert.equal(leftText(left), '~5 h 30 min left');
  assert.doesNotMatch(leftText(left), /over by/);
  // Every screen reads the same number: the queue total and the forecast block agree with it.
  assert.equal(queueMinutes([t], () => 24, NOW), 330);
  const f = run([t], { now: NOW });
  assert.equal(f.machines['Atos Q'].blocks[0].minutes, 330);
  // Clarity round 2 (C2B2): with "~", as every screen (was '5 h 30 min left').
  assert.equal(leftText(f.machines['Atos Q'].blocks[0]), '~5 h 30 min left', 'the Calendar block says the same words');
  // A big overrun (worked > 1.5 x estimate) is flagged; a small one or a stopped job is not.
  assert.equal(bigOver(left, 24), true);
  assert.equal(bigOver(timeLeft(t, 100, NOW), 100), false);
  assert.equal(bigOver({ ...left, stopped: true }, 24), false);
  assert.equal(bigOver(timeLeft({ ...t, status: 'waiting' }, 24, NOW), 24), false);
});

test('the forecast lays out what parts done leave', () => {
  // 3 of 4 parts in 30 min: 10 min a part, 1 to go (B1: the rate, no longer the estimate's share).
  const running = task('r', 'CMM', 120, { status: 'in_progress', parts: 4, partsDone: 3, statusLog: [{ status: 'in_progress', at: local(2, 9, 30).toISOString() }] });
  const f = run([running, task('w1', 'CMM', 30)]);
  assert.deepEqual(f.machines.CMM.blocks[0].end, local(2, 10, 10));
  assert.deepEqual(f.machines.CMM.bookedUntil, local(2, 10, 40));
});

// ---- who may do what ----

test('role checks (1.4.0): Needed by / Requested by on machine tasks and parts done for the admin or any team member under their name', () => {
  const machineTask = { machine: 'CMM', assignee: 'alex', status: 'in_progress' };
  const item = { machine: 'Task List', assignee: 'alex', createdBy: 'alex', status: 'in_progress' };
  assert.equal(canEditField('neededBy', machineTask, { role: 'admin', me: 'lead' }), true);
  assert.equal(canEditField('requestedBy', machineTask, { role: 'admin', me: 'lead' }), true);
  assert.equal(canEditField('neededBy', machineTask, { role: 'team', me: 'alex' }), true);
  assert.equal(canEditField('neededBy', machineTask, { role: 'team', me: null }), false);
  assert.equal(canEditField('neededBy', item, { role: 'admin', me: 'lead' }), false);
  assert.equal(canSetProgress(machineTask, { role: 'admin', me: 'lead' }), true);
  assert.equal(canSetProgress(machineTask, { role: 'team', me: 'alex' }), true);
  assert.equal(canSetProgress(machineTask, { role: 'team', me: 'sam' }), true, 'covering for someone');
  assert.equal(canSetProgress(machineTask, { role: 'team', me: null }), false);
  assert.equal(canSetProgress({ ...machineTask, status: 'paused' }, { role: 'team', me: 'alex' }), false);
  assert.equal(canSetProgress(machineTask, { role: 'tv', me: null }), false);
  assert.equal(canSetProgress(item, { role: 'admin', me: 'lead' }), false);
});

async function apps() {
  const store = createMemoryAdapter();
  let t = local(2, 10, 0).getTime();
  const now = () => new Date(t);
  now.advance = (min) => { t += min * 60000; };
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  const sam = createApp({ store, me: { userId: 'sam' }, role: 'team', now });
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now });
  await Promise.all([admin.ready, alex.ready, sam.ready, tv.ready]);
  await admin.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 } });
  return { store, now, admin, alex, sam, tv };
}

test('Add task stores Needed by and Requested by; the admin or a team member changes them, on machine tasks', async () => {
  const { admin, alex, store } = await apps();
  await assert.rejects(() => admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article', neededBy: '2026-02-30' }), /bad-date/);
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article', assignee: 'alex', neededBy: '2026-12-07', requestedBy: '  Production  ' });
  let t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.neededBy, t.requestedBy], ['2026-12-07', 'Production']);
  await alex.updateCard(id, { neededBy: '2026-12-09', requestedBy: 'Me' });
  t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.neededBy, t.requestedBy], ['2026-12-09', 'Me']);
  await assert.rejects(() => admin.updateCard(id, { neededBy: '0002-01-01' }), /bad-date/);
  await admin.updateCard(id, { neededBy: '2026-12-08', requestedBy: 'Customer return desk' });
  t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.neededBy, t.requestedBy], ['2026-12-08', 'Customer return desk']);
  await admin.updateCard(id, { neededBy: null });
  assert.equal((await store.getDoc(`tasks/${id}`)).neededBy, null);
  const item = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await assert.rejects(() => admin.updateCard(item, { neededBy: '2026-12-08' }), /not-allowed/);
});

test('parts done: the admin or any team member, only while In progress, kept within the part count', async () => {
  const { admin, alex, sam, tv, store } = await apps();
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  await assert.rejects(() => alex.setPartsDone(id, 1), /not-running/);
  await admin.setStatus(id, 'in_progress');
  await alex.setPartsDone(id, 3);
  let t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.partsDone, t.partsDoneBy], [3, 'alex']);
  await alex.stepPartsDone(id, 1);
  assert.equal((await store.getDoc(`tasks/${id}`)).partsDone, 4);
  await alex.stepPartsDone(id, -1);
  assert.equal((await store.getDoc(`tasks/${id}`)).partsDone, 3);
  await sam.setPartsDone(id, 4); // covering for Alex (1.4.0)
  assert.equal((await store.getDoc(`tasks/${id}`)).partsDoneBy, 'sam');
  await alex.setPartsDone(id, 3);
  await assert.rejects(() => tv.setPartsDone(id, 5), /no-person/);
  await assert.rejects(() => alex.setPartsDone(id, -2), /bad-parts/);
  await assert.rejects(() => alex.setPartsDone(id, 2.5), /bad-parts/);
  await admin.setPartsDone(id, 99);
  t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.partsDone, t.partsDoneBy], [8, 'lead']);
  const item = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await admin.setStatus(item, 'in_progress');
  await assert.rejects(() => alex.setPartsDone(item, 1), /not-allowed/);
});

test('down time: a team member marks a machine down now and ends it; planning, back times and removing are the admin\'s', async () => {
  const { admin, alex, tv, store, now } = await apps();
  await assert.rejects(() => tv.addDowntime({ machine: 'CMM', reason: 'Calibration' }), /not-allowed/);
  await assert.rejects(() => tv.endDowntime('x'), /not-allowed/);
  for (const app of [alex, tv]) {
    await assert.rejects(() => app.addDowntime({ kind: 'planned', machine: 'CMM', from: iso(3, 8), to: iso(3, 12), reason: 'Maintenance' }), /not-allowed/);
    await assert.rejects(() => app.setDowntimeBack('x', null), /not-allowed/);
    await assert.rejects(() => app.removeDowntime('x'), /not-allowed/);
  }
  assert.equal(await store.getDoc('settings/downtime'), null);
  const id = await admin.addDowntime({ machine: 'CMM', reason: 'Breakdown', note: 'Air supply' });
  assert.deepEqual(alex.state.downtime.map((e) => [e.machine, e.from, e.to, e.reason, e.note, e.by]), [['CMM', iso(2, 10), null, 'Breakdown', 'Air supply', 'lead']]);
  await assert.rejects(() => admin.addDowntime({ machine: 'CMM', reason: 'Calibration' }), /bad-downtime/, 'already down');
  await assert.rejects(() => admin.setDowntimeBack(id, iso(2, 9)), /bad-downtime/);
  await admin.setDowntimeBack(id, iso(2, 15));
  assert.equal(downText(downNow(alex.state.downtime, 'CMM', now()), now()), 'Down — Breakdown, back 3:00 pm');
  now.advance(30);
  await admin.endDowntime(id);
  assert.equal(alex.state.downtime[0].to, iso(2, 10, 30));
  assert.equal(alex.state.downtime[0].endedBy, 'lead');
  assert.equal(downNow(alex.state.downtime, 'CMM', now()), null);
  assert.deepEqual(downPast(alex.state.downtime, 'CMM', now()).map((e) => e.id), [id]);
  // Planned ahead: Remove takes it off; End on one that hasn't started removes it too.
  const p1 = await admin.addDowntime({ kind: 'planned', machine: 'Atos Q', from: iso(3, 8), to: iso(3, 12), reason: 'Maintenance' });
  const p2 = await admin.addDowntime({ kind: 'planned', machine: 'Atos Q', from: iso(4, 8), to: iso(4, 12), reason: 'Maintenance' });
  await assert.rejects(() => admin.addDowntime({ kind: 'planned', machine: 'Atos Q', from: iso(4, 8), reason: 'Maintenance' }), /bad-downtime/);
  await admin.removeDowntime(p1);
  await admin.endDowntime(p2);
  assert.deepEqual(admin.state.downtime.map((e) => e.id), [id]);
  // A technician sees the breakdown first: they mark it down now, and end it when it is back.
  const byAlex = await alex.addDowntime({ machine: 'Atos C', reason: 'Breakdown' });
  assert.equal(admin.state.downtime.find((e) => e.id === byAlex).by, 'alex');
  now.advance(10);
  await alex.endDowntime(byAlex);
  assert.equal(admin.state.downtime.find((e) => e.id === byAlex).endedBy, 'alex');
  assert.deepEqual(admin.state.downtime.map((e) => e.id), [id, byAlex]);
});

test('down time goes into backups; restoring an older backup keeps the current down time', async () => {
  const { admin } = await apps();
  const id = await admin.addDowntime({ machine: 'Atos C', reason: 'Calibration', to: iso(2, 15) });
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(admin.state)));
  assert.equal(snap.downtime.list[0].id, id);
  await admin.removeDowntime(id);
  await admin.importSnapshot(snap);
  assert.equal(admin.state.downtime[0].id, id);
  const old = parseSnapshot(JSON.stringify({ ...snap, downtime: undefined }));
  assert.equal(old.error, undefined);
  assert.equal('downtime' in old, false);
  await admin.importSnapshot(old);
  assert.equal(admin.state.downtime[0].id, id, 'kept');
  assert.ok(parseSnapshot(JSON.stringify({ ...snap, downtime: { list: [{ id: '../x', machine: 'CMM', from: iso(2, 9) }] } })).error);
  assert.ok(parseSnapshot(JSON.stringify({ ...snap, downtime: { list: [{ id: 'x', machine: 'Lathe', from: iso(2, 9) }] } })).error);
});

test('1.4.0: a machine task\'s parts and reason can be corrected after it is added; a smaller count brings parts done down', async () => {
  const { admin, alex, store } = await apps();
  const id = await admin.addTask({ machine: 'CMM', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  await admin.setStatus(id, 'in_progress');
  await alex.setPartsDone(id, 6);
  await alex.updateCard(id, { parts: 4, reason: 'Re-check' });
  let t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.parts, t.reason, t.partsDone], [4, 'Re-check', 4]);
  await assert.rejects(() => admin.updateCard(id, { parts: 0 }), /bad-parts/);
  await assert.rejects(() => admin.updateCard(id, { parts: 2.5 }), /bad-parts/);
  await assert.rejects(() => admin.updateCard(id, { reason: 'Other' }), /bad-reason/);
  await admin.updateCard(id, { reason: 'Other', reasonOther: ' Supplier query ' });
  t = await store.getDoc(`tasks/${id}`);
  assert.deepEqual([t.reason, t.reasonOther], ['Other', 'Supplier query']);
  await admin.updateCard(id, { reason: 'First article' });
  assert.equal((await store.getDoc(`tasks/${id}`)).reasonOther, null);
  const item = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await assert.rejects(() => admin.updateCard(item, { parts: 3 }), /not-allowed/, 'Task List items have no parts');
});
