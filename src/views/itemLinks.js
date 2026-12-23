// Links between Task List items and machine jobs (1.13.0): the words for a link, opening it, and picking what to link.
import { html, nothing } from 'lit-html';
import { TASK_LIST, UNASSIGNED } from '../core/constants.js';
import { isDone, orderQueue } from '../core/tasks.js';
import { linkedIds } from '../core/itemLinks.js';
import { nameOf, ordinal, liveTasks, reasonText, titleOf, titleView, jobTag, itemTitle, statusLabel, shortDate } from './shared.js';
import { ico } from './icons.js';

const byTask = new WeakMap();
/** History records by task id (worked out once per loaded history). */
function historyOf(state) {
  let m = byTask.get(state.history);
  if (!m) { m = new Map(state.history.map((r) => [r.taskId, r])); byTask.set(state.history, m); }
  return m;
}

/** A linked card: {id, x (the task or its History record), record: true when it is in History}, or null when it was deleted. */
export function refOf(state, id) {
  const t = state.tasks.find((x) => x.id === id);
  if (t) return { id, x: t, record: false };
  const r = historyOf(state).get(id);
  return r ? { id, x: r, record: true } : null;
}

/** The machine jobs an item is linked to, and the items linked to a machine job (deleted ones left out). */
export const jobsOf = (state, item) => linkedIds(item).map((id) => refOf(state, id)).filter(Boolean);
export function itemsOf(state, jobId) {
  const has = (x) => x.machine === TASK_LIST && linkedIds(x).includes(jobId);
  return [...state.tasks.filter(has).map((x) => ({ id: x.id, x, record: false })), ...state.history.filter(has).map((x) => ({ id: x.taskId, x, record: true }))];
}

/** Where a linked machine job stands: "CMM, running", "Atos Q, 2nd in line", "CMM, done 1 Dec". */
export function jobWords(state, ref) {
  const { x } = ref;
  if (ref.record) return `${x.machine}, done ${shortDate(x.finishedAt)}`;
  if (isDone(x, state.completions).done) return `${x.machine}, done`;
  if (x.machine === UNASSIGNED) return 'no machine yet';
  if (x.status === 'in_progress') return `${x.machine}, running`;
  if (x.status === 'paused') return `${x.machine}, paused`;
  const pos = orderQueue(liveTasks(state), x.machine).filter((t) => t.status === 'waiting').findIndex((t) => t.id === x.id);
  return pos >= 0 ? `${x.machine}, ${ordinal(pos + 1)} in line` : x.machine;
}

/** "PPAP reports (Alex, to do)". */
const itemWords = (state, ref) => `${itemTitle(ref.x)} (${nameOf(state, ref.x.assignee)}, ${ref.record || isDone(ref.x, state.completions).done ? 'done' : statusLabel(ref.x).toLowerCase()})`;

/** Open a linked card: its panel, or its read-only History panel. */
export function openRef(ctx, ref) {
  const { ui, draw } = ctx;
  if (ref.record) { ui.card = null; ui.histCard = ref.x; } else { ui.histCard = null; ui.card = { id: ref.id }; }
  draw();
}

/** A link as shown on a card: "🔗 CMM, running" (an item's job) or "🔗 PPAP reports (Alex, to do)" (a job's item). */
export function refLink(ctx, ref, { words = null } = {}) {
  const { state } = ctx.app;
  const item = ref.x.machine === TASK_LIST;
  const text = words || (item ? itemWords(state, ref) : jobWords(state, ref));
  return html`<button class="ref-link" type="button" data-open-ref=${ref.id} title=${item ? 'Open this Task List item' : `Open ${titleOf(state, ref.x)}, ${reasonText(ref.x)}`}
    @click=${(e) => { e.stopPropagation(); openRef(ctx, ref); }}>${ico('link', 13)}<span>${text}</span></button>`;
}

/** After a picker opens: the cursor goes in its search box. */
export const focusPicker = () => setTimeout(() => { const el = document.querySelector('input[name="linkSearch"]'); if (el) el.focus(); }, 0);

