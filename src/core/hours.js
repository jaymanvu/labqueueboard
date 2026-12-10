// Lab working hours (settings/hours): the normal weekly hours, schedule changes and the machines that run
// unattended. Pure functions, local time; dates are 'YYYY-MM-DD' and times 'HH:MM'. Shared by the calendar
// forecast, time worked (core/time.js) and Stats.
import { MACHINES } from './constants.js';
import { fmtIsoDate } from './format.js';

const NORMAL_DAY = { start: '08:00', end: '16:30' };
/** Normal weekly hours, by JavaScript weekday (0 = Sunday): Mon-Fri 08:00-16:30, weekends off. */
export const DEFAULT_WEEK = { 0: null, 1: NORMAL_DAY, 2: NORMAL_DAY, 3: NORMAL_DAY, 4: NORMAL_DAY, 5: NORMAL_DAY, 6: null };
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 'HH:MM' -> minutes after midnight, or null. */
export function toMin(hhmm) {
  const m = TIME_RE.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const validTime = (s) => TIME_RE.test(s || '');
export function validDate(s) {
  if (!DATE_RE.test(s || '')) return false;
  const d = parseDate(s);
  return fmtIsoDate(d) === s;
}

/** A day's hours if they make sense ({start, end}, end after start), else null (= off). */
function cleanDay(v) {
  if (!v || typeof v !== 'object') return null;
  const s = toMin(v.start);
  const e = toMin(v.end);
  return s !== null && e !== null && e > s ? { start: v.start, end: v.end } : null;
}

/**
 * The settings/hours document as the app uses it. A missing document gives the normal hours
 * (Mon-Fri 08:00-16:30); in a saved week a missing or empty day is a day off.
 * `unattended` says which machines run on their own outside lab hours ("Runs unattended (count all hours)"):
 * their time worked counts every hour, not only the lab's working hours.
 * @returns {{week: Object<number, {start:string,end:string}|null>, changes: Array, unattended: Object<string, boolean>}}
 */
export function normalizeHours(doc) {
  const week = {};
  const saved = doc && doc.week && typeof doc.week === 'object' ? doc.week : null;
  for (let d = 0; d < 7; d++) week[d] = saved ? cleanDay(saved[d]) : DEFAULT_WEEK[d];
  const changes = (doc && Array.isArray(doc.changes) ? doc.changes : []).filter((c) => c && validDate(c.from)).map((c) => ({
    id: c.id,
    from: c.from,
    to: validDate(c.to) && c.to >= c.from ? c.to : c.from,
    machines: Array.isArray(c.machines) ? c.machines.filter((m) => MACHINES.includes(m)) : [],
    start: c.closed ? null : c.start ?? null,
    end: c.closed ? null : c.end ?? null,
    closed: Boolean(c.closed) || !cleanDay(c),
    note: c.note || '',
  }));
  const un = doc && doc.unattended && typeof doc.unattended === 'object' ? doc.unattended : {};
  const unattended = Object.fromEntries(MACHINES.map((m) => [m, un[m] === true]));
  return { week, changes, unattended };
}

/** True when the admin set this machine to "Runs unattended (count all hours)". */
export const runsUnattended = (hours, machine) => Boolean(hours && hours.unattended && hours.unattended[machine]);

/** True when a schedule change covers every machine (an empty list means all). */
export const allMachines = (machines) => !machines || !machines.length || MACHINES.every((m) => machines.includes(m));

/** Local midnight of 'YYYY-MM-DD'. */
export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 'YYYY-MM-DD' n days after the given one (local calendar days). */
export function addDays(iso, n) {
  const d = parseDate(iso);
  return fmtIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

/** Local time on a date at a number of minutes after midnight. */
export const atTime = (iso, min) => {
  const d = parseDate(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min);
};

const changeCovers = (c, date, machine) => c.from <= date && date <= (c.to || c.from) && (allMachines(c.machines) || c.machines.includes(machine));

/**
 * Working hours of one machine on one date: the weekly hours, unless a schedule change covers it
 * (the latest matching change wins).
 * @returns {{open: {start:number, end:number}|null, change: object|null}} minutes after midnight
 */
export function hoursOn(hours, date, machine) {
  let day = hours.week[parseDate(date).getDay()];
  let change = null;
  for (const c of hours.changes) {
    if (!changeCovers(c, date, machine)) continue;
    change = c;
    day = c.closed ? null : { start: c.start, end: c.end };
  }
  return { open: day ? { start: toMin(day.start), end: toMin(day.end) } : null, change };
}

/**
 * Minutes of a machine's lab working hours (weekly hours and schedule changes) inside [from, to) — e.g. how
 * much of a down time fell in working time. A night or a weekend counts 0.
 */
export function labMinutesIn(hours, machine, from, to) {
  const h = hours && hours.week ? hours : normalizeHours(hours);
  const a = from.getTime();
  const b = to.getTime();
  if (!(b > a)) return 0;
  let ms = 0;
  for (let date = fmtIsoDate(from); parseDate(date).getTime() < b; date = addDays(date, 1)) {
    const { open } = hoursOn(h, date, machine);
    if (!open) continue;
    const s = Math.max(a, atTime(date, open.start).getTime());
    const e = Math.min(b, atTime(date, open.end).getTime());
    if (e > s) ms += e - s;
  }
  return ms / 60000;
}


/** True when any machine has working hours on the date (the lab is open that day). */
export function labOpenOn(hours, date) {
  const h = hours && hours.week ? hours : normalizeHours(hours);
  return MACHINES.some((m) => hoursOn(h, date, m).open);
}

/**
 * The working day for a date that may fall on a closed day (a Sunday, Christmas): the last open day on or before
 * it, but never before `notBefore` (then the first open day after it). The date itself when the lab hours are open
 * then, or when no open day is found within two weeks.
 */
export function workingDayFor(hours, date, notBefore = null) {
  if (labOpenOn(hours, date)) return date;
  for (let i = 1; i <= 14; i++) {
    const back = addDays(date, -i);
    if (notBefore && back < notBefore) break;
    if (labOpenOn(hours, back)) return back;
  }
  for (let i = 1; i <= 14; i++) { const fwd = addDays(date, i); if (labOpenOn(hours, fwd)) return fwd; }
  return date;
}
