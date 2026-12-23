import { actualMinutes, firstStarted, needsCheck } from './time.js';
import { linkList } from './links.js';
import { linkedIds } from './itemLinks.js';

/**
 * Done when the admin set it, or when the task's CURRENT assignee wrote a completion entry.
 * completions: { [userId]: { [taskId]: ISO } }; now (optional) clamps completion times from the future.
 * @returns {{done:boolean, at?:string, by?:string}}
 */
export function isDone(task, completions, now) {
  if (task.status === 'done') return { done: true, at: task.doneAt, by: task.doneBy };
  const mine = task.assignee && completions && completions[task.assignee];
  const v = mine && mine[task.id];
  // Team members write their own completion times: ignore anything that isn't a date, and never
  // let a time from the future through (it would distort actual time and the history week).
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return { done: false };
  const at = now && Date.parse(v) > now.getTime() ? now.toISOString() : v;
  return { done: true, at, by: task.assignee };
}

/**
 * Compact record kept in history/{week}. Never-started tasks have no actual time and are excluded. downtime: the
 * machine down time list; hours: the lab hours (settings/hours) — time worked counts only lab working hours.
 * A record more than 3× its estimate is flagged "Check this one — not counted" and left out until the admin counts it.
 */
export function toHistoryRecord(task, job, doneInfo, estimateMin, comments = [], downtime = null, hours = null) {
  // Time the machine was down, or outside the lab's working hours, while the job was In progress is not time worked on it.
  const actualMin = task.machine === 'Task List' ? null : actualMinutes(task.statusLog, doneInfo.at, { downtime, machine: task.machine, hours });
  const flagged = needsCheck({ actualMin, estimatedMin: estimateMin });
  const links = linkList(task).map((l) => ({ id: l.id, path: l.path, label: l.label || '', addedBy: l.addedBy ?? null, addedAt: l.addedAt ?? null }));
  return {
    taskId: task.id,
    title: task.title ?? null,
    description: task.description ?? '',
    dueDate: task.dueDate ?? null,
    createdAt: task.createdAt ?? null,
    createdBy: task.createdBy ?? null,
    repeat: task.repeat ?? null,
    dueLog: task.dueLog || [],
    descriptionConflicts: task.descriptionConflicts || [],
    // File links go with the record (only when there are any, so older records keep their shape).
    ...(links.length ? { links } : {}),
    ...(linkedIds(task).length ? { linkedJobs: Object.fromEntries(linkedIds(task).map((id) => [id, task.linkedJobs[id]])) } : {}),
    comments: [...comments].sort((a, b) => (a.at < b.at ? -1 : 1)).map((c) => ({ id: c.id, by: c.by, at: c.at, text: c.text, editedAt: c.editedAt ?? null })),
    ...(task.other ? { other: true } : {}), ...(task.mr ? { mr: task.mr } : {}), ...(task.folder && task.folder.path ? { folder: task.folder.path } : {}),
    machine: task.machine,
    jobNumber: task.jobNumber ?? (task.machine === 'Task List' ? '0000' : undefined),
    parts: task.parts,
    reason: task.reason,
    reasonOther: task.reasonOther ?? null,
    neededBy: task.neededBy ?? null,
    requestedBy: task.requestedBy ?? '',
    assignee: task.assignee ?? null,
    // When it was first put In progress (Lab stats: wait from added to started); null if it never ran.
    startedAt: task.machine === 'Task List' ? null : firstStarted(task.statusLog),
    finishedAt: doneInfo.at,
    doneBy: doneInfo.by ?? null,
    estimatedMin: estimateMin ?? null,
    actualMin,
    ...(flagged ? { flagged: true, countFlagged: Boolean(task.countFlagged) } : {}),
    excluded: Boolean(task.excludeFromHistory) || actualMin === null || (flagged && !task.countFlagged),
  };
}

const STATUS_ORDER = { in_progress: 0, paused: 1, waiting: 2 };

