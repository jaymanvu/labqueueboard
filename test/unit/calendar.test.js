import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  forecast, normalizeHours, hoursOn, calendarDays, remainingMinutes, changeProblem, weekProblem,
  fmtWhen, fmtRange, addDays, DEFAULT_WEEK, HORIZON_DAYS, sameWeek, untilText, dayHoursLabel, changeHoursLabel,
} from '../../src/core/calendar.js';
import { timeLeft, queueMinutes } from '../../src/core/estimate.js';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';

// Local times (the app uses the PC's own time zone). 2 Dec 2026 is a Wednesday.
const local = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const WED = local(2, 10, 0);
const task = (id, machine, est, extra = {}) => ({ id, machine, status: 'waiting', rank: Number(id.replace(/\D/g, '')) || 1, est, statusLog: [], ...extra });
const estimateOf = (t) => t.est ?? null;
const run = (tasks, { hours = null, now = WED, completions = {} } = {}) => forecast({ tasks, completions, hours, now, estimateOf });

test('missing hours document: Mon-Fri 08:00-16:30, weekends off', () => {
  const h = normalizeHours(null);
  assert.deepEqual(h.week, DEFAULT_WEEK);
  assert.deepEqual(h.changes, []);
  assert.deepEqual(hoursOn(h, '2026-12-02', 'CMM').open, { start: 480, end: 990 });
  assert.equal(hoursOn(h, '2026-12-05', 'CMM').open, null); // Saturday
  assert.equal(hoursOn(h, '2026-12-06', 'Atos Q').open, null); // Sunday
});

test('a saved week with a day missing treats that day as off', () => {
  const h = normalizeHours({ week: { 1: { start: '07:00', end: '15:00' } }, changes: [] });
  assert.deepEqual(hoursOn(h, '2026-11-30', 'CMM').open, { start: 420, end: 900 });
  assert.equal(hoursOn(h, '2026-12-01', 'CMM').open, null);
});

test('tasks are laid end to end from now in queue order', () => {
  const f = run([task('t2', 'CMM', 60), task('t1', 'CMM', 30), task('u9', 'CMM', 15, { urgent: true })]);
  const cmm = f.machines.CMM;
  assert.deepEqual(cmm.blocks.map((b) => b.id), ['u9', 't1', 't2']);
  assert.deepEqual(cmm.blocks.map((b) => [b.start.getHours() * 60 + b.start.getMinutes(), b.end.getHours() * 60 + b.end.getMinutes()]), [[600, 615], [615, 645], [645, 705]]);
  assert.equal(cmm.totalMinutes, 105);
  assert.deepEqual(cmm.bookedUntil, local(2, 11, 45));
  assert.equal(f.machines['Atos Q'].bookedUntil, null);
  assert.equal(f.machines['Atos Q'].blocks.length, 0);
});

test('a block longer than the rest of the day is split and continues next working morning', () => {
  const f = run([task('t1', 'Atos Q', 600)]); // 10:00 Wed: 390 min today, 210 min Thursday
  const b = f.machines['Atos Q'].blocks[0];
  assert.deepEqual(b.segments.map((s) => [s.date, s.start.getHours() * 60 + s.start.getMinutes(), s.end.getHours() * 60 + s.end.getMinutes()]),
    [['2026-12-02', 600, 990], ['2026-12-03', 480, 690]]);
  assert.deepEqual(b.end, local(3, 11, 30));
});

test('weekends are skipped', () => {
  const fri = local(4, 15, 30); // Friday 15:30, one hour left today
  const f = run([task('t1', 'CMM', 120)], { now: fri });
  const b = f.machines.CMM.blocks[0];
  assert.deepEqual(b.segments.map((s) => s.date), ['2026-12-04', '2026-12-07']);
  assert.deepEqual(b.end, local(7, 9, 0)); // Monday 09:00
});

