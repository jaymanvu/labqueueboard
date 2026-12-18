// Calendar View: lab working hours and the forecast of how far out each machine's queue reaches.
// Pure functions, local time throughout; dates are 'YYYY-MM-DD' and times 'HH:MM'.
import { MACHINES, UNASSIGNED } from './constants.js';
import { fmtIsoDate, fmtClock, fmtHhmm } from './format.js';
import { orderQueue, isDone } from './tasks.js';
import { timeLeft } from './estimate.js';
import { downWindows, downNow } from './downtime.js';
import {
  DEFAULT_WEEK, toMin, validTime, validDate, normalizeHours, allMachines, parseDate, addDays, atTime as at, hoursOn, labMinutesIn,
} from './hours.js';

export { DEFAULT_WEEK, toMin, validTime, validDate, normalizeHours, allMachines, parseDate, addDays, hoursOn, labMinutesIn };

/** How far ahead the forecast looks (about 4 months). */
export const HORIZON_DAYS = 122;

/** Weekdays in the order the lab reads them (Monday first). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Check a schedule change before it is saved. Returns a plain-words problem, or null when it is fine.
 * @param {{from, to, machines, start, end, closed}} c
 */
export function changeProblem(c, today = null) {
  if (!validDate(c.from)) return 'Pick the first date.';
  if (c.to && !validDate(c.to)) return 'The last date is not a real date.';
  if (c.to && c.to < c.from) return 'The last date is before the first date.';
  // A change that is over can never move the forecast, so there is nothing to add.
  if (today && (c.to || c.from) < today) return 'That date has passed, so it would not change anything. Check the dates.';
  if (!Array.isArray(c.machines) || c.machines.some((m) => !MACHINES.includes(m))) return 'Pick which machines this is for.';
  if (!c.closed) {
    if (!validTime(c.start) || !validTime(c.end)) return 'Enter a start and an end time, or choose Closed.';
    if (toMin(c.end) <= toMin(c.start)) return 'The end time must be after the start time.';
  }
  return null;
}

/** True when two weekly-hours tables ({0..6: {start,end}|null}) give the same hours every day. */
export function sameWeek(a, b) {
  const day = (w, d) => (w && w[d] ? `${w[d].start}-${w[d].end}` : 'off');
  for (let d = 0; d < 7; d++) if (day(a, d) !== day(b, d)) return false;
  return true;
}

/** Problem with a weekly-hours table ({0..6: {start,end}|null}), or null. */
export function weekProblem(week) {
  for (let d = 0; d < 7; d++) {
    const v = week[d];
    if (v === null || v === undefined) continue;
    if (!validTime(v.start) || !validTime(v.end)) return `Enter a start and an end time for ${DAY_NAMES[d]}, or mark it off.`;
    if (toMin(v.end) <= toMin(v.start)) return `On ${DAY_NAMES[d]} the end time must be after the start time.`;
  }
  return null;
}

/** Schedule changes that touch a date (for any machine), in the order they were added. */
export const changesOn = (hours, date) => hours.changes.filter((c) => c.from <= date && date <= (c.to || c.from));

/**
 * The calendar days from `start` for `count` days: each machine's hours, the span the day column
 * shows (earliest start to latest end over all machines, null when every machine is closed) and the
 * schedule changes on it.
 */
export function calendarDays(hours, start, count = HORIZON_DAYS) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const date = addDays(start, i);
    const open = {};
    let span = null;
    for (const m of MACHINES) {
      open[m] = hoursOn(hours, date, m).open;
      if (open[m]) span = span ? { start: Math.min(span.start, open[m].start), end: Math.max(span.end, open[m].end) } : { ...open[m] };
    }
    out.push({ date, dow: parseDate(date).getDay(), open, span, changes: changesOn(hours, date) });
  }
  return out;
}

/**
 * Lay `minutes` of work into one machine's working time from `from` on, never past `limit`, skipping the
 * machine's down windows ({start, end|null}, in time order). A down window with no end (down until an
 * admin ends it) stops the work: `blocked` is then true and the rest can't be placed.
 * @returns {{segments: Array<{date, start: Date, end: Date}>, end: Date, left: number, blocked: boolean}} left = minutes that didn't fit
 */