function byQueueOrder(a, b) {
  const s = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  if (s) return s;
  if (a.status === 'waiting') {
    const u = (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0);
    if (u) return u;
  }
  return (a.rank ?? 0) - (b.rank ?? 0);
}

/** The machine's live queue: In progress, Paused, then Waiting (urgent first), each by rank. */
export function orderQueue(tasks, machine) {
  return tasks
    .filter((t) => t.machine === machine && t.status in STATUS_ORDER)
    .sort(byQueueOrder);
}

/** Sum of estimates for the machine's live queue; running tasks count in full. */
export function backlogMinutes(tasks, machine, estimateOf) {
  return orderQueue(tasks, machine).reduce((sum, t) => sum + (estimateOf(t) || 0), 0);
}

/** Rank that puts a new task last; urgency sorting keeps urgent tasks above the rest. */
export function rankAtEnd(tasks, machine, _urgent) {
  const ranks = tasks.filter((t) => t.machine === machine).map((t) => t.rank ?? 0);
  return ranks.length ? Math.max(...ranks) + 1 : 1;
}

/** New rank that moves a waiting task one place within its urgency group, or null at an end. */
export function rankForMove(tasks, machine, taskId, dir) {
  const me = tasks.find((t) => t.id === taskId);
  if (!me || me.status !== 'waiting') return null;
  const group = orderQueue(tasks, machine).filter((t) => t.status === 'waiting' && Boolean(t.urgent) === Boolean(me.urgent));
  const i = group.findIndex((t) => t.id === taskId);
  const j = i + dir;
  if (j < 0 || j >= group.length) return null;
  const neighbour = group[j].rank ?? 0;
  const beyond = group[j + dir];
  if (!beyond) return neighbour + dir;
  return (neighbour + (beyond.rank ?? 0)) / 2;
}

/** Whether the up (dir -1) or down (dir 1) arrow can move the task: false at either end of its urgency group. */
export function canMove(tasks, machine, taskId, dir) {
  return rankForMove(tasks, machine, taskId, dir) !== null;
}

/**
 * Rank that puts a waiting task where it was dropped: just above `beforeId` in the queue's shown order
 * (null = the end). It stays inside its own urgency group, so a non-urgent task dropped among urgent
 * ones lands at the top of the non-urgent ones. `tasks` holds the destination queue (the task included).
 */
export function rankAt(tasks, machine, taskId, beforeId) {
  const me = tasks.find((t) => t.id === taskId);
  if (!me) return null;
  const others = orderQueue(tasks.filter((t) => t.id !== taskId), machine);
  const cut = beforeId ? others.findIndex((t) => t.id === beforeId) : -1;
  const pos = cut < 0 ? others.length : cut;
  const group = others.map((t, i) => ({ t, i })).filter(({ t }) => t.status === 'waiting' && Boolean(t.urgent) === Boolean(me.urgent));
  const above = group.filter((g) => g.i < pos).pop();
  const below = group.find((g) => g.i >= pos);
  if (!above && !below) return me.rank ?? 1;
  if (!above) return (below.t.rank ?? 0) - 1;
  if (!below) return (above.t.rank ?? 0) + 1;
  return ((above.t.rank ?? 0) + (below.t.rank ?? 0)) / 2;
}

/** Rank that drops a waiting task just above another waiting task of the same urgency, or null. */
export function rankBefore(tasks, machine, taskId, targetId) {
  if (taskId === targetId) return null;
  const me = tasks.find((t) => t.id === taskId);
  const target = tasks.find((t) => t.id === targetId);
  if (!me || !target || me.status !== 'waiting' || target.status !== 'waiting') return null;
  if (me.machine !== machine || target.machine !== machine || Boolean(me.urgent) !== Boolean(target.urgent)) return null;
  const group = orderQueue(tasks, machine).filter((t) => t.status === 'waiting' && Boolean(t.urgent) === Boolean(me.urgent) && t.id !== taskId);
  const i = group.findIndex((t) => t.id === targetId);
  const above = group[i - 1];
  const r = target.rank ?? 0;
  return above ? ((above.rank ?? 0) + r) / 2 : r - 1;
}