test('starting outside working hours begins at the next opening', () => {
  const f = run([task('t1', 'CMM', 30)], { now: local(5, 11, 0) }); // Saturday
  assert.deepEqual(f.machines.CMM.blocks[0].start, local(7, 8, 0));
  const g = run([task('t1', 'CMM', 30)], { now: local(2, 6, 15) }); // before opening
  assert.deepEqual(g.machines.CMM.blocks[0].start, local(2, 8, 0));
});

test('a longer shift for one machine only moves that machine', () => {
  const tasks = [task('a1', 'Atos Q', 600), task('c1', 'CMM', 600)];
  const hours = { week: DEFAULT_WEEK, changes: [{ id: 'x', from: '2026-12-02', to: '2026-12-02', machines: ['CMM'], start: '06:00', end: '22:00', closed: false, note: 'Long shift' }] };
  const f = run(tasks, { hours });
  assert.deepEqual(f.machines.CMM.bookedUntil, local(2, 20, 0)); // 10:00 + 600 min, all today
  assert.deepEqual(f.machines['Atos Q'].bookedUntil, local(3, 11, 30)); // normal hours
  assert.equal(hoursOn(normalizeHours(hours), '2026-12-02', 'CMM').change.note, 'Long shift');
  assert.equal(hoursOn(normalizeHours(hours), '2026-12-02', 'Atos C').change, null);
});

test('a closed day is skipped; the latest matching change wins', () => {
  const closed = { id: 'x', from: '2026-12-03', to: '2026-12-03', machines: [], closed: true, note: 'Stocktake' };
  const f = run([task('t1', 'CMM', 600)], { hours: { week: DEFAULT_WEEK, changes: [closed] } });
  assert.deepEqual(f.machines.CMM.blocks[0].segments.map((s) => s.date), ['2026-12-02', '2026-12-04']);
  assert.deepEqual(f.machines.CMM.bookedUntil, local(4, 11, 30));
  // A later change that opens the CMM on that day again wins for the CMM only.
  const reopen = { id: 'y', from: '2026-12-01', to: '2026-12-05', machines: ['CMM'], start: '08:00', end: '16:30', closed: false, note: '' };
  const h = normalizeHours({ week: DEFAULT_WEEK, changes: [closed, reopen] });
  assert.deepEqual(hoursOn(h, '2026-12-03', 'CMM').open, { start: 480, end: 990 });
  assert.equal(hoursOn(h, '2026-12-03', 'Atos Q').open, null);
  assert.deepEqual(hoursOn(h, '2026-12-05', 'CMM').open, { start: 480, end: 990 }); // a working Saturday
});

test('an in-progress task needs only its remaining time (never below 0)', () => {
  const log = [{ status: 'waiting', at: local(2, 8, 0).toISOString() }, { status: 'in_progress', at: local(2, 9, 0).toISOString() }];
  const running = task('r1', 'Atos C', 90, { status: 'in_progress', statusLog: log });
  assert.equal(remainingMinutes(running, 90, WED), 30);
  assert.equal(remainingMinutes(running, 40, WED), 0); // was a made-up 5 min; now 0 and flagged over (r2 #4)
  assert.equal(remainingMinutes(running, null, WED), null);
  assert.equal(remainingMinutes(task('w', 'CMM', 90), 90, WED), 90);
  const f = run([running, task('w2', 'Atos C', 20)]);
  assert.deepEqual(f.machines['Atos C'].blocks.map((b) => b.minutes), [30, 20]);
  assert.deepEqual(f.machines['Atos C'].bookedUntil, local(2, 10, 50));
});

