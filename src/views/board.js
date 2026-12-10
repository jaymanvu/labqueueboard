import { html, nothing } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { MACHINES, STATUSES, STATUS_LABEL, OPEN_LABEL } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { orderQueue, isDone, canMove } from '../core/tasks.js';
import { groupFor, jobNeeds } from '../core/jobs.js';
import { estimateFor, timeLeft, queueMinutes } from '../core/estimate.js';
import { estimateFn, statsFor } from '../app/app.js';
import { savedSelect } from './select.js';
import { liveTasks, hours, hoursLeft, titleOf, reasonText, cardTags, shortDate, activePeople, queueCounts, doneByText, leftText, forecastFor, riskChip, progressControls, downLine, LEFT_TITLE } from './shared.js';
import { downAhead, plannedText } from '../core/downtime.js';
import { openDownForm, leaveCalendar } from './calendar.js';
import { upIcon, downIcon, openIcon, gripIcon } from './icons.js';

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
    run(app.setMachine(t.id, m.machine, { times, ...(m.beforeId !== undefined ? { beforeId: m.beforeId } : {}) }));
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

/** Where a card waits for its time sits in a queue: In progress, Paused, Waiting urgent, Waiting. */
const groupOf = (t) => (t.status === 'in_progress' ? 0 : t.status === 'paused' ? 1 : t.urgent ? 2 : 3);

/**
 * A card on its way to a machine its job has no time for: shown in that column, where it will land,
 * with the time prompt, until the time is given (then it moves) or Cancel (then it goes back).
 */
function pendingCard(ctx, t) {
  const state = ctx.app.state;
  return html`<article class="card pending" data-task=${t.id} data-pending data-status=${t.status} data-urgent=${t.urgent ? 'true' : 'false'}>
    <div class="card-main">
      <div class="card-top">
        <div class="card-title"><strong>${titleOf(state, t)}</strong>
          <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>
          ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
        <span class="tag">Not moved yet</span>
      </div>
      <div class="card-sub">${t.parts} parts · ${reasonText(t)} · from ${t.machine}</div>
      ${moveTimePrompt(ctx, t)}
    </div>
  </article>`;
}

/** After the prompt first shows: bring it into view and put the cursor in the time box. */
function revealMoveTime(m) {
  if (m.shown) return;
  m.shown = true;
  setTimeout(() => {
    const box = document.querySelector('[data-move-time]');
    if (!box) return;
    const input = box.querySelector('input[name="moveTpp"]');
    if (input) input.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest' });
  }, 0);
}

