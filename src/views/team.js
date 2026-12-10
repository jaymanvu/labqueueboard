import { html, nothing } from 'lit-html';
import { MACHINES, STATUS_LABEL, TASK_LIST } from '../core/constants.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { orderQueue, isDone } from '../core/tasks.js';
import { dueState, dueFirst, splitDone } from '../core/cards.js';
import { estimateFn } from '../app/app.js';
import { timeLeft, queueMinutes } from '../core/estimate.js';
import { connectionBanner } from './banner.js';
import { liveTasks, nameOf, hours, hoursLeft, leftText, reasonText, cardTags, todayIso, cardTitle, jobLine, dateLabel, statusLabel, ordinal, forecastFor, riskChip, progressControls, progressBar, downLine, LEFT_TITLE, panelOpen } from './shared.js';
import { checkIcon, plusIcon, openIcon } from './icons.js';
import { addItemDialog, openItemForm } from './taskList.js';
import { cardDetail, historyDetail } from './cardDetail.js';
import { searchBox } from './search.js';
import { calendarView, leaveCalendar } from './calendar.js';
import { downSoon, downAhead, downText, plannedText } from '../core/downtime.js';

/** Where a card of mine stands: running, paused, its place in the machine's line, or a Task List item's due date. */
function whereLabel(t, m, done, pos) {
  if (done.done) return `${m} · finished`;
  if (t.status === 'in_progress') return `${m} · running now`;
  if (t.status === 'paused') return `${m} · paused`;
  if (m === TASK_LIST) return t.dueDate ? `${m} · due ${dateLabel(t.dueDate)}` : pos === 0 ? `${m} · next up` : m;
  return pos >= 0 ? `${m} · ${ordinal(pos + 1)} in line` : m;
}

/** A machine card's estimate and, while it runs, the time left ("25 min left" or "over by 1 h 2 min"). */
function estWithLeft(t, est, now, finished, downtime, hours) {
  const left = timeLeft(t, est(t), now, downtime, hours);
  const words = finished ? null : leftText(left);
  return html`<span class="est-wrap"><span class="card-est">${fmtMinutes(est(t))}</span>
    ${words ? html`<span class="run-left ${left.stopped ? 'stopped' : left.over ? 'overrun' : ''}" ?data-stopped=${Boolean(left.stopped)} data-left title=${LEFT_TITLE}>${words}</span>` : nothing}</span>`;
}

/**
 * On my card for a machine that is down (or has planned down time before my job is expected to finish): a red
 * line saying so, so I don't walk to a machine that isn't running.
 */
function machineDownNote(state, f, t, now) {
  const fm = f.machines[t.machine];
  if (!fm) return nothing;
  if (fm.down) return html`<div class="my-down" data-my-down>${t.machine} ${downText(fm.down, now).replace(/^Down/, 'down')}</div>`;
  const block = fm.blocks.find((b) => b.id === t.id);
  const end = block && (block.end || block.start);
  const planned = downAhead(state.downtime, t.machine, now).find((e) => !end || Date.parse(e.from) < end.getTime());
  return planned ? html`<div class="my-down planned" data-my-down-planned>${t.machine}: ${plannedText(planned, now)}, before this job is expected to finish</div>` : nothing;
}