test('r2 #4 #17 #20: one rule for time left on a running task, used by the forecast and every total', () => {
  const log = [{ status: 'waiting', at: local(2, 8, 0).toISOString() }, { status: 'in_progress', at: local(2, 9, 0).toISOString() }];
  const running = task('r1', 'CMM', 70, { status: 'in_progress', statusLog: log }); // 60 min worked by 10:00
  assert.deepEqual(timeLeft(running, 70, WED), { minutes: 10, worked: 60, over: 0, running: true });
  assert.deepEqual(timeLeft(running, 24, WED), { minutes: 0, worked: 60, over: 36, running: true });
  assert.deepEqual(timeLeft(task('w', 'CMM', 30), 30, WED), { minutes: 30, worked: 0, over: 0, running: false });
  assert.equal(timeLeft(running, null, WED).minutes, null);
  // Paused time doesn't count as worked.
  const paused = [...log, { status: 'paused', at: local(2, 9, 30).toISOString() }, { status: 'in_progress', at: local(2, 9, 50).toISOString() }];
  assert.equal(timeLeft({ ...running, statusLog: paused }, 70, WED).worked, 40);
  // The queue total (board, team, TV) is the forecast's total (Calendar View).
  const tasks = [running, task('w1', 'CMM', 30), task('w2', 'CMM', null), task('w3', 'CMM', 45)];
  assert.equal(queueMinutes(tasks, estimateOf, WED), 85);
  const f = run(tasks);
  assert.equal(f.machines.CMM.totalMinutes, 85);
  // An overrun running task takes no more time: the next one starts now; the block is marked over.
  const over = run([{ ...running, est: 24 }, task('w1', 'CMM', 30)]);
  const [a, b] = over.machines.CMM.blocks;
  assert.deepEqual([a.minutes, a.over, a.running, a.segments.length], [0, 36, true, 0]);
  assert.deepEqual(a.start, WED);
  assert.deepEqual(b.start, WED);
  assert.equal(over.machines.CMM.totalMinutes, 30);
});

test('r2 #21: the Booked until words are shared by the Calendar View and the TV', () => {
  assert.equal(untilText(run([]).machines.CMM), 'Nothing booked');
  assert.equal(untilText(run([task('t1', 'CMM', 60)]).machines.CMM), 'Booked until Wed 2 Dec, 11:00 am');
  assert.equal(untilText(run([task('t1', 'CMM', 1000000)]).machines.CMM), 'Booked past the next 4 months');
});

test('r2 #9: a schedule change that is already over is refused; one still running or ahead is fine', () => {
  const today = '2026-12-02';
  assert.equal(changeProblem({ from: '2026-10-12', to: '2026-10-12', machines: [], closed: true }, today), 'That date has passed, so it would not change anything. Check the dates.');
  assert.equal(changeProblem({ from: '2026-12-01', to: '2026-12-01', machines: [], closed: true }, today), 'That date has passed, so it would not change anything. Check the dates.');
  assert.equal(changeProblem({ from: '2026-11-30', to: '2026-12-04', machines: [], closed: true }, today), null);
  assert.equal(changeProblem({ from: '2026-12-02', machines: [], closed: true }, today), null);
  assert.equal(changeProblem({ from: '2026-10-12', machines: [], closed: true }), null, 'no date check without today');
});

test('r2 #2: sameWeek tells a weekly-hours draft from the saved hours', () => {
  assert.equal(sameWeek(DEFAULT_WEEK, structuredClone(DEFAULT_WEEK)), true);
  assert.equal(sameWeek(DEFAULT_WEEK, { ...DEFAULT_WEEK, 5: null }), false);
  assert.equal(sameWeek(DEFAULT_WEEK, { ...DEFAULT_WEEK, 1: { start: '07:00', end: '16:30' } }), false);
  assert.equal(sameWeek({ ...DEFAULT_WEEK, 6: undefined }, DEFAULT_WEEK), true);
});

test('r2 #33: lab hours read on the 12-hour clock, like every other time in the app', () => {
  assert.equal(dayHoursLabel({ start: '08:00', end: '16:30' }), '8:00 am – 4:30 pm');
  assert.equal(dayHoursLabel(null), 'Off');
  assert.equal(changeHoursLabel({ closed: false, start: '06:00', end: '22:00' }), '6:00 am – 10:00 pm');
  assert.equal(changeHoursLabel({ closed: true }), 'Closed');
});