function lay(hours, machine, from, minutes, limit, down = []) {
  const segments = [];
  let cursor = from;
  let left = minutes;
  let date = fmtIsoDate(cursor);
  while (cursor < limit) {
    const { open } = hoursOn(hours, date, machine);
    if (open) {
      const winStart = at(date, open.start);
      const winEnd = at(date, open.end);
      if (cursor < winStart) cursor = winStart;
      while (cursor < winEnd) {
        const d = down.find((w) => w.start <= cursor && (w.end === null || cursor < w.end));
        if (d) {
          if (d.end === null) return { segments, end: cursor, left, blocked: true };
          cursor = d.end;
          continue;
        }
        if (left <= 0) return { segments, end: cursor, left: 0, blocked: false };
        const next = down.find((w) => w.start > cursor);
        const stop = next && next.start < winEnd ? next.start : winEnd;
        const take = Math.min(left, (stop - cursor) / 60000);
        const end = new Date(cursor.getTime() + take * 60000);
        segments.push({ date, start: cursor, end });
        cursor = end;
        left -= take;
        if (left <= 1e-9) return { segments, end: cursor, left: 0, blocked: false };
      }
    }
    date = addDays(date, 1);
    cursor = parseDate(date) > cursor ? parseDate(date) : cursor;
  }
  return { segments, end: limit, left, blocked: false };
}

/**
 * Minutes a task still needs: its estimate, or for an In progress task the estimate minus the time
 * already worked, never below 0 (the shared timeLeft rule). Null when the task has no estimate.
 */
export function remainingMinutes(task, estimate, now, downtime = null, hours = null) {
  return timeLeft(task, estimate, now, downtime, hours).minutes;
}

/**
 * Forecast of each machine's live queue laid end to end in working time from `now`, around each machine's
 * down time (`downtime`: the settings/downtime list, see core/downtime.js).
 * @param {{tasks, completions?, hours, now: Date, estimateOf: (task) => number|null, days?: number, downtime?: Array}} opts
 * @returns {{start: string, end: Date, days: Array, machines: Object<string, {
 *   blocks: Array<{task, id, estimate, minutes, start: Date|null, end: Date|null, segments, noEstimate, beyond, unknown, running, over}>,
 *   totalMinutes: number, bookedUntil: Date|null, beyond: boolean, unknown: boolean, down: object|null,
 *   downWindows: Array<{start: Date, end: Date|null, entry}>}>}}
 *   bookedUntil: when the last task should finish (null for an empty queue, when it is past the horizon,
 *   or when it is unknown because the machine is down with no back time: `unknown`, and those blocks have
 *   `unknown` set with no start or end).
 */
export function forecast({ tasks, completions = {}, hours: rawHours, now, estimateOf, days = HORIZON_DAYS, downtime = [] }) {
  const hours = rawHours && rawHours.week ? rawHours : normalizeHours(rawHours);
  const start = fmtIsoDate(now);
  const limit = parseDate(addDays(start, days));
  const live = tasks.filter((t) => !isDone(t, completions).done);
  const machines = {};
  for (const m of MACHINES) {
    const blocks = [];
    const down = downWindows(downtime, m, now);
    let cursor = now;
    let total = 0;
    let beyond = false;
    let unknown = false;
    for (const task of orderQueue(live, m)) {
      const estimate = estimateOf(task);
      const left = timeLeft(task, estimate, now, downtime, hours);
      const minutes = left.minutes;
      const noEstimate = minutes === null;
      total += noEstimate ? 0 : minutes;
      if (unknown) {
        blocks.push({ task, id: task.id, estimate: estimate ?? null, minutes: noEstimate ? 0 : minutes, start: null, end: null, segments: [], noEstimate, beyond: false, unknown: true, running: left.running, over: left.over, worked: left.worked, basis: left.basis, paused: Boolean(left.paused), stopped: Boolean(left.stopped), ...(left.progress ? { progress: left.progress } : {}) });
        continue;
      }
      // Where the next working minute is: a block with no time sits there with no length.
      const placed = lay(hours, m, cursor, noEstimate ? 0 : minutes, limit, down);
      if (placed.blocked) {
        // Down with no back time: this task (and everything after it) can't be given a finish.
        unknown = true;
        blocks.push({ task, id: task.id, estimate: estimate ?? null, minutes: noEstimate ? 0 : minutes, start: placed.segments.length ? placed.segments[0].start : null, end: null, segments: placed.segments, noEstimate, beyond: false, unknown: true, running: left.running, over: left.over, worked: left.worked, basis: left.basis, paused: Boolean(left.paused), stopped: Boolean(left.stopped), ...(left.progress ? { progress: left.progress } : {}) });
        continue;
      }
      const startAt = placed.segments.length ? placed.segments[0].start : placed.end;
      const late = beyond || placed.left > 1e-9 || startAt >= limit;
      blocks.push({
        task, id: task.id, estimate: estimate ?? null, minutes: noEstimate ? 0 : minutes,
        start: startAt, end: late ? null : placed.end, segments: placed.segments, noEstimate, beyond: late, unknown: false,
        running: left.running, over: left.over, worked: left.worked, basis: left.basis, paused: Boolean(left.paused), stopped: Boolean(left.stopped), ...(left.progress ? { progress: left.progress } : {}),
      });
      if (late) beyond = true;
      cursor = placed.end;
    }
    const last = blocks.length ? blocks[blocks.length - 1] : null;
    machines[m] = {
      blocks, totalMinutes: total, bookedUntil: last && !beyond && !unknown ? last.end : null, beyond: beyond && !unknown, unknown,
      down: downNow(downtime, m, now), downWindows: down,
    };
  }
  // Unassigned (no machine yet, 1.5.0): not on any machine's line. Its total, as if one person did it all from now in
  // the lab's hours (all-machine schedule changes only), so the Calendar can show how much is waiting to be routed.
  const waiting = orderQueue(live, UNASSIGNED);
  let uTotal = 0;
  let uNone = 0;
  for (const task of waiting) { const e = estimateOf(task); if (e == null) uNone += 1; else uTotal += e; }
  const uPlaced = waiting.length && uTotal > 0 ? lay(hours, UNASSIGNED, now, uTotal, limit, []) : null;
  const unassigned = {
    tasks: waiting, totalMinutes: uTotal, noEstimate: uNone,
    segments: uPlaced ? uPlaced.segments : [], end: uPlaced && uPlaced.left <= 1e-9 ? uPlaced.end : null,
    beyond: Boolean(uPlaced && uPlaced.left > 1e-9),
  };
  return { start, end: limit, days: calendarDays(hours, start, days), machines, unassigned };
}

