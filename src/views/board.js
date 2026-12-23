import { html, nothing } from 'lit-html';
import { tagPhotosBar } from './tagPhotos.js';
import { repeat } from 'lit-html/directives/repeat.js';
import { TASK_LIST, MACHINES, STATUS_LABEL, OPEN_LABEL, GENERAL_JOB, UNASSIGNED } from '../core/constants.js';
import { fmtMinutes, fmtClock, fmtDay } from '../core/format.js';
import { orderQueue, isDone, canMove } from '../core/tasks.js';
import { groupFor, jobNeeds, kindOf, machinesFor, KIND_LABEL } from '../core/jobs.js';
import { estimateFor, timeLeft, queueMinutes, progressOf, progressWords, hasSetups } from '../core/estimate.js';
import { dueState, canDeleteTask, canRunQueue } from '../core/cards.js';
import { riskLabel, riskText } from '../core/risk.js';
import { estimateFn, statsFor } from '../app/app.js';
import { titleView, jobTag, mrChip, requestWords, liveTasks, hours, hoursLeft, titleOf, workWords, activePeople, queueCounts, doneByText, leftText, pausedText, forecastFor, progressBar, downLine, leftTitle, STOPPED_WORDS, nameOf, avatar, ordinal, since, todayIso, clipCount, bigOver, overNote, startWarning } from './shared.js';
import { downAhead, plannedText } from '../core/downtime.js';
import { openDownForm, leaveCalendar, showMachine, openLabSetup } from './calendar.js';
import { ico } from './icons.js';
import { isOther, shownJob } from '../core/other.js';
import { ownerChip, openOwners } from './owners.js';
import { todayLine } from './todayLine.js';
import { linePlace } from '../core/week.js';
import { menuTrigger, menuList, menuPage, menuGo, isOpen } from './menu.js';

function sourceOf(state, t) {
  if (isOther(t)) return 'entered'; // its typed time is the only one it has
  const job = state.jobs.get(t.jobNumber);
  if (!job) return 'entered';
  const g = groupFor(t.machine, job);
  return estimateFor(t, job, statsFor(state, t.jobNumber, g)).source;
}