function card(ctx, t, est, q, now, risk = null) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const left = timeLeft(t, est(t), now, state.downtime, state.hours);
  const leftWords = leftText(left);
  const people = activePeople(state, t.assignee);
  const waiting = t.status === 'waiting';
  const src = sourceOf(state, t);
  // Screen readers hear which job each button is for ("Move 3071 · Housing down"), not ten "Move down"s.
  const name = titleOf(state, t);
  // Every live card can be dragged to another machine; only waiting ones change place within a queue,
  // and only among the waiting cards of the same urgency (the arrows at either end of that group are off).
  return html`<article class="card draggable" data-task=${t.id} data-status=${t.status} data-urgent=${t.urgent ? 'true' : 'false'} data-drag=${t.id} data-drag-kind="machine" data-flip=${t.id} aria-label=${`${name}, ${STATUS_LABEL[t.status]}`}>
    <div class="mover">
      <span class="grip" title="Drag to move" aria-hidden="true">${gripIcon}</span>
      <button class="icon-btn" data-up aria-label=${`Move ${name} up`} ?disabled=${!waiting || !canMove(q, t.machine, t.id, -1)} @click=${() => run(app.move(t.id, -1))}>${upIcon}</button>
      <button class="icon-btn" data-down aria-label=${`Move ${name} down`} ?disabled=${!waiting || !canMove(q, t.machine, t.id, 1)} @click=${() => run(app.move(t.id, 1))}>${downIcon}</button>
    </div>
    <div class="card-main">
      <div class="card-top">
        <div class="card-title"><button class="card-open" data-open-card @click=${() => { ui.card = { id: t.id }; draw(); }}><strong>${titleOf(state, t)}</strong></button>
          <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>
          ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}${riskChip(risk)}</div>
        <span class="est-wrap"><span class="card-est" data-est>${fmtMinutes(est(t))}</span>
          ${leftWords ? html`<span class="run-left ${left.stopped ? 'stopped' : left.over ? 'overrun' : ''}" ?data-stopped=${Boolean(left.stopped)} data-left title=${LEFT_TITLE}>${leftWords}</span>` : nothing}</span>
      </div>
      <div class="card-sub">${t.parts} parts · ${reasonText(t)}${src === 'history' ? ' · estimate from history' : src === 'override' ? ' · estimate set by hand' : ''}</div>
      ${t.status === 'in_progress' ? progressControls(ctx, t, { onComplete: () => run(app.setStatus(t.id, 'done')) }) : nothing}
      <div class="tags">${cardTags(state, t, { unread: app.isUnread(t.id) })}${t.createdAt ? html`<span class="tag" data-assigned-tag>Assigned ${shortDate(t.createdAt)}</span>` : nothing}</div>
      <div class="controls">
        <label class="field">Assigned
          ${savedSelect({ key: `assign:${t.id}`, stored: t.assignee || '', attrs: 'data-assign', label: `${name}: assigned to`, onSave: (v) => run(app.setAssignee(t.id, v || null)),
            options: [['', OPEN_LABEL], ...people.map((p) => [p.id, p.label])] })}</label>
        <label class="field">Status
          ${savedSelect({ key: `status:${t.id}`, stored: t.status, attrs: 'data-status', label: `${name}: status`, onSave: (v) => run(app.setStatus(t.id, v)),
            options: STATUSES.map((s) => [s, STATUS_LABEL[s]]) })}</label>
        <label class="field">Machine
          ${savedSelect({ key: `machine:${t.id}`, stored: t.machine, attrs: 'data-machine', label: `${name}: machine`, onSave: (v, el) => pickMachine(ctx, t, { target: el }),
            options: MACHINES.map((m) => [m, m]) })}</label>
        <button class="btn small" data-open-details aria-label=${`Details of ${name}`} @click=${() => { ui.card = { id: t.id }; draw(); }}>${openIcon} Details</button>
        <button class="btn small urgent-btn" data-urgent aria-label=${`Urgent: ${name}`} aria-pressed=${t.urgent ? 'true' : 'false'} @click=${() => run(app.toggleUrgent(t.id))}>Urgent</button>
        ${ui.confirmDelete === t.id
          ? html`<span class="confirm" role="alertdialog" aria-label=${`Delete ${name}?`} data-confirm-id=${`delete-${t.id}`} data-return-to="data-delete">Delete this task?
              <button class="btn small danger" data-confirm-delete @click=${() => { ui.confirmDelete = null; run(app.deleteTask(t.id)); }}>Delete task</button>
              <button class="btn small" data-confirm-cancel @click=${() => { ui.confirmDelete = null; draw(); }}>Cancel</button></span>`
          : html`<button class="btn small" data-delete aria-label=${`Delete ${name}`} @click=${() => { ui.confirmDelete = t.id; draw(); }}>Delete</button>`}
      </div>
    </div>
  </article>`;
}

