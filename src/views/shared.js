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

import { html as _html, nothing as _nothing } from 'lit-html';
import { dueState } from '../core/cards.js';
import { fmtIsoDate } from '../core/format.js';
import { repeatLabel } from '../core/repeat.js';

export const todayIso = () => fmtIsoDate(new Date());

/** "12 Dec" from 'YYYY-MM-DD' or an ISO time. */
export function shortDate(v) {
  if (!v) return '—';
  const d = v.length === 10 ? new Date(`${v}T12:00:00`) : new Date(v);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "12 Dec", or "12 Dec 2027" when the year isn't this year (so a change of year is never hidden). */
export function dateLabel(v, now = new Date()) {
  if (!v) return '—';
  const d = v.length === 10 ? new Date(`${v}T12:00:00`) : new Date(v);
  if (d.getFullYear() === now.getFullYear()) return shortDate(v);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** People on the list (not removed), by name, so every picker lists them in the same order. keep: also include this id. */
export function activePeople(state, keep = null) {
  return state.people.filter((p) => p.active !== false || (keep && p.id === keep))
    .sort((a, b) => String(a.label || '').localeCompare(String(b.label || ''), 'en', { sensitivity: 'base' }));
}

/** A queue's header count: "1 running · 1 paused · 2 waiting", leaving out the parts that are 0. */
export function queueCounts(q) {
  const n = (s) => q.filter((t) => t.status === s).length;
  const parts = [[n('in_progress'), 'running'], [n('paused'), 'paused'], [n('waiting'), 'waiting']].filter(([k]) => k > 0);
  return parts.length ? parts.map(([k, w]) => `${k} ${w}`).join(' · ') : 'nothing queued';
}

/** "1 open item", "3 open items" (many: the plural when it isn't word + s). */
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Overdue / Due today / due date / repeat / new / comments, for any card. */
export function cardTags(state, t, { unread = false } = {}) {
  const ds = dueState(t, todayIso(), state.completions);
  const n = (state.comments || []).filter((c) => c.taskId === t.id).length;
  return _html`${ds === 'overdue' ? _html`<span class="chip overdue" data-due-tag="overdue">Overdue</span>` : ds === 'today' ? _html`<span class="chip duetoday" data-due-tag="today">Due today</span>` : _nothing}
    ${t.dueDate && !ds ? _html`<span class="tag" data-due>Due ${shortDate(t.dueDate)}</span>` : _nothing}
    ${t.repeat ? _html`<span class="tag" data-repeat title=${repeatLabel(t.repeat)}>↻ ${repeatLabel(t.repeat)}</span>` : _nothing}
    ${n ? _html`<span class="tag" data-comment-count>${n} comment${n === 1 ? '' : 's'}</span>` : _nothing}
    ${unread ? _html`<span class="tag new" data-unread title="New comment or newly assigned to you since you last opened it">New</span>` : _nothing}`;
}

/** Task List item or machine task title. */
/** "0000 · General / odd jobs" for a Task List item (or any task). */
export function jobLine(state, t) {
  const jn = t.jobNumber || '0000';
  const job = state.jobs.get(jn);
  return `${jn} · ${job ? job.partName : jn === '0000' ? 'General / odd jobs' : 'Unknown job'}`;
}

export function cardTitle(state, t) {
  return t.machine === 'Task List' ? t.title : titleOf(state, t);
}