/** "Wed 2 Dec" for a Date or 'YYYY-MM-DD'. */
export function fmtDay(v) {
  const d = typeof v === 'string' ? parseDate(v) : v;
  return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

/** "2:30 pm" (the lab's 12-hour clock, as everywhere in the app). */
export const fmtTime12 = fmtClock;

/** "Wed 2 Dec, 2:30 pm". */
export const fmtWhen = (d) => `${fmtDay(d)}, ${fmtClock(d)}`;

/**
 * A machine's forecast in a few words, the same on the Calendar View and the TV:
 * "Nothing booked", "Booked past the next 4 months", "Finish unknown while down" (down with no back time)
 * or "Booked until Wed 2 Dec, 2:30 pm".
 */
export function untilText(fm) {
  if (!fm || !fm.blocks.length) return 'Nothing booked';
  if (fm.unknown) return 'Finish unknown while down';
  if (fm.beyond) return 'Booked past the next 4 months';
  return `Booked until ${fmtWhen(fm.bookedUntil)}`;
}

/** "2 Dec" or "2–5 Dec" or "30 Dec – 2 Jan" for a schedule change's dates. */
export function fmtRange(from, to) {
  const a = parseDate(from);
  if (!to || to === from) return `${DAY_SHORT[a.getDay()]} ${a.getDate()} ${MONTH_SHORT[a.getMonth()]} ${a.getFullYear()}`;
  const b = parseDate(to);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${MONTH_SHORT[a.getMonth()]} ${a.getFullYear()}`;
  return `${a.getDate()} ${MONTH_SHORT[a.getMonth()]}${a.getFullYear() === b.getFullYear() ? '' : ` ${a.getFullYear()}`} – ${b.getDate()} ${MONTH_SHORT[b.getMonth()]} ${b.getFullYear()}`;
}

/** "All machines" or "Atos Q, CMM". */
export const machinesLabel = (machines) => (allMachines(machines) ? 'All machines' : MACHINES.filter((m) => machines.includes(m)).join(', '));

/** "8:00 am – 4:30 pm" for a day's {start, end} ('HH:MM'), or "Off". */
export const dayHoursLabel = (h) => (h ? `${fmtHhmm(h.start)} – ${fmtHhmm(h.end)}` : 'Off');

/** "6:00 am – 10:00 pm" or "Closed" for a schedule change. */
export const changeHoursLabel = (c) => (c.closed ? 'Closed' : dayHoursLabel(c));
