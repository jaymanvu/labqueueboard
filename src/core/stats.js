// Lab stats (admin → Stats): per machine and per week, from finished work (History records, including
// today's finished tasks still on the board) and the machine down time list. Pure functions; local time.
import { MACHINES, TASK_LIST } from './constants.js';
import { fmtIsoDate } from './format.js';
import { isoWeekId } from './time.js';
import { csvCell } from './backup.js';
import { labMinutesIn } from './calendar.js';
import { estimateAccuracy, CLOSE_PCT } from './estimate.js';

export { CLOSE_PCT };
export const STAT_RANGES = [4, 12, 26];

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const timeOf = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Monday 00:00 (local) of the week holding `d`. */
export function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/**
 * The last `count` weeks up to and including this week, oldest first:
 * [{id: '2026-W49', start: Date (Monday 00:00), end: Date (next Monday 00:00), label: '30 Nov'}].
 */
export function statWeeks(now, count) {
  const first = weekStart(now);
  first.setDate(first.getDate() - 7 * (count - 1));
  const out = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 7 * i);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    out.push({ id: isoWeekId(start), start, end, label: `${start.getDate()} ${MONTH_SHORT[start.getMonth()]}` });
  }
  return out;
}

/**
 * A calendar period for Stats and History: 'this-month', 'last-month', or 'custom' (from and to, 'YYYY-MM-DD', both
 * days included). Returns {from: Date (local midnight), to: Date (the midnight after the last day), label}, or null
 * when the custom dates are missing or the wrong way round.
 */
export function periodRange(kind, now, fromIso = '', toIso = '') {
  const day = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const monthName = (d) => `${MONTH_LONG[d.getMonth()]} ${d.getFullYear()}`;
  if (kind === 'this-month' || kind === 'last-month') {
    const back = kind === 'last-month' ? 1 : 0;
    const from = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
    return { from, to, label: monthName(from) };
  }
  if (kind === 'custom') {
    const a = day(fromIso);
    const b = day(toIso);
    if (!a || !b || b < a) return null;
    return { from: a, to: new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1), label: `${fmtIsoDate(a)} to ${fmtIsoDate(b)}` };
  }
  return null;
}

/** The weeks of a period (see periodRange), each cut to the period: a month starting on a Thursday starts its first week there. */
export function periodWeeks(range) {
  const out = [];
  for (let w = weekStart(range.from); w < range.to; w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7)) {
    const start = w < range.from ? new Date(range.from) : new Date(w);
    const next = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7);
    const end = next > range.to ? new Date(range.to) : next;
    out.push({ id: isoWeekId(w), start, end, label: `${start.getDate()} ${MONTH_SHORT[start.getMonth()]}` });
  }
  return out;
}

/** Whole days from one 'YYYY-MM-DD' to another (positive when b is later). */
function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS);
}

/** Hours of down time for a machine inside [from, to), counting only what has already happened (up to now). */
export function downHoursIn(downtime, machine, from, to, now) {
  const end = Math.min(to.getTime(), now.getTime());
  let ms = 0;
  for (const e of downtime || []) {
    if (e.machine !== machine) continue;
    const a = Math.max(timeOf(e.from) ?? Infinity, from.getTime());
    const b = Math.min(e.to ? (timeOf(e.to) ?? end) : end, end);
    if (b > a) ms += b - a;
  }
  return ms / HOUR_MS;
}

/**
 * Hours of down time for a machine inside [from, to) that fell in the lab's working hours (settings/hours),
 * up to now: a breakdown over a night counts only the working hours it took, not the 16 hours of the night.
 */
export function downLabHoursIn(downtime, hours, machine, from, to, now) {
  const end = Math.min(to.getTime(), now.getTime());
  let min = 0;
  for (const e of downtime || []) {
    if (e.machine !== machine) continue;
    const a = Math.max(timeOf(e.from) ?? Infinity, from.getTime());
    const b = Math.min(e.to ? (timeOf(e.to) ?? end) : end, end);
    if (b > a) min += labMinutesIn(hours, machine, new Date(a), new Date(b));
  }
  return min / 60;
}

/**
 * Figures for one machine (or all machines) over a set of finished records.
 * Every record counts for jobs, parts and times; records marked "not counted" in History (excluded) are left out
 * of estimate accuracy, and records flagged "Check this one — not counted" (more than 3× their estimate, likely
 * left running) are also left out of measured hours until the admin counts them.
 */