/** Team member page: who's using this PC, my tasks (machine + Task List), then the whole board. */
export function teamView(ctx, { previewAs = null } = {}) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const preview = previewAs !== null;
  const me = preview ? previewAs : state.me.userId;
  const est = estimateFn(state);
  const live = liveTasks(state);
  const today = todayIso();
  const now = new Date();
  const { f, risks } = forecastFor(state, now);
  let mine = [];
  for (const m of [...MACHINES, TASK_LIST]) {
    const q = orderQueue(state.tasks.filter((t) => t.status !== 'done' && (m !== TASK_LIST || t.assignee === me)), m);
    const waitingLive = orderQueue(live.filter((t) => m !== TASK_LIST || t.assignee === me), m).filter((t) => t.status === 'waiting');
    for (const t of q) {
      if (!me || t.assignee !== me) continue;
      const done = isDone(t, state.completions);
      const pos = waitingLive.findIndex((x) => x.id === t.id);
      mine.push({ t, done, where: whereLabel(t, m, done, pos) });
    }
  }
  // Overdue and due-today first; otherwise the queue order above. Finished cards go after the open ones
  // ("Done today"), except a card tapped since this person was picked, which keeps its place (splitDone).
  mine = dueFirst(mine, today, (x) => x.t);
  const groups = splitDone(mine, { isDone: (x) => x.done.done, idOf: (x) => x.t.id, placed: preview ? {} : ui.placed });
  const place = (id, group) => { ui.placed = { ...(ui.placed || {}), [id]: group }; };
  const me_ = state.people.find((p) => p.id === me);
  const myCard = ({ t, done, where }, group) => html`<article class="my-card" data-my=${t.id} data-flip=${'my-' + t.id} aria-label=${`${cardTitle(state, t)}, ${where}`}>
          <div class="card-top"><span class="status-note"><strong>${where}</strong></span>
            <span class="chips"><span class="chip ${done.done ? 'done' : t.status}">${done.done ? 'Done' : statusLabel(t)}</span>${done.done ? nothing : riskChip(risks.get(t.id))}</span></div>
          <div class="card-top"><button class="card-open my-title" data-open-card @click=${() => open(t)}>${cardTitle(state, t)}</button>
            ${t.machine === TASK_LIST ? nothing : estWithLeft(t, est, now, done.done, state.downtime, state.hours)}</div>
          ${t.machine === TASK_LIST ? html`<div class="card-job">${jobLine(state, t)}</div>` : nothing}
          <div class="card-sub">${t.machine === TASK_LIST ? (t.description || '').split('\n')[0] : `${t.parts} parts · ${reasonText(t)}`}</div>
          ${t.machine !== TASK_LIST && !done.done && t.status === 'in_progress' ? (preview ? progressBar(t) : progressControls(ctx, t)) : nothing}
          ${done.done || t.machine === TASK_LIST ? nothing : machineDownNote(state, f, t, now)}
          <div class="tags">${cardTags(state, t, { unread: !preview && app.isUnread(t.id) })}</div>
          ${done.done
            ? html`<div class="completed"><span>Completed at ${fmtClock(new Date(done.at))}</span>
                ${done.by === me && !preview ? html`<button class="link-btn" data-undo aria-label=${`Undo: ${cardTitle(state, t)} complete`} @click=${() => { place(t.id, group); run(app.undoOwn(t.id)); }}>Undo</button>` : nothing}</div>`
            : preview ? nothing : completeActions(t, where, group)}
        </article>`;
  const open = (t) => { ui.card = { id: t.id }; draw(); };
  // One tap completes running work and Task List items. A machine job still waiting in line hasn't been
  // started, so its button is smaller and asks first, naming the job: near-identical cards are easy to mix up.
  const completeActions = (t, where, group) => {
    const complete = () => { ui.confirmComplete = null; place(t.id, group); run(app.completeOwn(t.id)); };
    const name = cardTitle(state, t);
    const details = html`<button class="btn" data-open-details aria-label=${`Details of ${name}`} @click=${() => open(t)}>${openIcon} Details</button>`;
    if (t.machine === TASK_LIST || t.status !== 'waiting') {
      return html`<div class="my-actions"><button class="btn complete" data-complete aria-label=${`Mark ${name} complete`} @click=${complete}>${checkIcon} Mark complete</button>${details}</div>`;
    }
    if (ui.confirmComplete === t.id) {
      return html`<div class="confirm complete-confirm" role="alertdialog" aria-label=${`Mark ${name} complete?`} data-confirm-id=${`complete-${t.id}`} data-return-to="data-complete-waiting" data-complete-confirm>
        <span>Mark <strong>${cardTitle(state, t)}</strong> (${where}) complete? It hasn't been started.</span>
        <span class="my-actions"><button class="btn small complete-sm" data-complete-yes @click=${complete}>${checkIcon} Yes, mark complete</button>
          <button class="btn small" data-complete-no data-confirm-cancel @click=${() => { ui.confirmComplete = null; draw(); }}>Cancel</button></span></div>`;
    }
    return html`<div class="my-actions waiting-actions">${details}
      <button class="btn small" data-complete data-complete-waiting aria-label=${`Mark ${name} complete…`} @click=${() => { ui.confirmComplete = t.id; draw(); }}>${checkIcon} Mark complete…</button></div>`;
  };
  const calButton = html`<button class="btn small" data-calendar-view aria-pressed=${ui.teamCal ? 'true' : 'false'}
    @click=${() => { if (ui.teamCal) leaveCalendar(ui); ui.teamCal = !ui.teamCal; draw(); }}>${ui.teamCal ? 'Back to my tasks' : 'Calendar View'}</button>`;
  return html`<div class="page">${connectionBanner(state, ui)}
    <div class="page-in">
      <header class="top ${preview ? '' : 'team-head'}" ?data-team-head=${!preview}><h1>Metrology queue</h1>
        ${preview
          ? html`<span class="controls"><label class="field">Previewing the team view as
              <select data-preview-person .value=${me || ''} @change=${(e) => { ui.previewPerson = e.target.value; draw(); }}>
                <option value="" ?selected=${!me}>Choose a person</option>
                ${state.people.filter((p) => p.active !== false).map((p) => html`<option value=${p.id} ?selected=${p.id === me}>${p.label}</option>`)}
              </select></label>
              ${calButton}
              <button class="btn small" data-exit-preview @click=${() => { location.hash = ''; }}>Back to admin</button></span>`
          : html`<span class="controls">
              ${searchBox(ctx)}
              <button class="btn who-bar ${me ? '' : 'primary'}" data-who-switch @click=${ctx.whoSwitch}>${me_ ? html`Using this PC: <strong>${me_.label}</strong> · Switch` : 'Who are you?'}</button>
              ${calButton}
              <button class="btn small" data-open-pc @click=${ctx.openPcMenu}>This PC</button></span>`}</header>
      ${ui.toast && !panelOpen(ui) ? html`<div class="toast" role="alert" data-toast>${ui.toast}</div>` : nothing}
      ${ui.teamCal ? calendarView(ctx, { me }) : html`<section class="panel">
        <div class="panel-head"><h2>My tasks${me_ ? html`<span class="my-name" data-my-name> — ${me_.label}</span>` : nothing}</h2>
          ${!preview && me ? html`<button class="btn small" data-add-own @click=${() => { ui.addItem = openItemForm(ui, state, me); draw(); }}>${plusIcon} Add to my Task List</button>` : nothing}</div>
        ${!me ? html`<p class="empty">Choose who you are to see your tasks.</p>` : mine.length ? nothing : html`<p class="empty">Nothing assigned to you right now.</p>`}
        <div class="my-list">${groups.open.map((x) => myCard(x, 'open'))}</div>
        ${me && mine.length && !groups.open.length ? html`<p class="empty" data-all-done>Nothing left to do right now.</p>` : nothing}
        ${groups.done.length ? html`<h3 class="done-head" data-done-head>Done today (${groups.done.length})</h3>
          <div class="my-list" data-done-group>${groups.done.map((x) => myCard(x, 'done'))}</div>` : nothing}
      </section>
      <section class="panel" data-board>
        <div class="panel-head"><h2>Whole board</h2></div>
        <div class="board">${[...MACHINES, TASK_LIST].map((m) => {
          const q = m === TASK_LIST ? live.filter((t) => t.machine === TASK_LIST) : orderQueue(live, m);
          return html`<div class="col mini" data-col=${m}>
            <div class="col-head"><h3>${m}</h3><span class="col-meta" data-hours>${m === TASK_LIST ? `${q.length} to do`
              : f.machines[m].down && f.machines[m].unknown ? html`<strong class="down-word">Finish unknown</strong> · ${hours(queueMinutes(q, est, now, state.downtime, state.hours))} of work`
              : q.length ? hoursLeft(queueMinutes(q, est, now, state.downtime, state.hours))
              : html`<strong data-free>Free</strong>`}</span></div>
            ${m === TASK_LIST ? nothing : downLine(f.machines[m].down, now, 'down-word mini-down')}
            ${m === TASK_LIST ? nothing : downSoon(state.downtime, m, now).map((e) => html`<div class="down-ahead mini-down" data-planned-down=${e.id}>${plannedText(e, now)}</div>`)}
            ${q.map((t) => {
              const isMine = Boolean(me) && t.assignee === me;
              const overdue = dueState(t, today, state.completions) === 'overdue';
              const waitPos = q.filter((x) => x.status === 'waiting').indexOf(t) + 1;
              const status = m === TASK_LIST ? statusLabel(t) : t.status === 'waiting' ? `Waiting · ${ordinal(waitPos)} in line` : STATUS_LABEL[t.status];
              return html`<div class="mini-row ${isMine ? 'mine' : ''}" data-row=${t.id} ?data-mine=${isMine}>
              <span><button class="card-open" @click=${() => open(t)}><strong>${cardTitle(state, t)}</strong></button> <span class="status-note">· ${status}${t.urgent ? ' · urgent' : ''}${overdue ? html` · <span class="overdue-text" data-row-overdue>overdue</span>` : nothing}</span> ${riskChip(risks.get(t.id))}${t.status === 'in_progress' ? progressBar(t, { words: false }) : nothing}</span>
              <span class=${t.assignee ? '' : 'muted'}>${nameOf(state, t.assignee)}</span></div>`;
            })}
            ${q.length ? nothing : html`<div class="empty">Nothing queued.</div>`}
          </div>`;
        })}</div>
      </section>`}
    </div>
    ${ui.addItem ? addItemDialog(ctx) : nothing}
    ${ui.card ? cardDetail(ctx) : nothing}
    ${ui.histCard && !preview ? historyDetail(ctx) : nothing}
  </div>`;
}
