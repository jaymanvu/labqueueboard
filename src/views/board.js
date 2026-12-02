import { html, nothing } from 'lit-html';
import { MACHINES, STATUSES, STATUS_LABEL } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { orderQueue, isDone } from '../core/tasks.js';
import { groupFor } from '../core/jobs.js';
import { estimateFor, historyStats } from '../core/estimate.js';
import { estimateFn } from '../app/app.js';
import { liveTasks, nameOf, hours, titleOf, reasonText } from './shared.js';
import { upIcon, downIcon } from './icons.js';

function sourceOf(state, t) {
  const job = state.jobs.get(t.jobNumber);
  if (!job) return 'entered';
  const g = groupFor(t.machine, job);
  return estimateFor(t, job, historyStats(state.history, t.jobNumber, g, job)).source;
}

function card(ctx, t, est) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const people = state.people.filter((p) => p.active !== false || p.id === t.assignee);
  const waiting = t.status === 'waiting';
  const src = sourceOf(state, t);
  const drag = waiting ? {
    start: (e) => { ui.drag = t.id; e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; },
    over: (e) => { if (ui.drag && ui.drag !== t.id) e.preventDefault(); },
    drop: (e) => { e.preventDefault(); const id = ui.drag || e.dataTransfer.getData('text/plain'); ui.drag = null; if (id) run(app.moveBefore(id, t.id)); },
    end: () => { ui.drag = null; },
  } : null;
  return html`<article class="card" data-task=${t.id} data-status=${t.status} draggable=${waiting ? 'true' : 'false'}
      @dragstart=${drag ? drag.start : null} @dragover=${drag ? drag.over : null} @drop=${drag ? drag.drop : null} @dragend=${drag ? drag.end : null}>
    <div class="mover">
      <button class="icon-btn" data-up aria-label="Move up" ?disabled=${!waiting} @click=${() => run(app.move(t.id, -1))}>${upIcon}</button>
      <button class="icon-btn" data-down aria-label="Move down" ?disabled=${!waiting} @click=${() => run(app.move(t.id, 1))}>${downIcon}</button>
    </div>
    <div class="card-main">
      <div class="card-top">
        <div class="card-title"><strong>${titleOf(state, t)}</strong>
          <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>
          ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
        <span class="card-est" data-est>${fmtMinutes(est(t))}</span>
      </div>
      <div class="card-sub">${t.parts} parts · ${reasonText(t)}${src === 'history' ? ' · estimate from history' : src === 'override' ? ' · estimate set by hand' : ''}</div>
      <div class="controls">
        <label class="field">Assigned
          <select data-assign .value=${t.assignee || ''} @change=${(e) => run(app.setAssignee(t.id, e.target.value || null))}>
            <option value="" ?selected=${!t.assignee}>Open</option>
            ${people.map((p) => html`<option value=${p.id} ?selected=${p.id === t.assignee}>${p.label}</option>`)}
          </select></label>
        <label class="field">Status
          <select data-status .value=${t.status} @change=${(e) => run(app.setStatus(t.id, e.target.value))}>
            ${STATUSES.map((s) => html`<option value=${s} ?selected=${s === t.status}>${STATUS_LABEL[s]}</option>`)}
          </select></label>
        <label class="field">Machine
          <select data-machine .value=${t.machine} @change=${(e) => run(app.setMachine(t.id, e.target.value))}>
            ${MACHINES.map((m) => html`<option value=${m} ?selected=${m === t.machine}>${m}</option>`)}
          </select></label>
        <button class="btn small urgent-btn" data-urgent aria-pressed=${t.urgent ? 'true' : 'false'} @click=${() => run(app.toggleUrgent(t.id))}>Urgent</button>
        ${ui.confirmDelete === t.id
          ? html`<span class="confirm">Delete this task?
              <button class="btn small danger" data-confirm-delete @click=${() => { ui.confirmDelete = null; run(app.deleteTask(t.id)); }}>Delete task</button>
              <button class="btn small" @click=${() => { ui.confirmDelete = null; draw(); }}>Cancel</button></span>`
          : html`<button class="btn small" data-delete @click=${() => { ui.confirmDelete = t.id; draw(); }}>Delete</button>`}
      </div>
    </div>
  </article>`;
}

/** Admin board: three queues with controls, plus each queue's Done today list. */
export function boardView(ctx) {
  const { app, run } = ctx;
  const state = app.state;
  const est = estimateFn(state);
  const live = liveTasks(state);
  const doneNow = state.tasks.filter((t) => isDone(t, state.completions).done);
  return html`<div class="board">${MACHINES.map((m) => {
    const q = orderQueue(live, m);
    const running = q.filter((t) => t.status !== 'waiting').length;
    const done = doneNow.filter((t) => t.machine === m);
    return html`<section class="col" data-col=${m}>
      <div class="col-head"><h2>${m}</h2>
        <div class="col-meta"><strong data-hours>${hours(q.reduce((s, t) => s + (est(t) || 0), 0))}</strong> · ${running} running · ${q.length - running} waiting</div></div>
      ${q.map((t) => card(ctx, t, est))}
      ${q.length ? nothing : html`<div class="empty">Nothing queued.</div>`}
      ${done.length ? html`<div class="done-list" data-done><div class="label">Done today</div>
        ${done.map((t) => html`<div class="done-row" data-done-task=${t.id}><span>${titleOf(state, t)} · ${nameOf(state, isDone(t, state.completions).by || t.assignee)}</span>
          <button class="link-btn" data-reopen @click=${() => run(app.reopen(t.id))}>Reopen</button></div>`)}</div>` : nothing}
    </section>`;
  })}</div>`;
}