export function machineRow(records, downHours = 0, downLabHours = null) {
  let parts = 0;
  let minutes = 0;
  const waits = [];
  const flows = [];
  let excluded = 0;
  for (const r of records) {
    if (!r.other) parts += Number(r.parts) || 0;
    if (r.actualMin != null && !(r.flagged && r.excluded)) minutes += Number(r.actualMin) || 0;
    const added = timeOf(r.createdAt);
    const started = timeOf(r.startedAt);
    const finished = timeOf(r.finishedAt);
    if (added !== null && started !== null && started >= added) waits.push((started - added) / HOUR_MS);
    if (added !== null && finished !== null && finished >= added) flows.push((finished - added) / HOUR_MS);
    if (r.excluded) excluded += 1;
  }
  // Estimate accuracy: each record against its own estimate, the same measure as the Job library.
  const acc = estimateAccuracy(records);
  return {
    jobs: records.length,
    parts,
    hours: minutes / 60,
    avgWaitH: mean(waits),
    waitN: waits.length,
    avgFlowH: mean(flows),
    flowN: flows.length,
    compared: acc.compared,
    medianPct: acc.medianPct,
    withinShare: acc.withinShare,
    excluded,
    downHours,
    downLabHours: downLabHours ?? downHours,
  };
}

/** Task List figures: items completed, how many were finished after their due date, and how late on average. */
export function taskListRow(records) {
  let withDue = 0;
  const late = [];
  for (const r of records) {
    if (!r.dueDate || !r.finishedAt) continue;
    withDue += 1;
    const d = daysBetween(r.dueDate, fmtIsoDate(new Date(r.finishedAt)));
    if (d > 0) late.push(d);
  }
  return { done: records.length, withDue, overdue: late.length, avgDaysLate: mean(late) };
}

/**
 * Lab stats for the last `weeks` weeks (this week included), or for a period (`range`, see periodRange).
 * @param {{records: object[], downtime: object[], hours?: object, now: Date, weeks?: number, range?: object}} opts
 *   records: finished work (historyRecords); downtime: the machine down time list (settings/downtime);
 *   hours: the lab hours (settings/hours, normal hours when missing) for down time in working hours.
 * @returns {{weeks, machines: {[m]: {byWeek: row[], total: row}}, all: {byWeek, total}, taskList: {byWeek, total}, excluded: number}}
 */
export function labStats({ records, downtime = [], hours = null, now, weeks = 12, range = null }) {
  // range (from periodRange): a calendar month or chosen dates instead of the last N weeks.
  const ws = range ? periodWeeks(range) : statWeeks(now, weeks);
  const from = ws[0].start.getTime();
  const to = ws[ws.length - 1].end.getTime();
  const inRange = (records || []).filter((r) => { const t = timeOf(r.finishedAt); return t !== null && t >= from && t < to; });
  const weekIndex = (r) => {
    const t = timeOf(r.finishedAt);
    return ws.findIndex((w) => t >= w.start.getTime() && t < w.end.getTime());
  };
  const machines = {};
  const allWeeks = ws.map(() => []);
  const downAll = ws.map(() => 0);
  const labAll = ws.map(() => 0);
  for (const m of MACHINES) {
    const mine = inRange.filter((r) => r.machine === m);
    const byWeekRecs = ws.map(() => []);
    for (const r of mine) { const i = weekIndex(r); byWeekRecs[i].push(r); allWeeks[i].push(r); }
    const downs = ws.map((w) => downHoursIn(downtime, m, w.start, w.end, now));
    const labs = ws.map((w) => downLabHoursIn(downtime, hours, m, w.start, w.end, now));
    downs.forEach((h, i) => { downAll[i] += h; });
    labs.forEach((h, i) => { labAll[i] += h; });
    machines[m] = {
      byWeek: byWeekRecs.map((rs, i) => machineRow(rs, downs[i], labs[i])),
      total: machineRow(mine, downs.reduce((s, h) => s + h, 0), labs.reduce((s, h) => s + h, 0)),
    };
  }
  const allRecs = inRange.filter((r) => MACHINES.includes(r.machine));
  const items = inRange.filter((r) => r.machine === TASK_LIST);
  const itemWeeks = ws.map(() => []);
  for (const r of items) itemWeeks[weekIndex(r)].push(r);
  return {
    weeks: ws,
    machines,
    all: { byWeek: allWeeks.map((rs, i) => machineRow(rs, downAll[i], labAll[i])), total: machineRow(allRecs, downAll.reduce((s, h) => s + h, 0), labAll.reduce((s, h) => s + h, 0)) },
    taskList: { byWeek: itemWeeks.map(taskListRow), total: taskListRow(items) },
    excluded: allRecs.filter((r) => r.excluded).length,
  };
}

