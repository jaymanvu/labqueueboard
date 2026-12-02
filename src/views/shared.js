import { OPEN_LABEL } from '../core/constants.js';
import { isDone } from '../core/tasks.js';

/** Display name for a user id from the People list; Open for no one. */
export function nameOf(state, userId) {
  if (!userId) return OPEN_LABEL;
  const p = state.people.find((x) => x.id === userId);
  return (p && p.label) || 'Someone';
}

/** Tasks still on the board (not admin-Done, not completed by their assignee). */
export function liveTasks(state) {
  return state.tasks.filter((t) => !isDone(t, state.completions).done);
}

export const hours = (min) => `${(min / 60).toFixed(1)} h`;

export function titleOf(state, task) {
  const job = state.jobs.get(task.jobNumber);
  return `${task.jobNumber} · ${job ? job.partName : 'Unknown job'}`;
}

export function reasonText(task) {
  return task.reason === 'Other' && task.reasonOther ? task.reasonOther : task.reason;
}

/** When the task last entered its current status (ISO), from the status log. */
export function since(task) {
  const log = task.statusLog || [];
  for (let i = log.length - 1; i >= 0; i--) if (log[i].status === task.status) return log[i].at;
  return null;
}
