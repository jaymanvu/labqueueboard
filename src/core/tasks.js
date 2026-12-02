import { actualMinutes } from './time.js';

/**
 * Done when the admin set it, or when the task's CURRENT assignee wrote a completion entry.
 * completions: { [userId]: { [taskId]: ISO } }
 * @returns {{done:boolean, at?:string, by?:string}}
 */
export function isDone(task, completions) {
  if (task.status === 'done') return { done: true, at: task.doneAt, by: task.doneBy };
  const mine = task.assignee && completions && completions[task.assignee];
  if (mine && mine[task.id]) return { done: true, at: mine[task.id], by: task.assignee };
  return { done: false };
}

/** Compact record kept in history/{week}. Never-started tasks have no actual time and are excluded. */
export function toHistoryRecord(task, job, doneInfo, estimateMin) {
  const actualMin = actualMinutes(task.statusLog, doneInfo.at);
  return {
    taskId: task.id,
    machine: task.machine,
    jobNumber: task.jobNumber,
    parts: task.parts,
    reason: task.reason,
    reasonOther: task.reasonOther ?? null,
    assignee: task.assignee ?? null,
    finishedAt: doneInfo.at,
    doneBy: doneInfo.by ?? null,
    estimatedMin: estimateMin ?? null,
    actualMin,
    excluded: Boolean(task.excludeFromHistory) || actualMin === null,
  };
}