/** Moving to a machine the job has no time for: ask for the time on the card instead of moving with no estimate. */
export function pickMachine(ctx, t, e) {
  const machine = e.target.value;
  const job = ctx.app.state.jobs.get(t.jobNumber);
  if (job && !isOther(t) && machine !== UNASSIGNED && jobNeeds(job, machine) !== 'ok') {
    e.target.value = t.machine; // stay put until a time is given
    ctx.ui.moveTime = { id: t.id, machine, tpp: '', setup: '' };
    ctx.ui.card = null; // the time is asked for on the board, where the card will land
    if (ctx.app.role === 'team') { ctx.ui.teamView = 'board'; ctx.ui.teamCal = false; }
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
    run(app.setMachine(t.id, m.machine, { times, ...(m.beforeId !== undefined ? { beforeId: m.beforeId, lineSide: m.lineSide } : {}) }));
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
        <div class="card-title"><strong>${titleView(state, t)}</strong>
          <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>
          ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
        <span class="tag">Not moved yet</span>
      </div>
      <div class="card-sub">${workWords(t)} · from ${t.machine}</div>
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

/**
 * At most one flag on a board row, by priority: Late > At risk > Urgent > Overdue / Due today. A big overrun is no flag
 * any more: the running card's own "over by …" time turns amber instead (C2A1).
 */
export function oneFlag(state, t, risk) {
  if (risk) return html`<span class="flag ${risk.state === 'late' ? 'late' : 'risk'}" data-risk=${risk.state} title=${riskText(risk)}>${riskLabel(risk)}</span>`;
  if (t.urgent) return html`<span class="flag urgent" data-urgent-flag>Urgent</span>`;
  const ds = dueState(t, todayIso(), state.completions);
  if (ds === 'overdue') return html`<span class="flag late" data-due-tag="overdue">Overdue</span>`;
  if (ds === 'today') return html`<span class="flag due" data-due-tag="today">Due today</span>`;
  return nothing;
}

/**
 * The same flag drawn on a waiting row's parts line, shown instead of the one on the right when the column is narrow
 * (pass 2, #8). Only its look: the one on the right keeps the class and data attributes the rest of the app reads.
 */
function lowFlag(state, t, risk) {
  if (risk) return html`<span class="flag-look ${risk.state === 'late' ? 'late' : 'risk'}" title=${riskText(risk)}>${riskLabel(risk)}</span>`;
  if (t.urgent) return html`<span class="flag-look urgent">Urgent</span>`;
  const ds = dueState(t, todayIso(), state.completions);
  if (ds === 'overdue') return html`<span class="flag-look late">Overdue</span>`;
  if (ds === 'today') return html`<span class="flag-look due">Due today</span>`;
  return nothing;
}

/** The first waiting card of the same urgency above this one (Move to top puts it just above), or null. */
function topOfGroup(q, t) {
  const same = q.filter((x) => x.status === 'waiting' && Boolean(x.urgent) === Boolean(t.urgent));
  return same.length && same[0].id !== t.id ? same[0].id : null;
}

/**
 * Mark complete from the board: the card leaves its column, so a short note says so with Undo (Reopen) and a link to
 * the column's Done today list, which may be off screen (A2).
 */
export function completeWithUndo(ctx, t) {
  const { app, ui, run, draw } = ctx;
  const note = { id: t.id, machine: t.machine, title: t.machine === TASK_LIST ? t.title : titleOf(app.state, t), prev: t.status };
  ui.undoDone = note;
  run(app.setStatus(t.id, 'done'));
  clearTimeout(completeWithUndo.timer);
  completeWithUndo.timer = setTimeout(() => { if (ui.undoDone === note) { ui.undoDone = null; draw(); } }, 10000);
}

/** The "2238 · Gear marked complete · Undo · Done today" note after Mark complete on the board (and on the Task List). */
export function undoNote(ctx) {
  const { app, ui, run, draw } = ctx;
  const n = ui.undoDone;
  if (!n) return nothing;
  const done = app.state.tasks.find((t) => t.id === n.id);
  if (!done || !isDone(done, app.state.completions).done) return nothing;
  const showDone = () => {
    ui.undoDone = null; draw();
    setTimeout(() => { const el = document.querySelector(`[data-col="${n.machine}"] [data-done]`); if (el) el.scrollIntoView({ block: 'center' }); }, 0);
  };
  return html`<div class="toast undo-toast" role="status" data-undo-toast><span><strong>${n.title}</strong> marked complete</span>
    <button class="link-btn" data-undo-complete @click=${() => { ui.undoDone = null; run(app.setStatus(n.id, n.prev || 'waiting')); }}>Undo</button>
    ${n.machine === TASK_LIST ? nothing : html`<button class="link-btn" data-show-done @click=${showDone}>Done today</button>`}
    <button class="icon-x" aria-label="Close" data-undo-close @click=${() => { ui.undoDone = null; draw(); }}>×</button></div>`;
}

/** A card's "⋯" menu: Open details, Start / Pause / Resume, Assign to…, Mark urgent, Move up / down / to top, Move to machine…, Delete…. */
function cardMenu(ctx, t, q, name) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const id = `card:${t.id}`;
  const page = menuPage(ui, id);
  if (!page) return nothing;
  const waiting = t.status === 'waiting';
  if (page === 'assign') {
    const people = activePeople(state, t.assignee);
    return menuList(ctx, id, [
      { label: '← Back', attr: 'data-menu-back', page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'main') },
      'sep',
      { heading: `Assign ${name} to` },
      { label: OPEN_LABEL, attr: 'data-assign-to', value: '', checked: !t.assignee, icon: avatar(state, null, { label: false }), onSelect: () => run(app.setAssignee(t.id, null)) },
      ...people.map((p) => ({ label: p.label, attr: 'data-assign-to', value: p.id, checked: t.assignee === p.id, icon: avatar(state, p.id), onSelect: () => run(app.setAssignee(t.id, p.id)) })),
    ], { cls: 'card-menu', label: `Assign ${name} to` });
  }
  if (page === 'machine') {
    return menuList(ctx, id, [
      { label: '← Back', attr: 'data-menu-back', page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'main') },
      'sep',
      { heading: `Move ${name} to` },
      ...machinesFor(t).map((m) => ({ label: m, attr: 'data-move-to', value: m, checked: t.machine === m, onSelect: () => { if (m !== t.machine) pickMachine(ctx, t, { target: { value: m } }); } })),
      // Back to Unassigned (no machine yet) while nobody has started it (1.5.0).
      ...(t.status === 'waiting' ? ['sep', { label: 'Unassigned (decide later)', attr: 'data-move-to', value: UNASSIGNED, checked: t.machine === UNASSIGNED, onSelect: () => { if (t.machine !== UNASSIGNED) run(app.setMachine(t.id, UNASSIGNED)); } }] : []),
    ], { cls: 'card-menu', label: `Move ${name} to a machine` });
  }
  const confirming = ui.confirmDelete === t.id;
  // No machine yet (1.5.0): nothing to start; the first step is choosing a machine.
  const statusItems = t.machine === UNASSIGNED ? [{ label: 'Choose a machine…', icon: ico('move'), attr: 'data-choose-machine', page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'machine') }]
    : t.status === 'in_progress'
    ? [{ label: 'Pause', icon: ico('pause'), attr: 'data-menu-status', value: 'paused', onSelect: () => run(app.setStatus(t.id, 'paused')) },
      { label: 'Mark complete', icon: ico('check'), attr: 'data-menu-status', value: 'done', onSelect: () => completeWithUndo(ctx, t) }]
    : t.status === 'paused'
      ? [{ label: 'Resume', icon: ico('play'), attr: 'data-menu-status', value: 'in_progress', onSelect: () => run(app.setStatus(t.id, 'in_progress')) },
        { label: 'Mark complete', icon: ico('check'), attr: 'data-menu-status', value: 'done', onSelect: () => completeWithUndo(ctx, t) }]
      // Another job already running on this machine, or this one isn't first in line: Start asks first, in the card panel (C2A2).
      : [{ label: startWarning(state, t) ? 'Start…' : 'Start', icon: ico('play'), attr: 'data-menu-status', value: 'in_progress',
        onSelect: () => { if (startWarning(state, t)) { ui.card = { id: t.id, confirmStart: true }; } else run(app.setStatus(t.id, 'in_progress')); } }];
  const top = waiting ? topOfGroup(q, t) : null;
  // Urgent jobs always go first (pass 1, #5): say so where Move up / Move to top stop, instead of only greying them out.
  const urgentAbove = waiting && !t.urgent && q.some((x) => x.status === 'waiting' && x.urgent);
  const stuckBelowUrgent = urgentAbove && !canMove(q, t.machine, t.id, -1);
  const extra = confirming ? html`<div class="menu-confirm confirm" role="alertdialog" aria-label=${`Delete ${name}?`} data-confirm-id=${`delete-${t.id}`} data-return-to="data-delete">
      <span>Delete this task?</span>
      <span class="menu-confirm-btns"><button class="btn small danger" data-confirm-delete @click=${(e) => { e.stopPropagation(); ui.confirmDelete = null; ui.menu = null; run(app.deleteTask(t.id)); }}>Delete task</button>
      <button class="btn small" data-confirm-cancel @click=${(e) => { e.stopPropagation(); ui.confirmDelete = null; draw(); }}>Cancel</button></span></div>` : nothing;
  return menuList(ctx, id, [
    { label: 'Open details', icon: ico('open'), attr: 'data-open-details', aria: `Details of ${name}`, sub: 'Enter', onSelect: () => { ui.card = { id: t.id }; } },
    'sep',
    ...statusItems,
    { label: 'Assign to…', icon: ico('user'), attr: 'data-assign-menu', sub: t.assignee ? nameOf(state, t.assignee) : OPEN_LABEL, page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'assign') },
    { label: t.urgent ? 'Remove urgent' : 'Mark urgent', icon: ico('flag'), attr: 'data-urgent', aria: `Urgent: ${name}`, checked: Boolean(t.urgent), onSelect: () => run(app.toggleUrgent(t.id)) },
    'sep',
    // Running and paused work isn't in the waiting line, so it has no Move up / down / to top (A11).
    ...(waiting ? [
      { label: 'Move up', icon: ico('arrow'), attr: 'data-up', aria: `Move ${name} up`, sub: 'Alt ↑', keepOpen: true, disabled: !canMove(q, t.machine, t.id, -1), onSelect: () => run(app.move(t.id, -1)) },
      { label: 'Move down', icon: ico('down'), attr: 'data-down', aria: `Move ${name} down`, sub: 'Alt ↓', keepOpen: true, disabled: !canMove(q, t.machine, t.id, 1), onSelect: () => run(app.move(t.id, 1)) },
      { label: urgentAbove ? 'Move to top (below urgent)' : 'Move to top', icon: ico('top'), attr: 'data-move-top', aria: `Move ${name} to the top of its group`, keepOpen: true, disabled: !top, onSelect: () => run(app.moveTo(t.id, top)) },
      stuckBelowUrgent ? { info: 'Urgent jobs stay first. Mark this urgent to put it ahead of them.' } : null,
    ] : []),
    { label: 'Move to machine…', icon: ico('move'), attr: 'data-machine-menu', sub: t.machine, page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'machine') },
    // Deleting: the lead, or the team member who added the task (1.4.0).
    ...(canDeleteTask(t, { role: app.role, me: state.me.userId }) ? ['sep',
      { label: 'Delete…', icon: ico('trash'), attr: 'data-delete', aria: `Delete ${name}`, danger: true, keepOpen: true, onSelect: () => { ui.confirmDelete = t.id; draw(); } }]
      // Said, not just missing (pass 2, #11).
      : ['sep', { info: 'Delete: the lab lead, or whoever added it' }]),
  ], { cls: 'card-menu', label: `${name}: actions`, extra });
}

