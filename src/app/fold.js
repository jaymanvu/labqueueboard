import { LIVE_MONTHS } from '../core/constants.js';
import { isDone, toHistoryRecord } from '../core/tasks.js';
import { isoWeekId } from '../core/time.js';
import { recordEstimate } from './app.js';

const LEASE_MS = 60000;

/**
 * Move finished tasks (admin Done or a team completion) into history/{isoWeek}, then delete the
 * task and its completion entry. Runs under a lease so two admin windows never fold at once;
 * records are keyed by taskId, so a repeat is harmless. Returns how many tasks were folded.
 * finishedBefore: only fold tasks finished before this time (the board keeps "Done today").
 */
export async function foldFinished(app, store, holder, { finishedBefore, now = new Date() } = {}) {
  const state = app.state;
  if (state.connection && state.connection.confirmed === false) return 0; // never fold from a cached copy
  let folded = 0;
  let fresh = false;
  for (const seen of state.tasks) {
    if (!isDone(seen, state.completions, now).done) continue;
    // Take (or renew) the lease before each task; if another window holds it now, stop here.
    if (!(await store.acquireLease('locks/fold', holder, LEASE_MS))) break;
    // Read the folder once more under the lease, so a reopen made on another PC seconds ago counts.
    if (!fresh && store.refresh) { await store.refresh(); fresh = true; }
    // Re-read the task and its completion entry: the copy in memory may be out of date.
    const doc = await store.getDoc(`tasks/${seen.id}`);
    if (!doc) continue;
    const task = { ...doc, id: seen.id };
    const comp = task.assignee ? await store.getDoc(`completions/${task.assignee}`) : null;
    const info = isDone(task, task.assignee ? { [task.assignee]: (comp && comp.tasks) || {} } : {}, now);
    if (!info.done) continue;
    if (finishedBefore && new Date(info.at) >= finishedBefore) continue;
    // Its next item first, if that save was lost: once folded, nothing would make it any more.
    if (task.repeat) await app.createNextRepeat(task.id);
    const job = state.jobs.get(task.jobNumber);
    const comments = (state.comments || []).filter((c) => c.taskId === task.id);
    const record = toHistoryRecord(task, job, info, recordEstimate(state, task), comments, state.downtime || [], state.hours);
    const path = `history/${isoWeekId(new Date(info.at))}`;
    if (await store.getDoc(path)) await store.updateDoc(path, { records: { [task.id]: record } });
    else await store.setDoc(path, { records: { [task.id]: record } });
    // The record (with its comments) is written and read back before anything is removed.
    const back = await store.getDoc(path);
    if (!back || !back.records || !back.records[task.id]) throw new Error(`History write check failed for ${task.id}`);
    for (const c of comments) await store.deleteDoc(`comments/${c.id}`);
    if (comp && comp.tasks && comp.tasks[task.id]) await store.updateDoc(`completions/${task.assignee}`, { tasks: { [task.id]: null } });
    await store.deleteDoc(`tasks/${task.id}`);
    folded += 1;
  }
  await sweepLateComments(app, store);
  return folded;
}

/**
 * A finished repeating Task List item whose next item is missing (its save failed, e.g. the data folder dropped out
 * just then): make it now (n3 E6). The next item's id comes from the series, so this never makes a duplicate.
 * Runs with the housekeeping on every admin and team PC, and before an item is folded into History.
 * Returns how many were made.
 */
export async function ensureNextRepeats(app) {
  const state = app.state;
  if (state.connection && state.connection.confirmed === false) return 0; // never from a cached copy
  let made = 0;
  for (const t of state.tasks) {
    if (!t.repeat || !isDone(t, state.completions).done) continue;
    const nextId = `${t.seriesId || t.id}-r${(t.occurrence || 1) + 1}`;
    if (state.tasks.some((x) => x.id === nextId)) continue;
    if (await app.createNextRepeat(t.id)) made += 1;
  }
  return made;
}

/** Comments added on another PC just as their card was folded: attach them to the history record. */
async function sweepLateComments(app, store) {
  const state = app.state;
  const live = new Set(state.tasks.map((t) => t.id));
  for (const c of state.comments || []) {
    if (live.has(c.taskId)) continue;
    const rec = state.history.find((r) => r.taskId === c.taskId);
    if (!rec) continue;
    const comments = [...(rec.comments || []).filter((x) => x.id !== c.id), { id: c.id, by: c.by, at: c.at, text: c.text, editedAt: c.editedAt ?? null }]
      .sort((a, b) => (a.at < b.at ? -1 : 1));
    await store.updateDoc(`history/${rec.weekId}`, { records: { [c.taskId]: { comments } } });
    await store.deleteDoc(`comments/${c.id}`);
  }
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