test('paused and in-progress go first; finished tasks are left out', () => {
  const f = run([
    task('w1', 'CMM', 10), task('p1', 'CMM', 10, { status: 'paused' }), task('d1', 'CMM', 10, { status: 'done' }),
    task('c1', 'CMM', 10, { assignee: 'alex' }),
  ], { completions: { alex: { c1: local(2, 9, 0).toISOString() } } });
  assert.deepEqual(f.machines.CMM.blocks.map((b) => b.id), ['p1', 'w1']);
});

test('a task with no estimate is marked and takes no time', () => {
  const f = run([task('t1', 'CMM', 30), task('t2', 'CMM', null), task('t3', 'CMM', 30)]);
  const [a, b, c] = f.machines.CMM.blocks;
  assert.equal(b.noEstimate, true);
  assert.equal(b.minutes, 0);
  assert.deepEqual(b.start, a.end);
  assert.deepEqual(c.start, a.end);
  assert.equal(f.machines.CMM.totalMinutes, 60);
});

test('work past the 4-month horizon is flagged beyond', () => {
  const f = run([task('t1', 'CMM', 60), task('t2', 'CMM', 100000), task('t3', 'CMM', 30)]);
  const [a, b, c] = f.machines.CMM.blocks;
  assert.equal(a.beyond, false);
  assert.equal(b.beyond, true);
  assert.equal(b.end, null);
  assert.equal(c.beyond, true);
  assert.equal(f.machines.CMM.beyond, true);
  assert.equal(f.machines.CMM.bookedUntil, null);
  assert.ok(b.segments.at(-1).end <= f.end);
  assert.equal(f.days.length, HORIZON_DAYS);
  assert.equal(f.days[0].date, '2026-12-02');
  assert.equal(f.days.at(-1).date, addDays('2026-12-02', HORIZON_DAYS - 1));
});

test('a lab closed for good puts everything beyond the horizon without hanging', () => {
  const week = { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
  const f = run([task('t1', 'CMM', 30)], { hours: { week, changes: [] } });
  assert.equal(f.machines.CMM.blocks[0].beyond, true);
  assert.equal(f.machines.CMM.bookedUntil, null);
});

test('calendar days: each machine\'s hours, the shown span and the day\'s changes', () => {
  const hours = normalizeHours({ week: DEFAULT_WEEK, changes: [{ id: 'x', from: '2026-12-05', machines: ['CMM'], start: '09:00', end: '13:00', note: 'Saturday shift' }] });
  const days = calendarDays(hours, '2026-12-04', 3);
  assert.deepEqual(days.map((d) => d.span), [{ start: 480, end: 990 }, { start: 540, end: 780 }, null]);
  assert.equal(days[1].open['Atos Q'], null);
  assert.deepEqual(days[1].changes.map((c) => c.note), ['Saturday shift']);
});

test('schedule change and weekly hours checks use plain words', () => {
  assert.equal(changeProblem({ from: '2026-12-03', to: '2026-12-03', machines: [], closed: true }), null);
  assert.equal(changeProblem({ from: '2026-12-03', to: '2026-12-01', machines: [], closed: true }), 'The last date is before the first date.');
  assert.equal(changeProblem({ from: '', machines: [], closed: true }), 'Pick the first date.');
  assert.equal(changeProblem({ from: '2026-12-03', machines: ['Lathe'], closed: true }), 'Pick which machines this is for.');
  assert.equal(changeProblem({ from: '2026-12-03', machines: [], start: '16:00', end: '08:00' }), 'The end time must be after the start time.');
  assert.equal(weekProblem({ ...DEFAULT_WEEK, 1: { start: '09:00', end: '' } }), 'Enter a start and an end time for Monday, or mark it off.');
  assert.equal(weekProblem(DEFAULT_WEEK), null);
});

test('dates read en-GB style', () => {
  assert.equal(fmtWhen(local(2, 14, 30)), 'Wed 2 Dec, 2:30 pm');
  assert.equal(fmtWhen(local(3, 0, 5)), 'Thu 3 Dec, 12:05 am');
  assert.equal(fmtRange('2026-12-03'), 'Thu 3 Dec 2026');
  assert.equal(fmtRange('2026-12-03', '2026-12-05'), '3–5 Dec 2026');
  assert.equal(fmtRange('2026-12-30', '2027-01-02'), '30 Dec 2026 – 2 Jan 2027');
});

// ---- app actions ----
async function apps() {
  const store = createMemoryAdapter();
  const now = () => new Date('2026-12-02T09:00:00Z');
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now });
  await Promise.all([admin.ready, team.ready, tv.ready]);
  return { store, admin, team, tv };
}