/** "New" (a comment or newly assigned since you last opened it): a small dot, named for screen readers. */
const unreadDot = (app, t) => (app.isUnread(t.id) ? html`<span class="new-label" data-unread title="A new comment, or given to you, in the last two days">New</span>` : nothing);

/** Alt+↑ / Alt+↓ on a card moves it in its queue (as Move up / Move down do). */
const altMove = (ctx, t) => (e) => {
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  if (e.target.closest && e.target.closest('[data-menu]')) return;
  e.preventDefault();
  if (t.status !== 'waiting') return;
  ctx.run(ctx.app.move(t.id, e.key === 'ArrowUp' ? -1 : 1));
};

const cardMenuButton = (ctx, name, t) => menuTrigger(ctx, `card:${t.id}`, { attr: 'data-card-menu', value: t.id, label: `${name}: actions`, content: ico('kebab') });

/** A running or paused card in the column's "Now" section: left-edge status colour, time left, progress. */
function nowCard(ctx, t, est, q, now, risk) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const name = titleOf(state, t);
  const left = timeLeft(t, est(t), now, state.downtime, state.hours);
  const words = leftText(left);
  const running = t.status === 'in_progress';
  const stopped = running && left && left.stopped;
  const src = sourceOf(state, t);
  const pausedAt = t.status === 'paused' ? since(t) : null;
  const stateWords = stopped ? STOPPED_WORDS : running ? 'Running' : pausedText(left);
  const p = progressOf(t);
  const over = bigOver(left, est(t));
  // A tap anywhere on the card (not on one of its buttons) opens it, as the title does (C2A7).
  const openAnywhere = (e) => {
    if (e.target.closest('button, a, input, select, textarea, [data-menu], [role="menu"]')) return;
    ui.card = { id: t.id }; draw();
  };
  return html`<article class="now-card ${running ? 'running' : 'paused'} ${stopped ? 'stopped' : ''} draggable ${isOpen(ui, `card:${t.id}`) ? 'menu-open' : ''} ${mineOnBoard(app, t) ? 'mine' : ''}" ?data-mine=${mineOnBoard(app, t)} data-task=${t.id} data-status=${t.status} data-urgent=${t.urgent ? 'true' : 'false'}
      data-drag=${t.id} data-drag-kind="machine" data-drag-to=${dragTo(t)} data-flip=${t.id} aria-label=${`${name}, ${STATUS_LABEL[t.status]}`} @keydown=${altMove(ctx, t)} @click=${openAnywhere}>
    <div class="r1"><button class="card-open title" data-open-card @click=${() => { ui.card = { id: t.id }; draw(); }}>${titleView(state, t)}</button>${unreadDot(app, t)}
      <div class="right">${oneFlag(state, t, risk)}<span class="who">${t.assignee ? nameOf(state, t.assignee) : ''}</span>${avatar(state, t.assignee)}${cardMenuButton(ctx, name, t)}</div></div>
    <div class="sub-line"><div class="meta card-sub">${workWords(t)}${setupWords(t)}${requestWords(state, t)}${src === 'history' ? ' · estimate from history' : src === 'override' ? ' · estimate set by hand' : ''}${clipCount(t, ctx)}</div>${mrChip(state, t)}</div>
    ${runState({ running, stopped, left, words, est: fmtMinutes(est(t)), estMin: est(t), label: stateWords, big: over, note: overNote(left, est(t)), since: pausedAt ? `since ${pausedLabel(pausedAt, now)}` : '' })}
    ${p ? html`<div class="prog">${progressBar(t, { words: false })}<span class="prog-words">${progressWords(p)}</span></div>` : nothing}
    ${running && p && p.of > 0 && p.done >= p.of ? html`<div class="all-parts-done" data-all-parts-done>All ${progressWords(p).replace(/^\d+ of /, '')} done —
      <button class="btn small complete-sm" data-all-done-complete @click=${() => completeWithUndo(ctx, t)}>Mark complete</button></div>` : nothing}
    ${cardMenu(ctx, t, q, name)}
  </article>`;
}