/** Admin board: three queues with controls, plus each queue's Done today list. */
export function boardView(ctx) {
  const { app, run, draw } = ctx;
  const state = app.state;
  const est = estimateFn(state);
  const live = liveTasks(state);
  const doneNow = state.tasks.filter((t) => isDone(t, state.completions).done);
  const now = new Date();
  const { f, risks } = forecastFor(state, now);
  // A card waiting for a machine time shows in the column it is going to, not in the one it is leaving.
  const mt = ctx.ui.moveTime;
  const moving = mt ? live.find((t) => t.id === mt.id) : null;
  if (moving) revealMoveTime(mt);
  return html`<div class="board">${MACHINES.map((m) => {
    const q = orderQueue(live, m);
    const done = doneNow.filter((t) => t.machine === m);
    const shown = q.filter((t) => !moving || t.id !== moving.id).map((t) => ({ t, pending: false }));
    if (moving && mt.machine === m && moving.machine !== m) {
      let at = mt.beforeId ? shown.findIndex((x) => x.t.id === mt.beforeId) : -1;
      if (at < 0) at = shown.filter((x) => groupOf(x.t) <= groupOf(moving)).length;
      shown.splice(at, 0, { t: moving, pending: true });
    }
    const down = f.machines[m].down;
    const ahead = downAhead(state.downtime, m, now)[0];
    // At risk / Late for their Needed by date in this column: counted in the header, which shows only those cards.
    const flagged = q.filter((t) => risks.has(t.id));
    const nLate = flagged.filter((t) => risks.get(t.id).state === 'late').length;
    const nRisk = flagged.length - nLate;
    const only = ctx.ui.riskOnly === m && flagged.length > 0;
    const shownHere = only ? shown.filter((x) => x.pending || risks.has(x.t.id)) : shown;
    const mins = queueMinutes(q, est, now, state.downtime, state.hours);
    return html`<section class="col ${down ? 'is-down' : ''}" data-col=${m} data-drop=${m} data-drop-kind="machine" ?data-machine-down=${Boolean(down)} aria-label=${`${m} queue`}>
      <div class="col-top">
        <div class="col-head"><h2>${m}</h2>
          <div class="col-meta">${down && f.machines[m].unknown
            ? html`<strong data-hours class="down-word" title="The machine is down with no back time, so no finish can be given">Finish unknown · ${hours(mins)} of work</strong>`
            : html`<strong data-hours title="Work left in this queue. A running job counts what is left of it: once parts done are recorded, the share of parts still to do">${hoursLeft(mins)}</strong>`} · <span data-counts>${queueCounts(q)}</span>
            ${down ? nothing : html` · <button class="link-btn down-mark" data-mark-down=${m} aria-label=${`Mark ${m} down…`}
              @click=${() => { leaveCalendar(ctx.ui); openDownForm(ctx.ui, m); ctx.ui.tab = 'calendar'; draw(); }}>Mark down…</button>`}</div></div>
        ${down ? html`<div class="down-box" data-down=${m}>${downLine(down, now, 'down-word')}
            <button class="btn small" data-end-down=${down.id} @click=${() => run(app.endDowntime(down.id))}>Back up — end down time</button></div>`
          : ahead ? html`<div class="down-ahead" data-down-ahead=${m}>${plannedText(ahead, now)}</div>` : nothing}
        ${flagged.length ? html`<div class="risk-sum" data-risk-sum=${m}>
          <button class="btn small ${nLate ? 'late' : 'atrisk'}" data-risk-filter=${m} aria-pressed=${only ? 'true' : 'false'}
            title=${only ? 'Show every card in this column again' : 'Show only the jobs that are At risk or Late for their Needed by date'}
            @click=${() => { ctx.ui.riskOnly = only ? null : m; draw(); }}>${[nRisk ? `${nRisk} at risk` : '', nLate ? `${nLate} late` : ''].filter(Boolean).join(' · ')}</button>
          ${only ? html`<span class="status-note" data-risk-only>Showing only these · <button class="link-btn" data-risk-all @click=${() => { ctx.ui.riskOnly = null; draw(); }}>Show all ${q.length}</button></span>` : nothing}</div>` : nothing}
      </div>
      ${repeat(shownHere, (x) => (x.pending ? `pending-${x.t.id}` : x.t.id), (x) => (x.pending ? pendingCard(ctx, x.t) : card(ctx, x.t, est, q, now, risks.get(x.t.id))))}
      ${q.length ? nothing : html`<div class="empty">Nothing queued.</div>`}
      ${done.length ? html`<div class="done-list" data-done><div class="label">Done today</div>
        ${done.map((t) => html`<div class="done-row" data-done-task=${t.id}><span>${titleOf(state, t)} · ${doneByText(state, t, isDone(t, state.completions).by)}</span>
          <button class="link-btn" data-reopen @click=${() => run(app.reopen(t.id))}>Reopen</button></div>`)}</div>` : nothing}
    </section>`;
  })}</div>`;
}
