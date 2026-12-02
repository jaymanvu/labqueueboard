import { LIVE_MONTHS } from '../core/constants.js';
import { isDone, toHistoryRecord } from '../core/tasks.js';
import { isoWeekId } from '../core/time.js';
import { estimateFn } from './app.js';

const LEASE_MS = 60000;

/**
 * Move finished tasks (admin Done or a team completion) into history/{isoWeek}, then delete the
 * task and its completion entry. Runs under a lease so two admin windows never fold at once;
 * records are keyed by taskId, so a repeat is harmless. Returns how many tasks were folded.
 * finishedBefore: only fold tasks finished before this time (the board keeps "Done today").
 */
export async function foldFinished(app, store, holder, { finishedBefore } = {}) {
  if (!(await store.acquireLease('locks/fold', holder, LEASE_MS))) return 0;
  const state = app.state;
  const estimate = estimateFn(state);
  let folded = 0;
  for (const task of state.tasks) {
    const info = isDone(task, state.completions);
    if (!info.done) continue;
    if (finishedBefore && new Date(info.at) >= finishedBefore) continue;
    const job = state.jobs.get(task.jobNumber);
    const record = toHistoryRecord(task, job, info, estimate(task));
    const path = `history/${isoWeekId(new Date(info.at))}`;
    if (await store.getDoc(path)) await store.updateDoc(path, { records: { [task.id]: record } });
    else await store.setDoc(path, { records: { [task.id]: record } });
    const mine = task.assignee && (await store.getDoc(`completions/${task.assignee}`));
    if (mine && mine.tasks && mine.tasks[task.id]) {
      const rest = { ...mine.tasks };
      delete rest[task.id];
      await store.setDoc(`completions/${task.assignee}`, { tasks: rest });
    }
    await store.deleteDoc(`tasks/${task.id}`);
    folded += 1;
  }
  return folded;
}

/** Monday 00:00 UTC of an ISO week id like "2026-W49". */
function weekStart(weekId) {
  const [y, w] = weekId.split('-W').map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7);
  return monday;
}

/** History weeks whose whole week ended more than LIVE_MONTHS ago. */
export function archiveCandidates(weekIds, now) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - LIVE_MONTHS);
  return weekIds.filter((id) => {
    const end = weekStart(id);
    end.setUTCDate(end.getUTCDate() + 7);
    return end <= cutoff;
  });
}