/**
 * The status line of a running or paused card: "● Running · est. 24 min ……… 15 min left" (amber once it has worked more
 * than 1.5× its estimate, with "over its estimate" when the words don't already say "over by"), "● Paused · 24 min left
 * ……… since 9:15 am", or in red "● Stopped — machine down ……… 40 min left" (data-left then holds the whole line, as the TV
 * and My tasks say it).
 */
export function runState({ running, stopped, left, words, est, estMin = null, label, big = false, note = '', since: sinceWords = '' }) {
  const title = leftTitle(estMin);
  if (stopped) {
    const rest = words && words.startsWith(STOPPED_WORDS) ? words.slice(STOPPED_WORDS.length).replace(/^ · /, '') : '';
    return html`<div class="state"><span class="left-line run-left stopped" data-left data-stopped title=${title}><span class="dot late" aria-hidden="true"></span>
      <span class="t-late">${STOPPED_WORDS}</span>${rest ? html`<span class="sr-only"> · </span><span class="right">${rest}</span>` : nothing}</span>
      <span class="sr-only">Estimate <span data-est>${est}</span></span></div>`;
  }
  if (running) {
    return html`<div class="state"><span class="dot run" aria-hidden="true"></span><span>${label}</span><span class="est-note">est. <span data-est>${est}</span></span>
      <span class="right">${words ? html`<span class="run-left ${big ? 'bigover' : ''}" ?data-big-over=${big} data-left title=${title}>${words}${note ? html`<span class="over-note" data-over-note> · ${note}</span>` : nothing}</span>` : nothing}</span></div>`;
  }
  // Paused: what is left when it was paused (its time worked is kept), the same words as the TV and the card panel.
  return html`<div class="state"><span class="dot hollow" aria-hidden="true"></span><span class="muted" data-left title=${title}>${label}</span>
    <span class="right muted">${sinceWords ? html`<span class="sr-only"> · </span>${sinceWords}` : nothing}<span class="sr-only"> · estimate <span data-est>${est}</span></span></span></div>`;
}

