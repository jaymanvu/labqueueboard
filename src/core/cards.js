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
 * My tasks order: overdue first, then due today, otherwise as given (the queue order). A completion is
 * left out on purpose: finishing a card must not move it, or the next card slides under the finger and
 * a double tap finishes that one too. taskOf: the task of each item.
 */
export function dueFirst(items, todayIso, taskOf = (x) => x) {
  const rank = (x) => ({ overdue: 0, today: 1 })[dueState(taskOf(x), todayIso, null)] ?? 2;
  return items.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
}

/**
 * My tasks: finished cards go after the open ones, so the next job stays at the top of the screen.
 * placed: { id: 'open' | 'done' } for cards tapped (Mark complete / Undo) since this person was picked
 * on this screen: those stay in the group they were tapped in, so nothing moves under a finger (a
 * second tap must not finish the next card); they move at the next natural break (picking a name, the
 * name reset, a reload, or the screen left alone for a while).
 */
export function splitDone(items, { isDone, idOf, placed = {} }) {
  const group = (x) => (placed && placed[idOf(x)]) || (isDone(x) ? 'done' : 'open');
  return { open: items.filter((x) => group(x) === 'open'), done: items.filter((x) => group(x) === 'done') };
}

/**
 * Who may change which card field. Admin: everything. Team member: on Task List items assigned to
 * them, the description and comments; the due date and repeat only on items they added themselves
 * (a due date the admin set stays fixed — they comment to ask for a new one). Machine tasks: nothing.
 * Title and job number: Task List items only; the admin, or the assignee on an item they added themselves.
 * Needed by and Requested by: machine tasks only, the admin.
 */
/**
 * Who runs the queue: adds and changes tasks, assigns, reorders, moves, starts, pauses and completes any of them. The admin,
 * and since 1.4.0 a team member who has chosen their name (every change is logged under it). Setup (jobs library, people,
 * lab hours, planned down time, settings) stays with the admin.
 */
export function canRunQueue({ role, me }) {
  return role === 'admin' || (role === 'team' && Boolean(me));
}

/** Deleting a task: the admin, or the team member who added it. */
export function canDeleteTask(task, { role, me }) {
  if (!task) return false;
  return role === 'admin' || (role === 'team' && Boolean(me) && task.createdBy === me);
}

export function canEditField(field, task, { role, me }) {
  if (!canRunQueue({ role, me })) return false;
  // Needed by and Requested by: machine tasks only.
  if (field === 'neededBy' || field === 'requestedBy') return Boolean(task) && !isTaskList(task);
  // Only Task List items have their own title (a machine task shows its job and part).
  if (field === 'title' || field === 'jobNumber') return isTaskList(task) || Boolean(task && task.other);
  // A machine task's part count and reason can be corrected after it is added (pass 1, #6).
  if (field === 'parts') return Boolean(task) && !isTaskList(task) && !task.other;
  // Reason: any card (1.13.0; a Task List item's comes from its own list and may be blank).
  if (field === 'folderReason') return Boolean(task) && !isTaskList(task);
  if (field === 'reason' || field === 'reasonOther') return Boolean(task) && !task.other;
  return true;
}

/** The range a due date may take (the date picker's min and max). */
export const DUE_MIN = '2000-01-01';
export const DUE_MAX = '2100-12-31';

/**
 * True for no due date (null or '') or a real 'YYYY-MM-DD' calendar date between DUE_MIN and DUE_MAX.
 * Half-typed dates from the date picker (year 0002, 152026) are refused.
 */
export function validDueDate(v) {
  if (v === null || v === undefined || v === '') return true;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < DUE_MIN || v > DUE_MAX) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Who may record parts done on a task: the admin, or the person it is assigned to (team member), and only
 * while it is In progress on a machine.
 */
export function canSetProgress(task, { role, me }) {
  if (!task || isTaskList(task) || task.status !== 'in_progress') return false;
  return canRunQueue({ role, me });
}
