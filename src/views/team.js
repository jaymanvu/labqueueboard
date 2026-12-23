import { html, nothing } from 'lit-html';
import { STATUS_LABEL, TASK_LIST } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { orderQueue } from '../core/tasks.js';
import { dueState } from '../core/cards.js';
import { estimateFn } from '../app/app.js';
import { timeLeft, queueMinutes } from '../core/estimate.js';
import { connectionBanner } from './banner.js';
import { updateNote } from './updates.js';
import { titleView, liveTasks, hours, hoursLeft, leftText, pausedText, reasonText, todayIso, dateLabel, statusLabel, ordinal, forecastFor, riskChip, progressBar, downLine, leftTitle, panelOpen, avatar, bigOver, overNote } from './shared.js';
import { ico } from './icons.js';
import { menuTrigger, menuList } from './menu.js';
import { mySpace, spaceDialogs, customizeButton, watchSeen } from './mySpace.js';
import { mrTagsDialog, openMrTags } from './mrTags.js';
import { tagPhotosDialog, openTagPhotos, tagPhotosBar } from './tagPhotos.js';
import { addItemDialog, openItemForm } from './taskList.js';
import { cardDetail, historyDetail } from './cardDetail.js';
import { boardView } from './board.js';
import { addTaskDialog, openAddForm } from './addTask.js';
import { addedNote } from './admin.js';
import { searchBox } from './search.js';
import { calendarView, leaveCalendar } from './calendar.js';
import { downSoon, plannedText } from '../core/downtime.js';

export { SEEN_AFTER_MS } from './mySpace.js';

