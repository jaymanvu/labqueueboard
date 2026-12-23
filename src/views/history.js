import { html, nothing } from 'lit-html';
import { MACHINES, TASK_LIST } from '../core/constants.js';
import { historyDetail } from './cardDetail.js';
import { fmtClock, fmtIsoDate, fmtMinutes, fmtDay } from '../core/format.js';
import { csvForHistory } from '../core/backup.js';
import { periodRange } from '../core/stats.js';
import { historyRecords } from '../app/app.js';
import { nameOf, doneByText, reasonText, titleView } from './shared.js';
import { ico } from './icons.js';

const when = (iso) => { const d = new Date(iso); return `${fmtDay(d, { weekday: true })} ${fmtClock(d)}`; };

const DAY_MS = 86400000;
const shortDay = (isoDate) => { const [y, m, d] = isoDate.split('-').map(Number); return fmtDay(new Date(y, m - 1, d)); };

/** A Task List record: "Due 18 Dec · done 21 Dec (3 days late)", "Due 18 Dec · done 17 Dec (in time)" or "Done 21 Dec". */
export function itemDoneText(r) {
  const doneDay = fmtIsoDate(new Date(r.finishedAt));
  if (!r.dueDate) return `Done ${shortDay(doneDay)}`;
  const [y1, m1, d1] = r.dueDate.split('-').map(Number);
  const [y2, m2, d2] = doneDay.split('-').map(Number);
  const late = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS);
  return `Due ${shortDay(r.dueDate)} · done ${shortDay(doneDay)} (${late > 0 ? `${late} day${late === 1 ? '' : 's'} late` : 'in time'})`;
}

/** The same words on two lines, so they stay inside the Actual column: "Due 18 Dec" / "done 21 Dec (3 days late)" (A10). */
function itemDoneLines(r) {
  const words = itemDoneText(r);
  const cut = words.indexOf(' · ');
  if (cut < 0) return words;
  return html`<span class="nowrap">${words.slice(0, cut)}</span><span class="line-sep"> · </span><span class="nowrap line-2">${words.slice(cut + 3)}</span>`;
}

/** Actual minus estimated, in h and min like the times beside it: "+1 h 52 min", "−12 min". */
export const diffText = (d) => `${d > 0 ? '+' : '−'}${fmtMinutes(Math.abs(d))}`;

/** Everyone for the Person filter, by name; people who have left say so ("Sam (left)"). */
export function historyPeople(state) {
  return [...state.people]
    .map((p) => ({ id: p.id, label: `${p.label || 'Someone'}${p.active === false ? ' (left)' : ''}`, sort: String(p.label || '').toLowerCase() }))
    .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
}

