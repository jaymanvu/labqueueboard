import { HISTORY_MIN, HISTORY_WINDOW } from './constants.js';
import { groupFor, timesFor } from './jobs.js';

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
