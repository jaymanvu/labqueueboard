// Machine down time: a machine marked Down now (maintenance, calibration, a breakdown…) or a down window
// planned ahead. Stored in settings/downtime as {list: [{id, machine, from, to, reason, note, by, at}]};
// from and to are ISO times, and to is null for "Down now" with no back time yet (down until the admin
// ends it). Pure functions; local time for everything shown.
import { MACHINES } from './constants.js';
import { fmtClock, fmtIsoDate, fmtMinutes } from './format.js';

export const DOWN_REASONS = ['Maintenance', 'Calibration', 'Breakdown', 'Other'];

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (d) => `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;

const validIso = (s) => typeof s === 'string' && Number.isFinite(Date.parse(s));

/** The settings/downtime document as the app uses it: valid entries only, oldest first. */
export function normalizeDowntime(doc) {
  const list = doc && Array.isArray(doc.list) ? doc.list : [];
  return list
    .filter((e) => e && typeof e.id === 'string' && MACHINES.includes(e.machine) && validIso(e.from) && (e.to === null || e.to === undefined || validIso(e.to)))
    .map((e) => ({
      id: e.id,
      machine: e.machine,
      from: e.from,
      to: e.to || null,
      reason: DOWN_REASONS.includes(e.reason) ? e.reason : 'Other',
      note: String(e.note || ''),
      by: e.by ?? null,
      at: e.at ?? null,
      endedBy: e.endedBy ?? null,
    }))
    .filter((e) => e.to === null || Date.parse(e.to) > Date.parse(e.from))
    .sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
}

/** 'YYYY-MM-DDTHH:MM' from a datetime-local box -> ISO time (local), or null. */
export function fromLocalInput(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** ISO time -> 'YYYY-MM-DDTHH:MM' for a datetime-local box. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${fmtIsoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Check new down time before it is saved; a plain-words problem, or null when it is fine.
 * kind 'now': down from now, `to` (ISO) optional. kind 'planned': `from` and `to` (ISO) both needed.
 */
export function downProblem({ kind, machine, from, to, reason, note }, list, now) {
  if (!MACHINES.includes(machine)) return 'Pick a machine.';
  if (!DOWN_REASONS.includes(reason)) return 'Pick a reason.';
  if (reason === 'Other' && !String(note || '').trim()) return 'Say what the down time is for.';
  const t = now.getTime();
  if (kind === 'now') {
    if (to && !validIso(to)) return 'The back time is not a real time.';
    if (to && Date.parse(to) <= t) return 'The back time must be later than now.';
    if (downNow(list, machine, now)) return `The ${machine} is already down. End that down time first.`;
    return null;
  }
  if (!validIso(from) || !validIso(to)) return 'Enter when the down time starts and when the machine is back.';
  if (Date.parse(to) <= Date.parse(from)) return 'The back time must be after the start.';
  if (Date.parse(to) <= t) return 'That time has passed, so it would not change anything. Check the times.';
  return null;
}

/** True when the entry covers the moment `now`. */
export const isActive = (e, now) => Date.parse(e.from) <= now.getTime() && (e.to === null || now.getTime() < Date.parse(e.to));

/** The machine's down time right now (the one that started last), or null. */
export function downNow(list, machine, now) {
  const on = (list || []).filter((e) => e.machine === machine && isActive(e, now));
  return on.length ? on[on.length - 1] : null;
}

/** Down time still to come for a machine (starts after now), soonest first. */
export const downAhead = (list, machine, now) => (list || []).filter((e) => e.machine === machine && Date.parse(e.from) > now.getTime());

/** Planned down time starting in the next few days (the TV and the team's whole board show these). */
export const SOON_DAYS = 5;
export const downSoon = (list, machine, now, days = SOON_DAYS) => downAhead(list, machine, now)
  .filter((e) => Date.parse(e.from) < now.getTime() + days * 86400000)
  .sort((a, b) => Date.parse(a.from) - Date.parse(b.from));

/** Down time that is over (ended), newest first. */
export const downPast = (list, machine, now) => (list || [])
  .filter((e) => e.machine === machine && e.to !== null && Date.parse(e.to) <= now.getTime())
  .sort((a, b) => Date.parse(b.from) - Date.parse(a.from));

/**
 * A machine's down windows that matter from `now` on, as Dates, in time order: {start, end (null = until
 * an admin ends it), entry}. Windows that are over are left out.
 */
export function downWindows(list, machine, now) {
  return (list || [])
    .filter((e) => e.machine === machine && (e.to === null || Date.parse(e.to) > now.getTime()))
    .map((e) => ({ start: new Date(e.from), end: e.to ? new Date(e.to) : null, entry: e }))
    .sort((a, b) => a.start - b.start);
}

/** "2:00 pm" when it is the same day as `now`, else "Thu 3 Dec, 2:00 pm". */
export function whenWords(iso, now) {
  const d = new Date(iso);
  return fmtIsoDate(d) === fmtIsoDate(now) ? fmtClock(d) : `${dayWords(d)}, ${fmtClock(d)}`;
}

const reasonWords = (e) => (e.reason === 'Other' ? (e.note || 'Other') : e.reason);

/**
 * The machine's down state in a few words, the same on the board, the team view, the TV and the calendar:
 * "Down — Calibration, back 2:00 pm" or "Down — Breakdown, back time not known".
 */
export function downText(e, now) {
  if (!e) return '';
  return `Down — ${reasonWords(e)}, ${e.to ? `back ${whenWords(e.to, now)}` : 'back time not known'}`;
}

/** "Planned down — Maintenance, Thu 3 Dec, 8:00 am to 12:00 pm". */
export function plannedText(e, now) {
  return `Planned down — ${reasonWords(e)}, ${whenWords(e.from, now)} to ${whenWords(e.to, new Date(e.from))}`;
}

/** A past entry for the list: "Tue 1 Dec, 8:00 am – 11:30 am (3 h 30 min)". */
export function pastText(e) {
  const a = new Date(e.from);
  const b = new Date(e.to);
  const end = fmtIsoDate(a) === fmtIsoDate(b) ? fmtClock(b) : `${dayWords(b)}, ${fmtClock(b)}`;
  return `${dayWords(a)}, ${fmtClock(a)} – ${end} (${fmtMinutes((b - a) / 60000)})`;
}