/** "2238 · Gear" with the job number never cut: only the part name shortens on a narrow column (pass 2, #8). */
const splitTitle = (state, t) => (isOther(t) ? html`${shownJob(t) ? html`<span class="t-jn">${jobTag(state, t.jobNumber)}</span>` : nothing}<span class="t-part">${shownJob(t) ? html`<span class="sr-only"> · </span>` : nothing}${t.title}</span>` : html`<span class="t-jn">${jobTag(state, t.jobNumber)}</span><span class="t-part"><span class="sr-only"> · </span>${titleOf(state, t).slice(t.jobNumber.length + 3)}</span>`);

/**
 * Unassigned (1.5.0): tasks with no machine yet, in a strip above the machines, waiting to be routed. Each row has its
 * "⋯" (Choose a machine…, Assign to…, …) and can be dragged onto a machine. Shown only while something is in it.
 */
function unassignedStrip(ctx, live, est, risks) {
  const q = orderQueue(live, UNASSIGNED);
  if (!q.length) return nothing;
  const mins = q.reduce((sum, t) => sum + (est(t) || 0), 0);
  const none = q.filter((t) => est(t) == null).length;
  return html`<section class="unassigned-strip bcol" data-col=${UNASSIGNED} data-drop=${UNASSIGNED} data-drop-kind="machine" data-unassigned aria-label="Unassigned: tasks with no machine yet">
    <div class="col-head"><div class="col-title"><h2>Unassigned</h2>
      <strong class="col-hours" data-hours title="The longest of each task's machine times, added up">${q.length} ${q.length === 1 ? 'task' : 'tasks'} · ~${hours(mins)}${none ? html` · <span class="noest-note">${none} with no estimate</span>` : nothing}</strong></div>
      <div class="col-sub status-note" data-unassigned-how>No machine yet: drag a task onto a machine, or use its ⋯ → Choose a machine…</div></div>
    <div class="unassigned-rows">${q.map((t, i) => row(ctx, t, est, q, i + 1, risks.get(t.id)))}</div>
  </section>`;
}

/** " · 3 setups" (or " · setup 2: Flipped" when only one of a job's setups was ticked) for a card with setups (1.6.0). */
const setupWords = (t) => (!hasSetups(t) ? '' : t.setups.length === 1 ? ` · ${t.setups[0].name}` : ` · ${t.setups.length} setups`);

/** The columns a card may be dropped on: a card with setups only goes to its kind of machine (and Unassigned while waiting). */
const dragTo = (t) => (kindOf(t) ? [...machinesFor(t), ...(t.status === 'waiting' ? [UNASSIGNED] : [])].join('|') : nothing);

/** On a technician's board, their own cards are marked (as My tasks has them); the lead's board marks nothing. */
const mineOnBoard = (app, t) => app.role === 'team' && Boolean(app.state.me.userId) && t.assignee === app.state.me.userId;

