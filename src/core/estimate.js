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
 * Time left on a task, the one rule every screen uses (board and team column totals, the TV and the
 * Calendar View). An In progress task needs its estimate minus the time worked so far, never below 0;
 * once it has run past its estimate, `over` says by how much. Any other task needs its whole estimate.
 * @returns {{minutes: number|null, worked: number, over: number, running: boolean}} minutes: null with no estimate
 */
export function timeLeft(task, estimate, now) {
  const running = task.status === 'in_progress';
  if (estimate === null || estimate === undefined || Number.isNaN(estimate)) return { minutes: null, worked: 0, over: 0, running };
  if (!running) return { minutes: Math.max(0, estimate), worked: 0, over: 0, running };
  const worked = actualMinutes(task.statusLog, now.toISOString()) || 0;
  return { minutes: Math.max(0, estimate - worked), worked, over: Math.max(0, worked - estimate), running };
}

/** Minutes of work left in a queue (tasks with no estimate count as 0). */
export function queueMinutes(tasks, estimateOf, now) {
  return tasks.reduce((sum, t) => sum + (timeLeft(t, estimateOf(t), now).minutes || 0), 0);
}