test('lab hours: only the admin can change them', async () => {
  const { store, admin, team, tv } = await apps();
  const week = { ...DEFAULT_WEEK, 6: { start: '08:00', end: '12:00' } };
  for (const app of [team, tv]) {
    await assert.rejects(() => app.setWeekHours(week), /not-allowed/);
    await assert.rejects(() => app.addHoursChange({ from: '2026-12-03', closed: true }), /not-allowed/);
    await assert.rejects(() => app.removeHoursChange('x'), /not-allowed/);
  }
  assert.equal(await store.getDoc('settings/hours'), null);
  const id = await admin.addHoursChange({ from: '2026-12-03', machines: ['CMM'], start: '06:00', end: '20:00', note: 'Long shift' });
  assert.deepEqual(team.state.hours.changes, [{ id, from: '2026-12-03', to: '2026-12-03', machines: ['CMM'], start: '06:00', end: '20:00', closed: false, note: 'Long shift' }]);
  assert.deepEqual(team.state.hours.week, DEFAULT_WEEK);
  await assert.rejects(() => team.removeHoursChange(id), /not-allowed/);
  await admin.setWeekHours(week);
  assert.deepEqual(team.state.hours.week[6], { start: '08:00', end: '12:00' });
  assert.equal(team.state.hours.changes.length, 1, 'changing the week keeps the schedule changes');
  await admin.removeHoursChange(id);
  assert.deepEqual(admin.state.hours.changes, []);
});

test('lab hours: bad input is refused; all three machines are stored as all', async () => {
  const { admin } = await apps();
  await assert.rejects(() => admin.addHoursChange({ from: '2026-12-03', start: '16:00', end: '08:00' }), /bad-hours/);
  await assert.rejects(() => admin.setWeekHours({ ...DEFAULT_WEEK, 1: { start: '17:00', end: '08:00' } }), /bad-hours/);
  await admin.addHoursChange({ from: '2026-12-24', to: '2026-12-31', machines: ['Atos Q', 'Atos C', 'CMM'], closed: true, start: '08:00', end: '10:00' });
  const [c] = admin.state.hours.changes;
  assert.deepEqual([c.machines, c.closed, c.start, c.end], [[], true, null, null]);
});

test('lab hours go into backups and come back on restore; older backups keep the current hours', async () => {
  const { admin } = await apps();
  const id = await admin.addHoursChange({ from: '2026-12-03', closed: true, note: 'Stocktake' });
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(admin.state)));
  assert.equal(snap.hours.changes[0].id, id);
  await admin.removeHoursChange(id);
  await admin.importSnapshot(snap);
  assert.equal(admin.state.hours.changes[0].note, 'Stocktake');
  const old = parseSnapshot(JSON.stringify({ ...snap, hours: undefined }));
  assert.equal(old.error, undefined);
  assert.equal('hours' in old, false);
  await admin.importSnapshot(old);
  assert.equal(admin.state.hours.changes[0].note, 'Stocktake');
  assert.ok(parseSnapshot(JSON.stringify({ ...snap, hours: { changes: [{ id: '../x', from: '2026-12-03' }] } })).error);
});