/** A waiting job: one line with its place, job · part, parts · reason, one flag, time and who. */
function row(ctx, t, est, q, pos, risk) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const name = titleOf(state, t);
  const src = sourceOf(state, t);
  return html`<article class="row draggable ${isOpen(ui, `card:${t.id}`) ? 'menu-open' : ''} ${mineOnBoard(app, t) ? 'mine' : ''}" ?data-mine=${mineOnBoard(app, t)} data-task=${t.id} data-status=${t.status} data-urgent=${t.urgent ? 'true' : 'false'}
      data-drag=${t.id} data-drag-kind="machine" data-drag-to=${dragTo(t)} data-flip=${t.id} aria-label=${`${name}, ${STATUS_LABEL[t.status]}`} @keydown=${altMove(ctx, t)}>
    <span class="grip" title="Drag to move" aria-hidden="true">${ico('grip')}</span><span class="pos" title=${`${ordinal(pos)} in line`}>${pos}</span>
    <div class="rmain"><div class="r1"><button class="card-open title split-title" data-open-card title=${name} @click=${() => { ui.card = { id: t.id }; draw(); }}>${splitTitle(state, t)}</button>${unreadDot(app, t)}</div>
      <div class="sub-line"><div class="meta card-sub"><span class="flag-low">${lowFlag(state, t, risk)}</span>${t.machine === UNASSIGNED && kindOf(t) ? html`<span class="kind-tag" data-kind=${kindOf(t)} title=${`Can only go to ${machinesFor(t).join(' or ')}`}>${KIND_LABEL[kindOf(t)]}</span>` : nothing}${workWords(t)}${setupWords(t)}${requestWords(state, t)}${src === 'history' ? ' · from history' : src === 'override' ? ' · set by hand' : ''}${clipCount(t, ctx)}</div>${mrChip(state, t)}</div></div>
    <div class="rside"><span class="flag-side">${oneFlag(state, t, risk)}</span><span class="est" data-est title=${t.machine === UNASSIGNED && !isOther(t) ? (hasSetups(t) ? 'Its setups added up' : 'The longest of its machine times: it has no machine yet') : nothing}>${t.machine === UNASSIGNED && !hasSetups(t) && !isOther(t) && est(t) != null ? '~' : ''}${fmtMinutes(est(t))}</span>${avatar(state, t.assignee)}${cardMenuButton(ctx, name, t)}</div>
    ${cardMenu(ctx, t, q, name)}
  </article>`;
}

/** "9:15 am", or "Mon 7 Dec, 9:15 am" when it was paused before today. */
function pausedLabel(iso, now) {
  const d = new Date(iso);
  const same = d.toDateString() === now.toDateString();
  return same ? fmtClock(d) : `${fmtDay(d, { weekday: true })}, ${fmtClock(d)}`;
}

/** A column's "⋯" menu: Mark down now…, Plan down time…, Open in Calendar, Show only late / at risk. */
function columnMenu(ctx, m, { down, flagged, only }) {
  const { ui, draw, app } = ctx;
  const id = `col:${m}`;
  const lead = app.role === 'admin';
  // The lead's Calendar is a tab; a team member's opens from the Calendar button in their header.
  const toCal = (fn) => { leaveCalendar(ui); fn(); if (lead) ui.tab = 'calendar'; else ui.teamCal = true; draw(); };
  return html`${menuTrigger(ctx, id, { attr: 'data-col-menu', value: m, label: `${m}: down time, calendar and filter`, content: ico('kebab') })}
    ${menuList(ctx, id, [
      down ? null : { label: 'Mark down now…', icon: ico('wrench'), attr: 'data-mark-down', value: m, aria: `Mark ${m} down…`, onSelect: () => toCal(() => openDownForm(ui, m, { fromBoard: true })) },
      lead ? { label: 'Plan down time…', icon: ico('cal'), attr: 'data-plan-down', value: m, onSelect: () => toCal(() => openDownForm(ui, m, { fromBoard: true, kind: 'planned' })) } : null,
      { label: 'Open in Calendar', icon: ico('cal'), attr: 'data-open-cal', value: m, onSelect: () => toCal(() => showMachine(ui, m)) },
      lead ? { label: 'Machine owners…', icon: ico('users'), attr: 'data-col-owners', value: m, onSelect: () => { openOwners(ui); draw(); } } : null,
      app.state.today[m] ? { label: 'Remove the Today line', icon: ico('x'), attr: 'data-clear-today', value: m, onSelect: () => ctx.run(app.clearTodayLine(m)) } : null,
      'sep',
      { label: 'Show only late / at risk', icon: ico('filter'), attr: 'data-risk-menu', value: m, checked: only, disabled: !flagged, onSelect: () => { ui.riskOnly = only ? null : m; draw(); } },
    ], { cls: 'col-menu', label: `${m} queue` })}`;
}

/**
 * A new lab's empty board: "Set up your lab" — yourself, People, Jobs and Lab hours, each ticked off by itself once done,
 * with a button to each place (they are otherwise only in the name menu and the Calendar's drawer) (A1, C2A3).
 *  - "Add yourself, then choose your name": until the name this PC uses is on the People list (else it reads "Someone").
 *  - People: once one person other than you is on the list.
 *  - Lab hours: once they are saved, or the admin has said the default hours are right ("These hours are right",
 *    remembered in settings/app as labHoursOk).
 */