/** Team member page: who's using this PC, My tasks (Running now, Needs attention, Up next, Done today) or the whole board. */
export function teamView(ctx, { previewAs = null } = {}) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const preview = previewAs !== null;
  const me = preview ? previewAs : state.me.userId;
  const est = estimateFn(state);
  const live = liveTasks(state);
  const today = todayIso();
  const now = new Date();
  const { f, risks } = forecastFor(state, now);
  const me_ = state.people.find((p) => p.id === me);
  const open = (t) => { ui.card = { id: t.id }; draw(); };
  const view = ui.teamView === 'board' ? 'board' : 'mine';
  const space = mySpace(ctx, { me, preview });
  if (!preview && me && view === 'mine' && !ui.teamCal) setTimeout(() => watchSeen(app), 0);

  const calButton = html`<button class="tb" data-calendar-view aria-pressed=${ui.teamCal ? 'true' : 'false'}
    @click=${() => { if (ui.teamCal) leaveCalendar(ui); ui.teamCal = !ui.teamCal; draw(); }}>${ui.teamCal ? html`${ico('right', 18)} ${ui.teamView === 'board' ? 'Back to the board' : 'Back to my tasks'}` : html`${ico('cal', 18)} Calendar`}</button>`;
  const meMenu = me_
    ? html`<span class="menu-host">${menuTrigger(ctx, 'me', {
        cls: 'tb me', attr: 'data-me-menu', label: `Using this PC: ${me_.label}. Switch person or this PC`,
        content: html`${avatar(state, me)}<span class="me-name"><span class="sr-only">Using this PC: </span>${me_.label}</span>${ico('chev', 16)}`,
      })}${menuList(ctx, 'me', [
        { info: html`Using this PC: <strong>${me_.label}</strong>`, icon: ico('user', 14) },
        'sep',
        { label: 'Print MR tags…', icon: ico('file'), attr: 'data-open-mr-tags', onSelect: () => { openMrTags(ui, state); draw(); } },
        { label: 'Print production QR codes…', icon: ico('file'), attr: 'data-open-prd-codes', onSelect: () => { openMrTags(ui, state, 'prd'); draw(); } },
        { label: 'Tag photos…', icon: ico('file'), attr: 'data-open-tag-photos', onSelect: () => { openTagPhotos(ui); draw(); } },
        'sep',
        { label: 'Switch person…', icon: ico('switchUser'), attr: 'data-who-switch', sub: 'Not you?', onSelect: () => ctx.whoSwitch() },
        { label: 'This PC…', icon: ico('pc'), attr: 'data-open-pc', onSelect: () => ctx.openPcMenu() },
      ], { cls: 'me-menu', label: 'This PC' })}</span>
      <button class="tb switch-now" data-switch-now aria-label=${`Not ${me_.label}? Switch person`} @click=${() => ctx.whoSwitch()}><span class="sw-long">Not you? </span>Switch</button>`
    : html`<button class="tb primary who-bar" data-who-switch @click=${ctx.whoSwitch}>${ico('user', 18)} Who are you?</button>
      <button class="tb" data-open-pc title="This PC: how it is used, notifications, start with Windows" @click=${ctx.openPcMenu}>${ico('pc', 18)} This PC</button>`;

  // ---- the whole board, read-only: the admin board's quiet rows (B2) ----
  const isMineRow = (t) => Boolean(me) && t.assignee === me;
  const whoMark = (t) => html`<span class="who-mark ${isMineRow(t) ? 'is-me' : ''}">${avatar(state, t.assignee)}${isMineRow(t) ? html`<span class="sr-only"> (you)</span>` : nothing}</span>`;
  const boardFlag = (t) => {
    const r = risks.get(t.id);
    if (r) return riskChip(r);
    if (t.urgent) return html`<span class="flag urgent">Urgent</span>`;
    const ds = dueState(t, today, state.completions);
    if (ds === 'overdue') return html`<span class="flag late overdue-text" data-row-overdue>Overdue</span>`;
    if (ds === 'today') return html`<span class="flag due">Due today</span>`;
    return nothing;
  };
  const boardMachineRows = (q) => {
    const active = q.filter((t) => t.status !== 'waiting');
    const waiting = q.filter((t) => t.status === 'waiting');
    const nowRow = (t) => {
      const left = timeLeft(t, est(t), now, state.downtime, state.hours);
      const running = t.status === 'in_progress';
      const stopped = running && left.stopped;
      const words = running ? (leftText(left) || 'Running') : pausedText(left);
      const big = bigOver(left, est(t));
      const note = overNote(left, est(t));
      return html`<div class="mini-row nrow ${running ? (stopped ? 'stopped' : 'running') : 'paused'} ${isMineRow(t) ? 'mine' : ''}" data-row=${t.id} ?data-mine=${isMineRow(t)}>
        <div class="rmain"><button class="card-open" @click=${() => open(t)}><strong>${titleView(state, t)}</strong></button>
          <div class="meta"><span class="sr-only">${STATUS_LABEL[t.status]} · </span><span class="${stopped ? 't-late' : ''} ${big ? 'bigover' : ''}" ?data-big-over=${big} data-left title=${leftTitle(est(t))}>${words}${note ? html`<span class="over-note" data-over-note> · ${note}</span>` : nothing}</span></div>
          ${running ? progressBar(t, { words: false }) : nothing}</div>
        <div class="rside">${boardFlag(t)}${whoMark(t)}</div></div>`;
    };
    const waitRow = (t, i) => html`<div class="mini-row wrow ${isMineRow(t) ? 'mine' : ''}" data-row=${t.id} ?data-mine=${isMineRow(t)}>
        <span class="pos" aria-hidden="true">${i + 1}</span>
        <div class="rmain"><button class="card-open" @click=${() => open(t)}><strong>${titleView(state, t)}</strong></button>
          <div class="meta">${t.parts} parts · ${reasonText(t)}<span class="sr-only"> · Waiting · ${ordinal(i + 1)} in line</span></div></div>
        <div class="rside">${boardFlag(t)}<span class="est">${fmtMinutes(est(t))}</span>${whoMark(t)}</div></div>`;
    return html`${active.length ? html`<div class="sec">Now</div>${active.map(nowRow)}` : nothing}
      ${waiting.length ? html`<div class="sec">Waiting</div>${waiting.map(waitRow)}` : nothing}`;
  };
  const boardItemRow = (t) => html`<div class="mini-row wrow item ${isMineRow(t) ? 'mine' : ''}" data-row=${t.id} ?data-mine=${isMineRow(t)}>
      <div class="rmain"><button class="card-open" @click=${() => open(t)}><strong>${titleView(state, t)}</strong></button>
        <div class="meta">${statusLabel(t)}${t.dueDate ? ` · due ${dateLabel(t.dueDate)}` : ''}</div></div>
      <div class="rside">${boardFlag(t)}${whoMark(t)}</div></div>`;

  // Whole board (1.4.0): the same board the lead works on (Start / Pause, Assign, Move, drag and drop, Mark down now),
  // then the Task List, so a technician can run the queue from a shared tablet.
  const wholeBoard = html`<section class="whole team-board" data-board>${boardView(ctx)}</section>
  <section class="panel whole" data-team-tasklist>
    <div class="board">${[TASK_LIST].map((m) => {
      const q = m === TASK_LIST ? live.filter((t) => t.machine === TASK_LIST) : orderQueue(live, m);
      return html`<div class="col mini" data-col=${m}>
        <div class="col-head"><h3>${m}</h3><span class="col-meta" data-hours>${m === TASK_LIST ? `${q.length} to do`
          : f.machines[m].down && f.machines[m].unknown ? html`<strong class="down-word">Finish unknown</strong> · ${hours(queueMinutes(q, est, now, state.downtime, state.hours))} of work`
          : q.length ? hoursLeft(queueMinutes(q, est, now, state.downtime, state.hours))
          : html`<strong data-free>Free</strong>`}</span></div>
        ${m === TASK_LIST ? nothing : downLine(f.machines[m].down, now, 'down-word mini-down')}
        ${m === TASK_LIST ? nothing : downSoon(state.downtime, m, now).map((e) => html`<div class="down-ahead mini-down" data-planned-down=${e.id}>${plannedText(e, now)}</div>`)}
        ${m === TASK_LIST ? q.map((t) => boardItemRow(t)) : boardMachineRows(q)}
        ${q.length ? nothing : html`<div class="empty">Nothing queued.</div>`}
      </div>`;
    })}</div>
  </section>`;

  return html`<div class="page team-page">${connectionBanner(state, ui)}${preview ? nothing : updateNote(ctx)}
    <header class="hdr thdr top ${preview ? 'preview-head' : 'team-head'}" ?data-team-head=${!preview}><div class="brand">Metrology queue</div>
      ${preview
        ? html`<span class="controls"><label class="field">Previewing the team view as
            <select data-preview-person .value=${me || ''} @change=${(e) => { ui.previewPerson = e.target.value; draw(); }}>
              <option value="" ?selected=${!me}>Choose a person</option>
              ${state.people.filter((p) => p.active !== false).map((p) => html`<option value=${p.id} ?selected=${p.id === me}>${p.label}</option>`)}
            </select></label></span>
            <span class="thdr-right">${calButton}
            <button class="tb" data-exit-preview @click=${() => { location.hash = ''; }}>Back to admin</button></span>`
        : html`<span class="controls">${searchBox(ctx, { placeholder: 'Search' })}</span>
            <span class="thdr-right">${calButton}${meMenu}</span>`}</header>
    ${ui.toast && !panelOpen(ui) ? html`<div class="toast" role="alert" data-toast>${ui.toast}</div>` : nothing}
    ${ui.teamCal ? html`<div class="wrap">${calendarView(ctx, { me })}</div>` : html`<div class="wrap">
      <div class="bar2"><div class="seg two team-switch" role="group" aria-label="Show">
          <button data-team-view="mine" aria-pressed=${view === 'mine' ? 'true' : 'false'} @click=${() => { ui.teamView = 'mine'; ui.finMine = null; draw(); }}>My tasks${me ? ` · ${space.nOpen}` : ''}</button>
          <button data-team-view="board" aria-pressed=${view === 'board' ? 'true' : 'false'} @click=${() => { ui.teamView = 'board'; draw(); }}>Whole board</button></div>
        ${!preview && me ? html`<span class="team-adds">${customizeButton(ctx)}
          <button class="tb" data-add-own @click=${() => { ui.addItem = openItemForm(ui, state, me); draw(); }}>${ico('plus', 18)} Add to my list</button>
          <button class="btn primary" data-add @click=${() => { ui.add = openAddForm(ui, state); draw(); }}>${ico('plus', 18)} Add task</button></span>` : nothing}</div>
      ${view === 'board' ? wholeBoard : html`${me && !preview ? tagPhotosBar(ctx) : nothing}${space.view}`}
    </div>`}
    ${ui.addItem ? addItemDialog(ctx) : nothing}
    ${ui.add && !preview ? addTaskDialog(ctx) : nothing}
    ${preview ? nothing : spaceDialogs(ctx)}
    ${preview ? nothing : addedNote(ctx)}
    ${ui.card ? cardDetail(ctx) : nothing}
    ${ui.histCard && !preview ? historyDetail(ctx) : nothing}
    ${ui.mrTags && me && !preview ? mrTagsDialog(ctx) : nothing}
    ${ui.tagPhotos && me && !preview ? tagPhotosDialog(ctx) : nothing}
  </div>`;
}
