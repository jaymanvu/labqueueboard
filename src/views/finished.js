// The Task List's archive (1.13.0): finished items of the last 12 months, searched and filtered. The lead sees everyone's
// (Task List → Finished), a technician their own (My tasks → Finished items).
import { html, nothing } from 'lit-html';
import { TASK_LIST, OTHER_REASON } from '../core/constants.js';
import { fmtDay, fmtIsoDate } from '../core/format.js';
import { periodRange } from '../core/stats.js';
import { historyRecords } from '../app/app.js';
import { nameOf, doneByText, reasonText, titleView } from './shared.js';
import { historyPeople } from './history.js';
import { jobsOf, refLink, openRef } from './itemLinks.js';
import { ico } from './icons.js';

const utc = (d) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
/** "on time", "2 days late" or "no due date". */
export function dueWords(r) {
  if (!r.dueDate) return 'no due date';
  const late = Math.round((utc(fmtIsoDate(new Date(r.finishedAt))) - utc(r.dueDate)) / 86400000);
  return late > 0 ? `${late} day${late === 1 ? '' : 's'} late` : 'on time';
}

const NONE = '(none)';
export const newFinishedFilter = () => ({ q: '', who: '', reason: '', period: '30', from: '', to: '' });

/** Finished Task List items, newest first. only: just this person's. */
export function finishedItems(state, f, { only = null, now = new Date() } = {}) {
  const custom = f.period === 'custom' ? periodRange('custom', now, f.from, f.to) : null;
  const since = f.period === '30' || f.period === '90' ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - Number(f.period)).getTime() : null;
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const who = only || f.who;
  return historyRecords(state).filter((r) => {
    if (r.machine !== TASK_LIST) return false;
    if (who && r.doneBy !== who && r.assignee !== who) return false;
    if (f.reason && (f.reason === NONE ? Boolean(r.reason) : r.reason !== f.reason)) return false;
    const at = Date.parse(r.finishedAt);
    if (since !== null && at < since) return false;
    if (custom && (at < custom.from.getTime() || at >= custom.to.getTime())) return false;
    if (!words.length) return true;
    const text = [r.jobNumber === '0000' ? '' : r.jobNumber, (state.jobs.get(r.jobNumber) || {}).partName, r.title, r.description, reasonText(r)].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1));
}

const PERIODS = [['30', 'Last 30 days'], ['90', 'Last 3 months'], ['', 'Last 12 months'], ['custom', 'Choose dates…']];

export function finishedFilters(ctx, f, { only = null } = {}) {
  const { app, draw } = ctx;
  const { state } = app;
  const set = (k) => (e) => { f[k] = e.target.value; draw(); };
  const reasons = [...new Set([...state.itemReasons, ...historyRecords(state).filter((r) => r.machine === TASK_LIST && r.reason).map((r) => r.reason), OTHER_REASON])];
  const pick = (name, label, key, options) => html`<label class="fb-field"><span>${label}</span><select name=${name} @change=${set(key)}>${options.map(([v, t]) => html`<option value=${v} ?selected=${v === f[key]}>${t}</option>`)}</select></label>`;
  return html`<label class="fb-field fb-search">${ico('search', 14)}<input name="fSearch" autocomplete="off" aria-label="Search finished items" placeholder="Title or job" .value=${f.q} @input=${set('q')}></label>
    ${only ? nothing : pick('fWho', 'Person', 'who', [['', 'Everyone'], ...historyPeople(state).map((p) => [p.id, p.label])])}
    ${pick('fReason', 'Reason', 'reason', [['', 'All'], ...reasons.map((r) => [r, r]), [NONE, 'No reason']])}
    ${pick('fPeriod', 'Finished', 'period', PERIODS)}
    ${f.period === 'custom' ? html`<label class="fb-field"><span>From</span><input type="date" name="fFrom" .value=${f.from} @change=${set('from')}></label>
      <label class="fb-field"><span>To</span><input type="date" name="fTo" .value=${f.to} @change=${set('to')}></label>` : nothing}
    ${f.q || f.who || f.reason || f.period !== '30' ? html`<button class="btn small quiet" data-clear-finished @click=${() => { Object.assign(f, newFinishedFilter()); draw(); }}>Clear</button>` : nothing}`;
}
export const periodLabel = (f) => (f.period === 'custom' ? 'chosen dates' : PERIODS.find(([v]) => v === f.period)[1].toLowerCase());

export function finishedTable(ctx, rows, { only = null } = {}) {
  const { state } = ctx.app;
  const open = (r) => openRef(ctx, r.weekId ? { id: r.taskId, x: r, record: true } : { id: r.taskId, x: r, record: false });
  return html`<section class="panel fin-panel" data-finished-list><div class="table-wrap"><table class="table htable fin-table">
    <thead><tr><th>Finished</th><th>Item</th><th>Reason</th>${only ? nothing : html`<th>Done by</th>`}<th>Linked machine job</th><th>Due</th></tr></thead>
    <tbody>${rows.map((r) => {
      const due = dueWords(r);
      const jobs = jobsOf(state, r);
      return html`<tr data-hrow=${r.taskId}><td class="nowrap">${fmtDay(new Date(r.finishedAt), { weekday: true })}</td>
        <td><button class="card-open" data-open-finished @click=${() => open(r)}><strong>${titleView(state, r)}</strong></button></td>
        <td>${reasonText(r) || html`<span class="muted">—</span>`}</td>${only ? nothing : html`<td data-done-by>${r.assignee ? doneByText(state, r, r.doneBy) : nameOf(state, r.doneBy)}</td>`}
        <td>${jobs.length ? jobs.map((j) => html`<div>${refLink(ctx, j, { words: `${j.x.machine} · ${reasonText(j.x)}` })}</div>`) : html`<span class="muted">—</span>`}</td>
        <td class="nowrap ${due.endsWith('late') ? 't-late' : due === 'on time' ? '' : 'muted'}" data-due-words>${due}</td></tr>`;
    })}</tbody></table>
    ${rows.length ? nothing : html`<p class="empty" data-no-finished>No finished items match.</p>`}</div></section>`;
}