export function setupSteps(state) {
  const me = state.me && state.me.userId;
  const active = state.people.filter((p) => p.active !== false);
  const meListed = Boolean(me) && active.some((p) => p.id === me);
  return [
    { key: 'me', label: 'Add yourself, then choose your name', done: meListed, go: 'Choose your name', who: true },
    { key: 'people', label: 'Add the people who use the lab', done: active.some((p) => p.id !== me), tab: 'people', go: 'People & reasons' },
    { key: 'jobs', label: 'Add your jobs and their times', done: [...state.jobs.keys()].some((k) => k !== GENERAL_JOB), tab: 'jobs', go: 'Job library' },
    { key: 'hours', label: 'Check the lab hours', done: Boolean(state.hoursDoc) || Boolean(state.settings && state.settings.labHoursOk), tab: 'calendar', go: 'Lab hours', confirm: true },
  ];
}
function setupChecklist(ctx, live) {
  const { app, ui, draw, run } = ctx;
  if (app.role !== 'admin') return nothing; // setting up the lab is the lead's
  const steps = setupSteps(app.state);
  if (live.some((t) => MACHINES.includes(t.machine)) || steps.every((x) => x.done)) return nothing;
  // The Lab hours drawer opened from here goes back to the board when it is closed (C2A3).
  const go = (x) => {
    if (x.who) { ctx.whoSwitch(); return; }
    leaveCalendar(ui); ui.tab = x.tab;
    if (x.key === 'hours') { openLabSetup(ui, 'hours'); ui.cal.returnTo = 'board'; }
    draw();
  };
  const week = weekWords(app.state.hours);
  return html`<section class="setup-list" data-setup-list aria-label="Set up your lab">
    <h2>Set up your lab</h2><p class="muted">Each step ticks itself off. Your first task comes after, with <strong>Add task</strong>; all of this is also in the menu under your name.</p>
    <ol>${steps.map((x) => html`<li class=${x.done ? 'done' : ''} data-setup-step=${x.key} ?data-done=${x.done}>
      <span class="tick" aria-hidden="true">${x.done ? ico('check', 14) : nothing}</span><span class="grow">${x.label}${x.done ? html`<span class="sr-only"> (done)</span>` : nothing}
        ${x.confirm && !x.done && week ? html`<span class="setup-note" data-setup-hours>${week}</span>` : nothing}</span>
      ${x.confirm && !x.done ? html`<button class="btn small" data-setup-hours-ok @click=${() => run(app.confirmLabHours())}>These hours are right</button>` : nothing}
      <button class="btn small ${x.done || x.confirm ? 'ghost' : ''}" data-setup-go=${x.key} @click=${() => go(x)}>${x.go}</button></li>`)}</ol>
  </section>`;
}

/** "Mon–Fri 8:00 am – 4:30 pm": the normal weekly hours in a few words, when every open day has the same hours. */
function weekWords(h) {
  const week = h && h.week;
  if (!week) return '';
  const order = [1, 2, 3, 4, 5, 6, 0];
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const open = order.filter((d) => week[d]);
  if (!open.length) return 'Closed every day';
  const same = open.every((d) => week[d].start === week[open[0]].start && week[d].end === week[open[0]].end);
  if (!same) return '';
  const run = open.length > 1 && open.every((d, i) => i === 0 || order.indexOf(d) === order.indexOf(open[i - 1]) + 1);
  const days = run ? `${names[open[0]]}–${names[open[open.length - 1]]}` : open.map((d) => names[d]).join(', ');
  const clock = (v) => fmtClock(new Date(`2000-01-01T${v}:00`));
  return `${days} ${clock(week[open[0]].start)} – ${clock(week[open[0]].end)}`;
}