const SHOWN = 6;
/**
 * Pick a card to link: a search box over a short list, cards of the same job number first. want: 'jobs' (machine jobs,
 * finished ones after the open ones) or 'items' (open Task List items). pick: {q}; taken: ids already linked.
 */
export function linkPicker(ctx, { want, jobNumber, taken, pick, onPick, onClose }) {
  const { app, draw } = ctx;
  const { state } = app;
  const words = pick.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const partOf = (x) => (state.jobs.get(x.jobNumber) || {}).partName || '';
  const all = [];
  for (const t of state.tasks) {
    if ((t.machine === TASK_LIST) !== (want === 'items') || taken.includes(t.id)) continue;
    const done = isDone(t, state.completions).done;
    if (done && want === 'items') continue;
    all.push({ id: t.id, x: t, record: false, done });
  }
  if (want === 'jobs') for (const r of state.history) if (r.machine !== TASK_LIST && !taken.includes(r.taskId) && !all.some((a) => a.id === r.taskId)) all.push({ id: r.taskId, x: r, record: true, done: true });
  const same = (a) => Boolean(jobNumber) && jobNumber !== '0000' && a.x.jobNumber === jobNumber;
  const texts = (a) => [a.x.jobNumber, partOf(a.x), a.x.title, a.x.machine, reasonText(a.x), a.x.mr, a.x.assignee ? nameOf(state, a.x.assignee) : ''].join(' ').toLowerCase();
  const found = all.filter((a) => (words.length ? words.every((w) => texts(a).includes(w)) : !a.done || same(a)));
  const rank = (a) => (same(a) ? 0 : 2) + (a.done ? 1 : 0);
  const run = { in_progress: 0, paused: 1 };
  found.sort((a, b) => rank(a) - rank(b) || (a.done ? String(b.x.finishedAt || b.x.doneAt || '').localeCompare(String(a.x.finishedAt || a.x.doneAt || ''))
    : (run[a.x.status] ?? 2) - (run[b.x.status] ?? 2) || (a.x.rank ?? 0) - (b.x.rank ?? 0)));
  const row = (a) => html`<button class="lp-row" type="button" data-pick-link=${a.id} @click=${() => onPick(a.id)}>
      <span class="lp-title">${titleView(state, a.x)}</span>
      <span class="lp-sub">${want === 'items' ? `${nameOf(state, a.x.assignee)}${reasonText(a.x) ? ` · ${reasonText(a.x)}` : ''}` : `${reasonText(a.x)} · ${jobWords(state, a)}`}</span></button>`;
  return html`<div class="link-picker" data-link-picker=${want}>
    <div class="controls"><input name="linkSearch" autocomplete="off" aria-label=${want === 'items' ? 'Find a Task List item' : 'Find a machine job'} placeholder=${want === 'items' ? 'Find an item: title, job, person' : 'Find a job: number, part, machine'}
        .value=${pick.q} @input=${(e) => { pick.q = e.target.value; draw(); }}>
      <button class="btn small" type="button" data-close-picker @click=${onClose}>Cancel</button></div>
    ${found.slice(0, SHOWN).map(row)}
    ${found.length > SHOWN ? html`<p class="status-note">and ${found.length - SHOWN} more: type a job number, part or name</p>` : nothing}
    ${found.length ? nothing : html`<p class="status-note" data-no-links>${words.length ? 'Nothing matches.' : want === 'items' ? 'No open Task List items.' : 'No machine jobs.'}</p>`}
  </div>`;
}
/** The linked cards of a panel or form, each with "×" to unlink. */
export const linkedList = (ctx, refs, { onRemove = null } = {}) => refs.map((ref) => html`<span class="linked" data-linked=${ref.id}>${jobTag(ctx.app.state, ref.x.jobNumber)}${refLink(ctx, ref, ref.x.machine === TASK_LIST ? {} : { words: `${reasonText(ref.x)} (${jobWords(ctx.app.state, ref)})` })}${onRemove
  ? html`<button class="icon-x" type="button" data-unlink=${ref.id} aria-label="Remove this link" title="Remove this link (nothing is deleted)" @click=${() => onRemove(ref.id)}>×</button>` : nothing}</span>`);