/** History tab: finished tasks with estimated vs actual time, filters (job, machine, person, period) and CSV export. */
export function historyView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const f = (ui.hist ||= { job: '', machine: '', who: '', period: '', from: '', to: '' });
  const range = f.period ? periodRange(f.period, new Date(), f.from, f.to) : null;
  const inRange = (r) => { if (!range) return true; const t = Date.parse(r.finishedAt); return t >= range.from.getTime() && t < range.to.getTime(); };
  const rows = historyRecords(state)
    .filter((r) => (!f.job.trim() || [r.jobNumber, r.title].some((v) => (v || '').toLowerCase().startsWith(f.job.trim().toLowerCase())))
      && (!f.machine || r.machine === f.machine) && (!f.who || r.doneBy === f.who || r.assignee === f.who) && inRange(r))
    .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1));
  let est = 0;
  let act = 0;
  // Records flagged "Check this one — not counted" stay out of the totals until counted.
  for (const r of rows) if (r.estimatedMin != null && r.actualMin != null && !(r.flagged && r.excluded)) { est += r.estimatedMin; act += r.actualMin; }
  const pct = est ? Math.round(((act - est) / est) * 100) : null;
  const machineRows = rows.filter((r) => r.machine !== TASK_LIST).length;
  const toggle = (r) => (r.weekId ? app.setExcluded(r.weekId, r.taskId, !r.excluded) : app.setTaskExcluded(r.taskId, !r.excluded));
  const fileTag = range ? (f.period === 'custom' ? `${f.from}-to-${f.to}-` : `${fmtIsoDate(range.from).slice(0, 7)}-`) : '';
  async function exportCsv() {
    run(ctx.saveFile({ defaultName: `queue-history-${fileTag}${fmtIsoDate(new Date())}.csv`, data: csvForHistory(rows, state.jobs, (id) => nameOf(state, id)) }));
  }
  const people = historyPeople(state);
  // "In estimates": quiet unless something needs a look. A normal record says nothing (Counted, for screen readers);
  // left out says so in grey; more than 3x its estimate is the one amber flag. The switch shows on hover or focus.
  const countCell = (r) => {
    if (r.machine === TASK_LIST) return html`<span class="muted">Task List item</span>`;
    if (r.other) return html`<span class="muted">Other task</span>`; // never part of a job's estimates (1.16.0)
    const words = r.flagged && r.excluded ? 'Check this one — not counted' : r.excluded ? 'Left out of estimates' : r.flagged ? 'Counted (checked)' : 'Counted';
    const cls = r.flagged && r.excluded ? 'flag risk check-flag' : r.excluded || r.flagged ? 'h-mark' : 'sr-only';
    return html`<span class="count-cell"><span class=${cls} ?data-check=${Boolean(r.flagged)}
        title=${r.flagged ? 'Time worked is more than 3 times the estimate: was it left In progress? Count it only if the time is right.' : ''}>${words}</span>
      <button class="btn small quiet h-act" data-count ?disabled=${r.actualMin == null} aria-label=${`${r.excluded ? 'Count' : 'Don’t count'} ${r.jobNumber}${r.title ? ` · ${r.title}` : ''} in job history`}
        title=${r.excluded ? 'Use this record for the job\'s History estimates again' : 'Leave this record out of the job\'s History estimates'}
        @click=${() => run(toggle(r))}>${r.excluded ? 'Count it' : 'Don’t count'}</button></span>`;
  };
  const field = (label, control) => html`<label class="fb-field"><span>${label}</span>${control}</label>`;
  return html`<section class="panel hist">
    <div class="screen-head"><div><div class="cal-title"><h2>History</h2>
        <span class="q" tabindex="0" role="note" aria-label="About History">?<span class="tip" role="tooltip">The last 12 months. Older finished tasks are in the server-folder backup. Click a row for its details.</span></span></div>
      <p class="screen-sub stats-line" data-hist-summary><span class="stat-inline" data-stat><strong>${rows.length}</strong> finished <span class="period-label" data-hist-period>· ${range ? range.label : 'last 12 months'}</span></span>
        ${machineRows ? html`<span class="dotsep" aria-hidden="true">·</span><span class="stat-inline" data-stat><strong>${(est / 60).toFixed(1)} h</strong> estimated</span>
        <span class="dotsep" aria-hidden="true">·</span><span class="stat-inline" data-stat><strong>${(act / 60).toFixed(1)} h</strong> actual${pct === null ? '' : ` (${pct >= 0 ? '+' : ''}${pct}%)`}</span>` : nothing}</p></div>
      <div class="screen-acts"><button class="btn" data-export @click=${exportCsv}>${ico('download')} ${range ? `Export CSV (${range.label})` : 'Export CSV'}</button></div>
    </div>
    <div class="filter-bar" role="group" aria-label="Filter History">
      <label class="fb-field fb-search">${ico('search', 14)}<input name="hJob" autocomplete="off" aria-label="Job number" placeholder="Job number or title" .value=${f.job} @input=${(e) => { f.job = e.target.value; draw(); }}></label>
      ${field('Queue', html`<select name="hMachine" .value=${f.machine} @change=${(e) => { f.machine = e.target.value; draw(); }}>
        <option value="">All queues</option>${[...MACHINES, TASK_LIST].map((m) => html`<option value=${m} ?selected=${m === f.machine}>${m}</option>`)}</select>`)}
      ${field('Person', html`<select name="hWho" .value=${f.who} @change=${(e) => { f.who = e.target.value; draw(); }}>
        <option value="">Everyone</option>${people.map((p) => html`<option value=${p.id} ?selected=${p.id === f.who}>${p.label}</option>`)}</select>`)}
      ${field('Finished', html`<select name="hPeriod" @change=${(e) => { f.period = e.target.value; draw(); }}>
        <option value="" ?selected=${!f.period}>Last 12 months</option>
        <option value="this-month" ?selected=${f.period === 'this-month'}>This month</option>
        <option value="last-month" ?selected=${f.period === 'last-month'}>Last month</option>
        <option value="custom" ?selected=${f.period === 'custom'}>Choose dates…</option></select>`)}
      ${f.period === 'custom' ? html`${field('From', html`<input type="date" name="hFrom" .value=${f.from} @change=${(e) => { f.from = e.target.value; draw(); }}>`)}
        ${field('To', html`<input type="date" name="hTo" .value=${f.to} @change=${(e) => { f.to = e.target.value; draw(); }}>`)}` : nothing}
      ${f.job || f.machine || f.who || f.period ? html`<button class="btn small quiet" data-clear-filters @click=${() => { Object.assign(f, { job: '', machine: '', who: '', period: '', from: '', to: '' }); draw(); }}>Clear</button>` : nothing}
    </div>
    <div class="table-wrap"><table class="table htable">
      <thead><tr><th>Finished</th><th>Job</th><th>Queue</th><th class="num">Parts</th><th>Reason</th><th>Done by</th><th class="num">Estimated</th><th class="num">Actual</th><th>In estimates</th></tr></thead>
      <tbody>${rows.map((r) => {
        const d = r.actualMin != null && r.estimatedMin != null ? r.actualMin - r.estimatedMin : null;
        return html`<tr data-hrow=${r.taskId} class=${r.excluded && !r.other && r.machine !== TASK_LIST ? "excluded" : ""}>
          <td class="nowrap">${when(r.finishedAt)}</td><td><button class="card-open" data-open-history @click=${() => { ui.histCard = r; draw(); }}><strong>${titleView(state, r)}</strong></button>${r.title && r.jobNumber ? html`<div class="card-job">${r.jobNumber} · ${state.jobs.get(r.jobNumber)?.partName ?? (r.jobNumber === '0000' ? 'General / odd jobs' : '')}</div>` : ''}</td>
          <td>${r.machine}</td><td class="num">${r.machine === TASK_LIST || r.other ? '—' : r.parts}</td><td>${reasonText(r) || '—'}</td>
          <td data-done-by>${r.assignee ? doneByText(state, r, r.doneBy) : nameOf(state, r.doneBy)}</td>
          ${r.machine === TASK_LIST
            ? html`<td class="num muted">—</td><td class="num item-done" data-item-done>${itemDoneLines(r)}</td>`
            : html`<td class="num">${fmtMinutes(r.estimatedMin)}</td>
          <td class="num">${fmtMinutes(r.actualMin)}${d ? html`<span class="diff ${d > 0 ? 'over' : 'under'}">${diffText(d)}</span>` : nothing}</td>`}
          <td>${countCell(r)}</td>
        </tr>`;
      })}</tbody></table>
      ${rows.length ? nothing : html`<p class="empty">No finished tasks match these filters.</p>`}</div>
    ${ui.histCard ? historyDetail(ctx) : nothing}
  </section>`;
}