/** Admin board: three queues ("Now", then the waiting line), plus each queue's Done today list. */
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
  // On a touch screen dragging can't be seen (the grip shows on hover): say once how to (pass 2, #12).
  const touchTip = html`<p class="touch-tip" data-touch-tip>Tip: press and hold a card, then drag it to reorder or move it to another machine. Or use its ⋯ menu.</p>`;
  return html`${undoNote(ctx)}${setupChecklist(ctx, live)}${touchTip}${tagPhotosBar(ctx)}${unassignedStrip(ctx, live, est, risks)}<div class="board admin-board">${MACHINES.map((m) => {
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
    const nowCards = shownHere.filter((x) => !x.pending && x.t.status !== 'waiting');
    const waitingCards = shownHere.filter((x) => x.pending || x.t.status === 'waiting');
    const waitPos = new Map(q.filter((t) => t.status === 'waiting').map((t, i) => [t.id, i + 1]));
    // The Today line (1.12.0) sits among the waiting cards; until it is first set, at the top, saying how to use it.
    const waitingIds = q.filter((t) => t.status === 'waiting').map((t) => t.id);
    const line = state.today[m] || null;
    const canLine = canRunQueue({ role: app.role, me: state.me.userId });
    const listed = [...waitingCards];
    if (waitingIds.length && !only && (line || canLine)) {
      const n = line ? linePlace(line, waitingIds) : 0;
      const last = n ? listed.findIndex((x) => !x.pending && x.t.id === waitingIds[n - 1]) : -1;
      listed.splice(last + 1, 0, { line: { machine: m, line, n, ids: waitingIds, can: canLine } });
    }
    return html`<section class="col bcol ${down ? 'is-down' : ''}" data-col=${m} data-drop=${m} data-drop-kind="machine" ?data-machine-down=${Boolean(down)} aria-label=${`${m} queue`}>
      <div class="col-head">
        <div class="col-title"><h2>${m}</h2>${down && f.machines[m].unknown
          ? html`<strong class="col-hours down-word" data-hours title="The machine is down with no back time, so no finish can be given">Finish unknown · ${hours(mins)} of work</strong>`
          : q.length ? html`<strong class="col-hours" data-hours title="Work left in this queue. A running job counts what is left of it: once parts done are recorded, the share of parts still to do">${hoursLeft(mins)}</strong>`
          : html`<strong class="col-hours" data-hours data-free>Free</strong>`}</div>
        <div class="col-sub col-meta"><span data-counts>${q.length ? queueCounts(q) : ''}</span>
          ${flagged.length ? html`<span class="dotsep" aria-hidden="true">·</span><button class="flagsum" data-risk-filter=${m} aria-pressed=${only ? 'true' : 'false'}
            title=${only ? 'Show every card in this column again' : 'Show only the jobs that are Late or At risk for their Needed by date'}
            @click=${() => { ctx.ui.riskOnly = only ? null : m; draw(); }}>${[nLate ? html`<span class="t-late">${nLate} late</span>` : '', nLate && nRisk ? ' · ' : '', nRisk ? html`<span class="t-risk">${nRisk} at risk</span>` : '']}</button>` : nothing}
          <span class="col-menu-host">${columnMenu(ctx, m, { down, flagged: flagged.length > 0, only })}</span></div>
        ${ownerChip(ctx, m, now)}
        ${down ? html`<div class="down-strip" data-down=${m}><span class="dot late" aria-hidden="true"></span>${downLine(down, now, 'down-word')}
            ${ctx.ui.confirmEndDown === down.id
              // Ending down time someone else entered can't be put back from a tablet (pass 2, #6): it asks first.
              ? html`<span class="confirm end-down-confirm" role="alertdialog" aria-label=${`${m} back up now?`} data-confirm-id=${`end-down-${down.id}`} data-return-to="data-end-down" data-end-down-confirm>
                  <span>${m} back up now? Down since ${pausedLabel(down.from, now)}${down.by ? ` · marked by ${nameOf(state, down.by)}` : ''}.</span>
                  <span class="menu-confirm-btns"><button class="btn small primary" data-end-down-yes @click=${() => { ctx.ui.confirmEndDown = null; run(app.endDowntime(down.id)); }}>Back up</button>
                    <button class="btn small" data-end-down-no data-confirm-cancel @click=${() => { ctx.ui.confirmEndDown = null; draw(); }}>Cancel</button></span></span>`
              : html`<button class="btn small end" data-end-down=${down.id} @click=${() => { ctx.ui.confirmEndDown = down.id; draw(); }}>End down time…</button>`}</div>` : nothing}
        ${ahead ? html`<div class="down-ahead" data-down-ahead=${m}>${plannedText(ahead, now)}</div>` : nothing}
        ${only ? html`<div class="risk-only status-note" data-risk-only>Showing only late / at risk · <button class="link-btn" data-risk-all @click=${() => { ctx.ui.riskOnly = null; draw(); }}>Show all ${q.length}</button></div>` : nothing}
      </div>
      ${nowCards.length ? html`<div class="sec">Now</div>` : nothing}
      ${repeat(nowCards, (x) => x.t.id, (x) => nowCard(ctx, x.t, est, q, now, risks.get(x.t.id)))}
      ${waitingCards.length ? html`<div class="sec">Waiting</div>` : nothing}
      ${repeat(listed, (x) => (x.line ? 'today-line' : x.pending ? `pending-${x.t.id}` : x.t.id), (x) => (x.line ? todayLine(ctx, x.line, now) : x.pending ? pendingCard(ctx, x.t) : row(ctx, x.t, est, q, waitPos.get(x.t.id), risks.get(x.t.id))))}
      ${q.length ? nothing : html`<div class="empty">Nothing queued.</div>`}
      ${done.length ? html`<div class="done-list" data-done><div class="sec">Done today</div>
        ${done.map((t) => html`<div class="done-row" data-done-task=${t.id}><span>${titleView(state, t)} · ${doneByText(state, t, isDone(t, state.completions).by)}</span>
          <button class="link-btn" data-reopen @click=${() => run(app.reopen(t.id))}>Reopen</button></div>`)}</div>` : nothing}
    </section>`;
  })}</div>`;
}
