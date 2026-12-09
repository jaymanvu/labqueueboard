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

/**
 * Median of actual / entered over the newest HISTORY_WINDOW counted finished tasks of this
 * job and machine group. Entered is computed with the job's current times.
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
 * Time left on a task, the one rule every screen uses (board and team column totals, the TV and the
 * Calendar View). When parts done have been recorded (partsDone), what is left is the estimate times the
 * share of parts still to do: estimate × (1 − partsDone / parts). Otherwise an In progress task needs its
 * estimate minus the time worked so far, never below 0. `over` says how far a running task has run past
 * its estimate (with progress it can be over and still have parts left). Any other task without progress
 * needs its whole estimate.
 * @returns {{minutes: number|null, worked: number, over: number, running: boolean, progress?: {done, of}}} minutes: null with no estimate
 */
export function timeLeft(task, estimate, now) {
  const running = task.status === 'in_progress';
  if (estimate === null || estimate === undefined || Number.isNaN(estimate)) return { minutes: null, worked: 0, over: 0, running };
  const progress = progressOf(task);
  const worked = running ? actualMinutes(task.statusLog, now.toISOString()) || 0 : 0;
  if (progress) {
    const minutes = Math.max(0, estimate * (1 - progress.done / progress.of));
    return { minutes, worked, over: running ? Math.max(0, worked - estimate) : 0, running, progress };
  }
  if (!running) return { minutes: Math.max(0, estimate), worked: 0, over: 0, running };
  return { minutes: Math.max(0, estimate - worked), worked, over: Math.max(0, worked - estimate), running };
}

/** Minutes of work left in a queue (tasks with no estimate count as 0). */
export function queueMinutes(tasks, estimateOf, now) {
  return tasks.reduce((sum, t) => sum + (timeLeft(t, estimateOf(t), now).minutes || 0), 0);
}
