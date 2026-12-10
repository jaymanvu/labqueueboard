import { labMinutesIn, normalizeHours, runsUnattended } from './hours.js';

/**
 * The spans a machine was down, as [startMs, endMs] (end Infinity = still down with no back time), from the
 * machine down time list (settings/downtime). Used to leave down time out of the time worked on a task.
 */
export function downSpans(downtime, machine) {
  const out = [];
  for (const e of downtime || []) {
    if (!e || e.machine !== machine) continue;
    const a = Date.parse(e.from);
    const b = e.to ? Date.parse(e.to) : Infinity;
    if (Number.isFinite(a) && b > a) out.push([a, b]);
  }
  return out;
}

/** The parts of [a, b) not covered by any of the spans, as [start, end] pairs in time order. */
function minusSpans(a, b, spans) {
  if (b <= a) return [];
  const cut = spans.map(([s, e]) => [Math.max(s, a), Math.min(e, b)]).filter(([s, e]) => e > s).sort((x, y) => x[0] - y[0]);
  const out = [];
  let reach = a;
  for (const [s, e] of cut) {
    if (s > reach) out.push([reach, s]);
    if (e > reach) reach = e;
  }
  if (b > reach) out.push([reach, b]);
  return out;
}

/**
 * Time worked, the one rule for every screen: minutes spent In progress up to `until`, leaving out
 *  - paused or waiting spans,
 *  - the time the machine was down (`downtime`: the settings/downtime list; a job doesn't run on a machine that
 *    is down), and
 *  - when the lab hours are given (`hours`: settings/hours), everything outside the machine's lab working hours
 *    (weekly hours and schedule changes, as the calendar forecast uses them): a job left In progress over a night
 *    or a weekend is not worked on. A machine set to "Runs unattended (count all hours)" counts every hour.
 * Gives time left, "over by", and the actual time in History and Stats. Null when the task was never In progress.
 * Without `hours` it counts clock time (older callers and records folded before this rule).
 */
export function actualMinutes(statusLog, until, { downtime = null, machine = null, hours = null } = {}) {
  if (!Array.isArray(statusLog)) return null;
  const log = [...statusLog].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const spans = downtime && machine ? downSpans(downtime, machine) : [];
  const lab = hours && machine && !runsUnattended(hours, machine) ? (hours.week ? hours : normalizeHours(hours)) : null;
  const count = (a, b) => {
    let min = 0;
    for (const [s, e] of minusSpans(a, b, spans)) min += lab ? labMinutesIn(lab, machine, new Date(s), new Date(e)) : (e - s) / 60000;
    return min;
  };
  let ran = false;
  let start = null;
  let min = 0;
  for (const e of log) {
    const t = Date.parse(e.at);
    if (e.status === 'in_progress') {
      ran = true;
      if (start === null) start = t;
    } else if (start !== null) {
      min += count(start, t);
      start = null;
    }
  }
  if (start !== null) min += count(start, Date.parse(until));
  return ran ? Math.max(0, Math.round(min)) : null;
}

/** Another name for the same rule, for readers looking for "time worked". */
export const workedMinutes = actualMinutes;

/** A record whose actual time is more than this many times its estimate is flagged "Check this one — not counted". */
export const CHECK_RATIO = 3;

/** True when a finished record's actual time is more than CHECK_RATIO × its estimate (likely left running). */
export const needsCheck = (r) => r != null && r.actualMin != null && Number(r.estimatedMin) > 0 && Number(r.actualMin) > CHECK_RATIO * Number(r.estimatedMin);

/**
 * A History record as the app reads it: one that needs checking is left out (excluded) until the admin counts it
 * (countFlagged), also for records written before this rule.
 */
export function withCheckFlag(r) {
  if (!needsCheck(r)) return r.flagged ? { ...r, flagged: false } : r;
  return { ...r, flagged: true, excluded: Boolean(r.excluded) || !r.countFlagged };
}
/** The earliest In progress time in a status log (ISO), or null when the task never ran. */
export function firstStarted(statusLog) {
  if (!Array.isArray(statusLog)) return null;
  let first = null;
  for (const e of statusLog) {
    if (e && e.status === 'in_progress' && Number.isFinite(Date.parse(e.at)) && (first === null || Date.parse(e.at) < Date.parse(first))) first = e.at;
  }
  return first;
}

/** ISO week of the local calendar date, e.g. "2026-W49". */
export function isoWeekId(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}