// ---- numbers in words, the same in the page and the CSV ----
const round1 = (x) => Math.round(x * 10) / 10;
/** Hours with one decimal: 2.25 -> "2.3"; null -> "". */
export const hoursNum = (h) => (h === null || h === undefined ? '' : String(round1(h)));
/** "+12%" / "−5%" / "0%"; null -> "". */
export const pctText = (p) => {
  if (p === null || p === undefined) return '';
  const r = Math.round(p);
  return r > 0 ? `+${r}%` : r < 0 ? `−${Math.abs(r)}%` : '0%';
};
/** A share 0..1 as "75%"; null -> "". */
export const shareText = (s) => (s === null || s === undefined ? '' : `${Math.round(s * 100)}%`);
/** A wait or lead time: under 48 h in hours ("5.5 h"), longer in days ("3.2 days"); null -> "—". */
export function spanText(h) {
  if (h === null || h === undefined) return '—';
  if (h < 48) return `${round1(h)} h`;
  return `${round1(h / 24)} days`;
}


/**
 * Which week labels a chart shows so they never run into each other: counted back from the last week (which is
 * always shown), every k-th one, with k chosen so labels are at least minGap apart.
 * @param {number} n  labels  @param {number} step  space per week  @returns {Set<number>} indexes to show
 */
export function axisLabelIndexes(n, step, minGap = 72) {
  const every = Math.max(1, Math.ceil(minGap / Math.max(step, 1)));
  const out = new Set();
  for (let i = n - 1; i >= 0; i -= every) out.add(i);
  return out;
}

/** The stats as CSV: one row per machine (and All machines) per week plus a Total row (no date: "Total" in the Week column), then the Task List. */
export function csvForStats(stats) {
  const head = ['Week starting', 'Week', 'Machine', 'Jobs completed', 'Parts measured', 'Measured hours', 'Average wait from added to started (h)',
    'Average time from added to finished (h)', 'Estimates compared', 'Median difference from estimate (%; + = took longer than estimated)', 'Within ±20% of estimate (%)', 'Down time, clock hours (h)', 'Down time in lab working hours (h)'];
  const line = (wk, id, m, r) => [wk, id, m, r.jobs, r.parts, hoursNum(r.hours), hoursNum(r.avgWaitH), hoursNum(r.avgFlowH), r.compared,
    r.medianPct === null ? '' : Math.round(r.medianPct), r.withinShare === null ? '' : Math.round(r.withinShare * 100), hoursNum(r.downHours), hoursNum(r.downLabHours)];
  const rows = [head];
  for (const [m, s] of [...Object.entries(stats.machines), ['All machines', stats.all]]) {
    stats.weeks.forEach((w, i) => rows.push(line(fmtIsoDate(w.start), w.id, m, s.byWeek[i])));
    rows.push(line('', 'Total', m, s.total));
  }
  rows.push([]);
  rows.push(['Week starting', 'Week', 'Task List', 'Items completed', 'With a due date', 'Overdue at completion', 'Average days late']);
  const tl = (wk, id, r) => [wk, id, 'Task List', r.done, r.withDue, r.overdue, r.avgDaysLate === null ? '' : round1(r.avgDaysLate)];
  stats.weeks.forEach((w, i) => rows.push(tl(fmtIsoDate(w.start), w.id, stats.taskList.byWeek[i])));
  rows.push(tl('', 'Total', stats.taskList.total));
  rows.push([]);
  rows.push([`Records marked "Left out of estimates" in History (${stats.excluded} in this range) are left out of estimate accuracy but counted in jobs, parts and hours.`]);
  rows.push(['Records flagged "Check this one — not counted" (more than 3× their estimate) are also left out of measured hours until counted in History.']);
  rows.push(['Median difference from estimate: + means the job took longer than estimated (+10% = 10% longer), − means it was quicker.']);
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
