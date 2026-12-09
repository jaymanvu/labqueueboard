import { html, nothing } from 'lit-html';
import { MACHINES, TASK_LIST } from '../core/constants.js';
import { historyDetail } from './cardDetail.js';
import { fmtClock, fmtIsoDate, fmtMinutes } from '../core/format.js';
import { csvForHistory } from '../core/backup.js';
import { historyRecords } from '../app/app.js';
import { nameOf, doneByText } from './shared.js';

const when = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${fmtClock(d)}`; };

/** History tab: finished tasks with estimated vs actual time, filters and CSV export. */
export function historyView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const f = (ui.hist ||= { job: '', machine: '', who: '' });
  const rows = historyRecords(state)
    .filter((r) => (!f.job.trim() || [r.jobNumber, r.title].some((v) => (v || '').toLowerCase().startsWith(f.job.trim().toLowerCase())))
      && (!f.machine || r.machine === f.machine) && (!f.who || r.doneBy === f.who || r.assignee === f.who))
    .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1));
  let est = 0;
  let act = 0;
  for (const r of rows) if (r.estimatedMin != null && r.actualMin != null) { est += r.estimatedMin; act += r.actualMin; }
  const pct = est ? Math.round(((act - est) / est) * 100) : null;
  const toggle = (r) => (r.weekId ? app.setExcluded(r.weekId, r.taskId, !r.excluded) : app.setTaskExcluded(r.taskId, !r.excluded));
  async function exportCsv() {
    run(ctx.saveFile({ defaultName: `queue-history-${fmtIsoDate(new Date())}.csv`, data: csvForHistory(rows, state.jobs, (id) => nameOf(state, id)) }));
  }
  const people = state.people.filter((p) => p.active !== false);
  return html`<section class="panel">
    <div class="panel-head"><h2>History</h2><span class="status-note">The last 12 months · older finished tasks are in the server-folder backup</span></div>
    <div class="controls">
      <label class="field">Job number<input name="hJob" autocomplete="off" placeholder="All jobs" .value=${f.job} @input=${(e) => { f.job = e.target.value; draw(); }}></label>
      <label class="field">Machine<select name="hMachine" .value=${f.machine} @change=${(e) => { f.machine = e.target.value; draw(); }}>
        <option value="">All queues</option>${[...MACHINES, TASK_LIST].map((m) => html`<option value=${m} ?selected=${m === f.machine}>${m}</option>`)}</select></label>
      <label class="field">Person<select name="hWho" .value=${f.who} @change=${(e) => { f.who = e.target.value; draw(); }}>
        <option value="">Everyone</option>${people.map((p) => html`<option value=${p.id} ?selected=${p.id === f.who}>${p.label}</option>`)}</select></label>
      <span style="flex:1"></span>
      <button class="btn small" data-export @click=${exportCsv}>Export CSV</button>
    </div>
    <div class="stats">
      <div class="stat" data-stat><span>Tasks finished</span><strong>${rows.length}</strong></div>
      <div class="stat" data-stat><span>Estimated</span><strong>${(est / 60).toFixed(1)} h</strong></div>
      <div class="stat" data-stat><span>Actual</span><strong>${(act / 60).toFixed(1)} h${pct === null ? '' : ` (${pct >= 0 ? '+' : ''}${pct}%)`}</strong></div>
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Finished</th><th>Job</th><th>Machine</th><th>Parts</th><th>Reason</th><th>Done by</th><th>Estimated</th><th>Actual</th><th>In job history</th></tr></thead>
      <tbody>${rows.map((r) => {
        const d = r.actualMin != null && r.estimatedMin != null ? r.actualMin - r.estimatedMin : null;
        return html`<tr data-hrow=${r.taskId} class=${r.excluded ? 'excluded' : ''}>
          <td>${when(r.finishedAt)}</td><td><button class="card-open" data-open-history @click=${() => { ui.histCard = r; draw(); }}><strong>${r.title || `${r.jobNumber} · ${state.jobs.get(r.jobNumber)?.partName ?? ''}`}</strong></button>${r.title && r.jobNumber ? html`<div class="card-job">${r.jobNumber} · ${state.jobs.get(r.jobNumber)?.partName ?? (r.jobNumber === '0000' ? 'General / odd jobs' : '')}</div>` : ''}</td>
          <td>${r.machine}</td><td>${r.parts}</td><td>${r.reason === 'Other' && r.reasonOther ? r.reasonOther : r.reason}</td>
          <td data-done-by>${r.assignee ? doneByText(state, r, r.doneBy) : nameOf(state, r.doneBy)}</td><td>${fmtMinutes(r.estimatedMin)}</td>
          <td>${fmtMinutes(r.actualMin)} ${d ? html`<span class=${d > 0 ? 'over' : 'under'}>${d > 0 ? '+' : '−'}${Math.abs(d)} min</span>` : nothing}</td>
          <td><span>${r.excluded ? 'Not counted' : 'Counted'}</span>
            <button class="btn small" data-count ?disabled=${r.actualMin == null} @click=${() => run(toggle(r))}>${r.excluded ? 'Count it' : 'Don’t count'}</button></td>
        </tr>`;
      })}</tbody></table>
      ${rows.length ? nothing : html`<p class="empty">No finished tasks match these filters.</p>`}</div>
    ${ui.histCard ? historyDetail(ctx) : nothing}
  </section>`;
}
