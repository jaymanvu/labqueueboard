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
    .filter((r) => r.jobNumber === jobNumber && !r.excluded && r.actualMin != null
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
    .filter((r) => r.jobNumber === jobNumber && !r.excluded && r.actualMin != null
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

/** @returns {{minutes:number|null, source:'entered'|'history'|'override'}} */
export function estimateFor(task, job, stats) {
  if (task.estimateOverrideMin != null) return { minutes: task.estimateOverrideMin, source: 'override' };
  const entered = enteredMinutes(job, task.machine, task.parts);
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
  const of = Number(task && task.parts);
  const done = Number(task && task.partsDone);
  if (!Number.isInteger(of) || of <= 0 || !Number.isInteger(done) || done <= 0) return null;
  return { done: Math.min(done, of), of };
}

/**
 * Time left on a task, the one rule every screen uses (board and team column totals, the card panel, the TV and
 * the Calendar View forecast). When parts done have been recorded (partsDone) and the job has been worked on, what
 * is left comes from its real rate: time worked ÷ parts done × parts still to do (2 parts in 2 h 12 min with 5 to
 * go → 5 h 30 min). With parts recorded but no time worked yet, the estimate's share of parts still to do. Without
 * parts done an In progress task needs its estimate minus the time worked so far, never below 0. `over` says how
 * far a running task has run past its estimate; `basis` says how `minutes` was worked out ('rate', 'parts' or
 * 'estimate'). Any other task without progress needs its whole estimate. Time worked (actualMinutes, the one rule)
 * leaves out the time the task's machine was down (downtime: the settings/downtime list) and, with `hours`
 * (settings/hours), the time outside the machine's lab working hours; while the machine is down now the task is
 * `stopped`. A paused task keeps its rate (the time worked up to the pause).
 * @returns {{minutes: number|null, worked: number, over: number, running: boolean, basis?: string, progress?: {done, of}}} minutes: null with no estimate
 */
export function timeLeft(task, estimate, now, downtime = null, hours = null) {
  const running = task.status === 'in_progress';
  // While the task's machine is down the job is stopped: it is not worked on, so it doesn't run over either.
  const stopped = running && Boolean(downtime) && (downtime || []).some((e) => e.machine === task.machine
    && Date.parse(e.from) <= now.getTime() && (!e.to || now.getTime() < Date.parse(e.to)));
  const extra = stopped ? { stopped: true } : {};
  if (estimate === null || estimate === undefined || Number.isNaN(estimate)) return { minutes: null, worked: 0, over: 0, running, ...extra };
  const progress = progressOf(task);
  const workedNow = (running || task.status === 'paused') ? actualMinutes(task.statusLog, now.toISOString(), { downtime, machine: task.machine, hours }) || 0 : 0;
  const worked = running ? workedNow : 0;
  const over = running ? Math.max(0, worked - estimate) : 0;
  if (progress) {
    const still = progress.of - progress.done;
    if (workedNow > 0) {
      const minutes = Math.round((workedNow / progress.done) * still);
      return { minutes, worked, over, running, basis: 'rate', progress, ...extra };
    }
    return { minutes: Math.max(0, estimate * (still / progress.of)), worked, over, running, basis: 'parts', progress, ...extra };
  }
  if (!running) return { minutes: Math.max(0, estimate), worked: 0, over: 0, running };
  return { minutes: Math.max(0, estimate - worked), worked, over, running, ...extra };
}

/** Minutes of work left in a queue (tasks with no estimate count as 0); downtime: the machine down time list; hours: lab hours. */
export function queueMinutes(tasks, estimateOf, now, downtime = null, hours = null) {
  return tasks.reduce((sum, t) => sum + (timeLeft(t, estimateOf(t), now, downtime, hours).minutes || 0), 0);
}
