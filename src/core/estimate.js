import { HISTORY_MIN, HISTORY_WINDOW } from './constants.js';
import { groupFor, timesFor } from './jobs.js';
import { actualMinutes } from './time.js';

/** setup (blank = 0) + parts x min per part, or null when the machine has no time. */
export function enteredMinutes(job, machine, parts) {
  const t = timesFor(job, machine);
  if (!t) return null;
  return (Number(t.setupMin) || 0) + parts * Number(t.minPerPart);
}

function median(xs) {
  const a = [...xs].sort((p, q) => p - q);
  const n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

/** An estimate counts as close when the actual time is within this many percent of it (Stats and the Job library). */
export const CLOSE_PCT = 20;

/**
 * How close estimates were, the one measure for Stats and the Job library: each finished record's actual time
 * against that record's own estimate (the estimate it had when it was done, override or history included).
 * Records marked "not counted", never run or with no estimate are left out.
 * @returns {{compared: number, medianPct: number|null, withinShare: number|null}} medianPct: + = took longer
 */
export function estimateAccuracy(records) {
  const diffs = [];
  for (const r of records) {
    if (r.excluded || r.actualMin == null || !(Number(r.estimatedMin) > 0)) continue;
    diffs.push(((r.actualMin - r.estimatedMin) / r.estimatedMin) * 100);
  }
  return {
    compared: diffs.length,
    medianPct: diffs.length ? median(diffs) : null,
    withinShare: diffs.length ? diffs.filter((d) => Math.abs(d) <= CLOSE_PCT).length / diffs.length : null,
  };
}

/** The newest HISTORY_WINDOW counted, timed finished records of this job and machine group (newest first). */
export function historyWindow(records, jobNumber, group, job) {
  return records
    .filter((r) => r.jobNumber === jobNumber && !r.other && !r.excluded && r.actualMin != null
      && groupFor(r.machine, job) === group)
    .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0))
    .slice(0, HISTORY_WINDOW);
}

/**
 * Median of actual / entered over the newest HISTORY_WINDOW counted finished tasks of this
 * job and machine group. Entered is computed with the job's current times: this is what the History
 * estimate multiplies the entered time by. How close past estimates were is estimateAccuracy (each record's
 * own estimate).
 * @returns {{n:number, ratio:number|null}}
 */
export function historyStats(records, jobNumber, group, job) {
  const ratios = records
    .filter((r) => r.jobNumber === jobNumber && !r.other && !r.excluded && r.actualMin != null
      && groupFor(r.machine, job) === group)
    .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0))
    .map((r) => {
      const e = enteredMinutes(job, r.machine, r.parts);
      return e ? r.actualMin / e : null;
    })
    .filter((x) => x != null)
    .slice(0, HISTORY_WINDOW);
  return { n: ratios.length, ratio: ratios.length ? median(ratios) : null };
}

/**
 * Setups (1.6.0): a job can list its setups per machine group (job.setups = {atos: [...], cmm: [...]}, each
 * {id, name, minPerPart, setupMin}); a task carries the setups ticked for it (task.setups, copied when it is added) and
 * how many are done (task.setupsDone). Its time is the sum of its setups: each one's setup plus the parts at its pace.
 */
export const hasSetups = (task) => Boolean(task) && Array.isArray(task.setups) && task.setups.length > 0;
export function setupsMinutes(setups, parts) {
  return setups.reduce((sum, s) => sum + (Number(s.setupMin) || 0) + parts * (Number(s.minPerPart) || 0), 0);
}
/** The job group's times for a list of setups (sum of each): kept on the job, so versions before 1.6.0 see all of them. */
export function setupsTotals(setups) {
  return { minPerPart: setups.reduce((s, x) => s + (Number(x.minPerPart) || 0), 0), setupMin: setups.reduce((s, x) => s + (Number(x.setupMin) || 0), 0) };
}

/** @returns {{minutes:number|null, source:'entered'|'history'|'override'}} */
export function estimateFor(task, job, stats) {
  if (task.estimateOverrideMin != null) return { minutes: task.estimateOverrideMin, source: 'override' };
  const entered = hasSetups(task) ? setupsMinutes(task.setups, Number(task.parts) || 0) : enteredMinutes(job, task.machine, task.parts);
  if (entered == null) return { minutes: null, source: 'entered' };
  const group = groupFor(task.machine, job);
  const wantsHistory = job.estimateFrom && job.estimateFrom[group] === 'history';
  if (wantsHistory && stats && stats.n >= HISTORY_MIN && stats.ratio) {
    return { minutes: Math.round(entered * stats.ratio), source: 'history' };
  }
  return { minutes: entered, source: 'entered' };
}

/**
 * Parts done on a task as {done, of}, or null when no progress has been recorded (no partsDone, 0, or a
 * task with no part count). `done` is kept within 0..of.
 */
