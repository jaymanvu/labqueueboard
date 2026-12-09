import { html, nothing } from 'lit-html';
import { MACHINES, STATUSES, STATUS_LABEL } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { orderQueue, isDone } from '../core/tasks.js';
import { groupFor, jobNeeds } from '../core/jobs.js';
import { estimateFor } from '../core/estimate.js';
import { estimateFn, statsFor } from '../app/app.js';
import { liveTasks, nameOf, hours, titleOf, reasonText, cardTags } from './shared.js';
import { upIcon, downIcon } from './icons.js';

function sourceOf(state, t) {
  const job = state.jobs.get(t.jobNumber);
  if (!job) return 'entered';
  const g = groupFor(t.machine, job);
  return estimateFor(t, job, statsFor(state, t.jobNumber, g)).source;
}

/** Moving to a machine the job has no time for: ask for the time on the card instead of moving with no estimate. */
function pickMachine(ctx, t, e) {
  const machine = e.target.value;
  const job = ctx.app.state.jobs.get(t.jobNumber);
  if (job && jobNeeds(job, machine) !== 'ok') {
    e.target.value = t.machine; // stay put until a time is given
    ctx.ui.moveTime = { id: t.id, machine, tpp: '', setup: '' };
    ctx.draw();
    return;
  }
  ctx.run(ctx.app.setMachine(t.id, machine));
}

function moveTimePrompt(ctx, t) {
  const { app, ui, draw, run } = ctx;
  const m = ui.moveTime;
  const job = app.state.jobs.get(t.jobNumber);
  const label = m.machine === 'CMM' ? 'CMM' : 'Atos';
  const ok = m.tpp.trim() !== '' && Number(m.tpp) > 0 && (m.setup.trim() === '' || Number(m.setup) >= 0);
  const confirm = () => {
    const times = { minPerPart: Number(m.tpp), ...(m.setup.trim() !== '' ? { setupMin: Number(m.setup) } : {}) };
    ui.moveTime = null;
    run(app.setMachine(t.id, m.machine, { times }));
  };
  return html`<div class="note missing" data-move-time>
    <strong>Job ${t.jobNumber} (${job ? job.partName : ''}) has no ${label} time yet</strong>
    <span>Enter it to move this task to ${m.machine}; it is saved to the job.</span>
    <div class="controls">
      <label class="field">${label} min per part<input name="moveTpp" inputmode="decimal" .value=${m.tpp} @input=${(e) => { m.tpp = e.target.value; draw(); }}></label>
      <label class="field">Setup min (optional)<input name="moveSetup" inputmode="decimal" placeholder="blank = 0" .value=${m.setup} @input=${(e) => { m.setup = e.target.value; draw(); }}></label>
      <button class="btn small primary" data-confirm-move ?disabled=${!ok} @click=${confirm}>Move to ${m.machine}</button>
      <button class="btn small" data-cancel-move @click=${() => { ui.moveTime = null; draw(); }}>Cancel</button>
    </div></div>`;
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
        <div class="card-title"><button class="card-open" data-open-card @click=${() => { ui.card = { id: t.id }; draw(); }}><strong>${titleOf(state, t)}</strong></button>
          <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>
          ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
        <span class="card-est" data-est>${fmtMinutes(est(t))}</span>
      </div>
      <div class="card-sub">${t.parts} parts · ${reasonText(t)}${src === 'history' ? ' · estimate from history' : src === 'override' ? ' · estimate set by hand' : ''}</div>
      <div class="tags">${cardTags(state, t, { unread: app.isUnread(t.id) })}</div>
      ${ui.moveTime && ui.moveTime.id === t.id ? moveTimePrompt(ctx, t) : nothing}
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
          <select data-machine .value=${t.machine} @change=${(e) => pickMachine(ctx, t, e)}>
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
