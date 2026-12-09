import { TASK_LIST } from './constants.js';
import { isDone } from './tasks.js';
import { GENERAL_JOB } from './constants.js';

/** A Task List item's job number; items from before job numbers count as the general one. */
export const itemJob = (task) => task.jobNumber || GENERAL_JOB;

export const isTaskList = (task) => task && task.machine === TASK_LIST;

/**
 * 'overdue', 'today' or null for an unfinished card with a due date ('YYYY-MM-DD'), given today's date.
 * Pass the board's completions so an item its assignee already finished doesn't show as overdue.
 */
export function dueState(task, todayIso, completions) {
  if (!task || !task.dueDate || task.status === 'done') return null;
  if (completions && isDone(task, completions).done) return null;
  if (task.dueDate < todayIso) return 'overdue';
  if (task.dueDate === todayIso) return 'today';
  return null;
}

/**
 * Who may change which card field. Admin: everything. Team member: on Task List items assigned to
 * them, the description and comments; the due date and repeat only on items they added themselves
 * (a due date the admin set stays fixed — they comment to ask for a new one). Machine tasks: nothing.
 * Title and job number: Task List items only; the admin, or the assignee on an item they added themselves.
 */
export function canEditField(field, task, { role, me }) {
  if (field === 'title' || field === 'jobNumber') {
    // Only Task List items have their own title (a machine task shows its job and part).
    if (!isTaskList(task)) return false;
    return role === 'admin' || (role === 'team' && !!me && task.assignee === me && task.createdBy === me);
  }
  if (role === 'admin') return true;
  if (role !== 'team' || !me || !isTaskList(task) || task.assignee !== me) return false;
  if (field === 'description') return true;
  if (field === 'dueDate' || field === 'repeat') return task.createdBy === me;
  return false;
}