export function progressOf(task) {
  const p = progressCount(task);
  return p && p.done > 0 ? p : null;
}

/**
 * Progress as {done, of, unit} even when nothing is done yet (null for a task with nothing to count). A task with
 * setups (1.6.0) counts setups ("1 of 3 setups"), any other machine task counts parts.
 */
export function progressCount(task) {
  if (task && task.other) return null; // no parts to count (1.16.0)
  if (hasSetups(task)) {
    const of = task.setups.length;
    const done = Number(task.setupsDone) || 0;
    return { done: Math.max(0, Math.min(done, of)), of, unit: 'setups' };
  }
  const of = Number(task && task.parts);
  const done = Number(task && task.partsDone) || 0;
  if (!Number.isInteger(of) || of <= 0 || !Number.isInteger(done) || done < 0) return null;
  return { done: Math.min(done, of), of }; // parts (no unit)
}

/** "3 of 8 parts" / "1 of 3 setups". */
export const progressWords = (p) => `${p.done} of ${p.of} ${p.unit === 'setups' ? (p.of === 1 ? 'setup' : 'setups') : (p.of === 1 ? 'part' : 'parts')}`;

/** The rate per part is only used once this many parts are done (or RATE_MIN_SHARE of them): one part is too few to go by. */
export const RATE_MIN_PARTS = 2;
export const RATE_MIN_SHARE = 0.25;
/** True when enough parts are done for the real rate per part to say more than the estimate does (C2B2). */
export function rateReady(progress) {
  return Boolean(progress) && (progress.done >= RATE_MIN_PARTS || progress.done >= RATE_MIN_SHARE * progress.of);
}

/**
 * Time left on a task, the one rule every screen uses (board and team column totals, the card panel, the TV and
 * the Calendar View forecast). Once enough parts done are recorded (at least 2, or a quarter of the parts: rateReady)
 * and the job has been worked on, what is left comes from its real rate: time worked ÷ parts done × parts still to do
 * (2 parts in 2 h 12 min with 6 to go → 6 h 36 min; basis 'rate', shown with "~"). With enough parts recorded but no
 * time worked yet, the estimate's share of parts still to do (basis 'parts'). Otherwise an In progress or Paused task
 * needs its estimate minus the time worked so far, never below 0 (no basis); `over` says how far it has run
 * past its estimate. A paused task keeps its time worked (it is not reset to the whole estimate, C2A4). A waiting task
 * needs its whole estimate. Time worked (actualMinutes, the one rule) leaves out the time the task's machine was down
 * (downtime: the settings/downtime list) and, with `hours` (settings/hours), the time outside the machine's lab
 * working hours; while the machine is down now a running task is `stopped`.
 * @returns {{minutes: number|null, worked: number, over: number, running: boolean, paused?: boolean, stopped?: boolean, basis?: string, progress?: {done, of}}} minutes: null with no estimate
 */
export function timeLeft(task, estimate, now, downtime = null, hours = null) {
  const running = task.status === 'in_progress';
  const paused = task.status === 'paused';
  // While the task's machine is down the job is stopped: it is not worked on, so it doesn't run over either.
  const stopped = running && Boolean(downtime) && (downtime || []).some((e) => e.machine === task.machine
    && Date.parse(e.from) <= now.getTime() && (!e.to || now.getTime() < Date.parse(e.to)));
  const extra = { ...(stopped ? { stopped: true } : {}), ...(paused ? { paused: true } : {}) };
  if (estimate === null || estimate === undefined || Number.isNaN(estimate)) return { minutes: null, worked: 0, over: 0, running, ...extra };
  const progress = progressOf(task);
  const worked = (running || paused) ? actualMinutes(task.statusLog, now.toISOString(), { downtime, machine: task.machine, hours }) || 0 : 0;
  const over = Math.max(0, worked - estimate);
  const shown = progress ? { progress } : {};
  if (progress && rateReady(progress)) {
    const still = progress.of - progress.done;
    if (worked > 0) {
      const minutes = Math.round((worked / progress.done) * still);
      return { minutes, worked, over, running, basis: 'rate', ...shown, ...extra };
    }
    return { minutes: Math.max(0, estimate * (still / progress.of)), worked, over, running, basis: 'parts', ...shown, ...extra };
  }
  if (!running && !paused) return { minutes: Math.max(0, estimate), worked: 0, over: 0, running, ...shown };
  return { minutes: Math.max(0, estimate - worked), worked, over, running, ...shown, ...extra };
}

/** Minutes of work left in a queue (tasks with no estimate count as 0); downtime: the machine down time list; hours: lab hours. */
export function queueMinutes(tasks, estimateOf, now, downtime = null, hours = null) {
  return tasks.reduce((sum, t) => sum + (timeLeft(t, estimateOf(t), now, downtime, hours).minutes || 0), 0);
}
