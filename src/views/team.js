import { html, nothing } from 'lit-html';
import { MACHINES, STATUS_LABEL, TASK_LIST, UNASSIGNED } from '../core/constants.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { orderQueue, isDone } from '../core/tasks.js';
import { dueState, dueFirst, splitDone } from '../core/cards.js';
import { estimateFn } from '../app/app.js';
import { timeLeft, queueMinutes } from '../core/estimate.js';
import { connectionBanner } from './banner.js';
import { titleView, mrChip, liveTasks, nameOf, hours, hoursLeft, leftText, leftWords, pausedText, reasonText, todayIso, cardTitle, dateLabel, statusLabel, ordinal, forecastFor, riskChip, progressControls, progressBar, downLine, leftTitle, panelOpen, avatar, clipCount, bigOver, overNote, BIG_OVER } from './shared.js';
import { ico } from './icons.js';
import { menuTrigger, menuList } from './menu.js';
import { ownersStrip } from './owners.js';
import { mrTagsDialog, openMrTags } from './mrTags.js';
import { tagPhotosDialog, openTagPhotos, tagPhotosBar } from './tagPhotos.js';
import { repeatLabel } from '../core/repeat.js';
import { addItemDialog, openItemForm } from './taskList.js';
import { newFinishedFilter, finishedItems, finishedFilters, finishedTable, periodLabel } from './finished.js';
import { jobsOf, refLink } from './itemLinks.js';
import { cardDetail, historyDetail } from './cardDetail.js';
import { boardView } from './board.js';
import { addTaskDialog, openAddForm } from './addTask.js';
import { addedNote } from './admin.js';
import { searchBox } from './search.js';
import { calendarView, leaveCalendar } from './calendar.js';
import { downSoon, downAhead, downText, plannedText } from '../core/downtime.js';

/** Where a card of mine stands: running, paused, its place in the machine's line, or a Task List item's due date. */
function whereLabel(t, m, done, pos) {
  if (done.done) return `${m} · finished`;
  if (t.status === 'in_progress') return `${m} · running now`;
  if (t.status === 'paused') return `${m} · paused`;
  if (m === UNASSIGNED) return 'Unassigned · no machine yet';
  if (m === TASK_LIST) return t.dueDate ? `${m} · due ${dateLabel(t.dueDate)}` : pos === 0 ? `${m} · next up` : m;
  return pos >= 0 ? `${m} · ${ordinal(pos + 1)} in line` : m;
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

/** Which part of My tasks a card goes in: "now" (running or paused), "attention" (overdue, due today, Late, At risk) or "next". */
function sectionOf(t, today, risks) {
  if (t.machine !== TASK_LIST && (t.status === 'in_progress' || t.status === 'paused')) return 'now';
  const ds = dueState(t, today, null);
  if (ds === 'overdue' || ds === 'today' || risks.get(t.id)) return 'attention';
  return 'next';
}

/** Up next shows this many rows, then "Show all N". */
const NEXT_SHOWN = 6;

/** The one flag on a My tasks row: Late > At risk > Overdue > Due today (with the date). */
function myFlag(state, t, risk, today) {
  if (risk) return riskChip(risk);
  const ds = dueState(t, today, state.completions);
  if (ds === 'overdue') return html`<span class="flag late" data-due-tag="overdue">Overdue${t.dueDate ? ` · ${dateLabel(t.dueDate)}` : ''}</span>`;
  if (ds === 'today') return html`<span class="flag due" data-due-tag="today">Due today</span>`;
  return nothing;
}

/**
 * "New" (a comment or newly assigned since you last opened it): a small word, named for screen readers. Never on running
 * or paused work (C2B5): that is already in front of the person. data-seen-id lets the view clear it once the row has been
 * on screen for a few seconds (seenWatch).
 */
const newDot = (on, t) => (on && t.status !== 'in_progress' && t.status !== 'paused'
  ? html`<span class="new-label" data-unread data-seen-id=${t.id} title="A new comment, or given to you, in the last two days">New</span>` : nothing);

/** "New" clears once its row has been on screen in My tasks for this long (per person, C2B5). */
export const SEEN_AFTER_MS = 3000;
const seenSince = new Map();
let seenTimer = null;
/**
 * While My tasks shows rows marked New: every second, note which are on screen (not under a dialog); one that has been in
 * sight for SEEN_AFTER_MS is marked seen for the person using the PC (seen/<person>), so New goes away for them only.
 */
function watchSeen(app) {
  if (seenTimer || typeof document === 'undefined' || typeof setInterval !== 'function') return;
  seenTimer = setInterval(() => {
    const me = app.state.me.userId;
    const els = [...document.querySelectorAll('[data-my-tasks] [data-seen-id]')];
    if (!me || !els.length) { seenSince.clear(); clearInterval(seenTimer); seenTimer = null; return; }
    if (document.querySelector('[data-dialog]')) return;
    const at = Date.now();
    const keep = new Set();
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom <= 0 || r.top >= innerHeight) continue;
      const key = `${me}|${el.dataset.seenId}`;
      keep.add(key);
      if (!seenSince.has(key)) seenSince.set(key, at);
      else if (at - seenSince.get(key) >= SEEN_AFTER_MS) { seenSince.delete(key); app.markSeen(el.dataset.seenId).catch(() => {}); }
    }
    for (const k of [...seenSince.keys()]) if (!keep.has(k)) seenSince.delete(k);
  }, 1000);
}

/** Team member page: who's using this PC, My tasks (Running now, Needs attention, Up next, Done today) or the whole board. */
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
  const placed = preview ? {} : (ui.placed || {});
  const groups = splitDone(mine, { isDone: (x) => x.done.done, idOf: (x) => x.t.id, placed });
  // A card tapped since the name was picked stays in the part of the list it was tapped in.
  const secOf = (x) => (placed[x.t.id] && ui.placedSec && ui.placedSec[x.t.id]) || sectionOf(x.t, today, risks);
  const place = (id, group, sec) => { ui.placed = { ...(ui.placed || {}), [id]: group }; ui.placedSec = { ...(ui.placedSec || {}), [id]: sec }; };
  const me_ = state.people.find((p) => p.id === me);
  const open = (t) => { ui.card = { id: t.id }; draw(); };
  const view = ui.teamView === 'board' ? 'board' : 'mine';
  const nOpen = mine.filter((x) => !x.done.done).length;
  if (!preview && me && view === 'mine' && !ui.teamCal) setTimeout(() => watchSeen(app), 0);

  // ---- one card or row ----
  const completed = (t, done, sec, group) => html`<div class="completed"><span>Completed at ${fmtClock(new Date(done.at))}</span>
    ${done.by === me && !preview ? html`<button class="link-btn" data-undo aria-label=${`Undo: ${cardTitle(state, t)} complete`} @click=${() => { place(t.id, group, sec); run(app.undoOwn(t.id)); }}>Undo</button>` : nothing}</div>`;
  const details = (t, label = false) => html`<button class=${label ? 'tb' : 'go'} data-open-details aria-label=${`Details of ${cardTitle(state, t)}`} @click=${() => open(t)}>${label ? html`Details ${ico('right', 16)}` : html`<span class="sr-only">Details</span>${ico('right', 20)}`}</button>`;
  const nowCard = ({ t, done, where }, group, sec) => {
    const name = cardTitle(state, t);
    const left = timeLeft(t, est(t), now, state.downtime, state.hours);
    const running = t.status === 'in_progress';
    const stopped = running && left && left.stopped;
    // Stopped while the machine is down: the head says so once ("Stopped on CMM"), the red box below says why, and the
    // time is only the time (C2B4: it used to say "Running now", "Stopped — machine down" and the down line).
    const words = done.done ? null : running ? (stopped ? (left.minutes === null ? '' : leftWords(left)) : leftText(left)) : pausedText(left);
    const head = done.done ? where : stopped ? `Stopped on ${t.machine}` : running ? `Running now on ${t.machine}` : `Paused on ${t.machine}`;
    const subParts = [`${t.parts} parts`, reasonText(t), t.neededBy ? `needed by ${dateLabel(t.neededBy)}` : null].filter(Boolean).join(' · ');
    const big = !done.done && bigOver(left, est(t));
    // The quiet over note: whenever the board shows this job as over (amber), My tasks says so too (C2B2).
    const note = big ? `More than ${BIG_OVER}× its ${fmtMinutes(est(t))} estimate` : '';
    return html`<article class="tcard ${done.done ? 'finished' : running ? (stopped ? 'stopped' : 'run') : 'paused'}" data-my=${t.id} data-flip=${'my-' + t.id} aria-label=${`${name}, ${where}`}>
      <div class="tc-where"><span class="dot ${done.done ? 'done' : stopped ? 'late' : running ? 'run' : 'hollow'}" aria-hidden="true"></span><span class="status-note"><strong class=${stopped ? 't-late' : ''} data-my-head>${head}</strong></span>
        <span class="chip sr-only">${done.done ? 'Done' : statusLabel(t)}</span>${done.done ? nothing : riskChip(risks.get(t.id))}${newDot(!preview && app.isUnread(t.id) && !done.done, t)}</div>
      <div class="t1"><button class="card-open my-title" data-open-card @click=${() => open(t)}>${titleView(state, t)}</button>
        ${words ? html`<span class="left run-left ${stopped ? 'stopped' : ''} ${running ? '' : 'muted-left'}" ?data-stopped=${Boolean(stopped)} data-left title=${leftTitle(est(t))}>${words}</span>` : nothing}</div>
      <div class="sub card-sub">${subParts}${clipCount(t, ctx)} ${mrChip(state, t)}</div>
      ${note ? html`<div class="over-quiet" data-over-note>${note}</div>` : nothing}
      ${!done.done && running ? (preview ? progressBar(t) : progressControls(ctx, t)) : nothing}
      ${done.done ? nothing : machineDownNote(state, f, t, now)}
      ${done.done ? completed(t, done, sec, group)
        : preview ? nothing
          // On a paused job Mark complete is not the big button: the job is on hold, finishing it is not the next step (C2B1).
          : html`<div class="tact">${running ? nothing : html`<button class="tb primary" data-my-resume aria-label=${`Resume ${name}`} @click=${() => run(app.setOwnStatus(t.id, 'in_progress'))}>${ico('play', 18)} Resume</button>`}<button class="tb ${running ? 'primary' : ''} complete" data-complete aria-label=${`Mark ${name} complete`} @click=${() => { ui.confirmComplete = null; place(t.id, group, sec); run(app.completeOwn(t.id)); }}>${ico('check', 18)} Mark complete</button>${running ? html`<button class="tb" data-my-pause aria-label=${`Pause ${name}`} @click=${() => run(app.setOwnStatus(t.id, 'paused'))}>${ico('pause', 18)} Pause</button>` : nothing}${details(t, true)}</div>`}
    </article>`;
  };
  const row = ({ t, done, where }, group, sec) => {
    const name = cardTitle(state, t);
    const item = t.machine === TASK_LIST;
    const risk = done.done ? null : risks.get(t.id);
    const extra = item
      ? [reasonText(t), t.repeat ? `repeats ${repeatLabel(t.repeat)}` : null].filter(Boolean)
      : [`${t.parts} parts`, reasonText(t), t.neededBy ? `needed by ${dateLabel(t.neededBy)}` : null].filter(Boolean);
    // One tap completes Task List items (and anything not waiting in a machine's line); a waiting machine job is
    // completed from its panel, which asks first.
    const oneTap = item || t.status !== 'waiting';
    return html`<article class="trow ${done.done ? 'finished' : ''}" data-my=${t.id} data-flip=${'my-' + t.id} aria-label=${`${name}, ${where}`}>
      <div class="rmain"><div class="title"><button class="card-open" data-open-card @click=${() => open(t)}>${titleView(state, t)}</button>${newDot(!preview && app.isUnread(t.id) && !done.done, t)}</div>
        <div class="where card-top"><span class="status-note">${where}</span>${extra.length ? html`<span class="where-more"> · ${extra.join(' · ')}</span>` : nothing}${item ? jobsOf(state, t).map((r) => html` ${refLink(ctx, r)}`) : nothing}${clipCount(t, ctx)} ${mrChip(state, t)}</div>
        <span class="chip sr-only">${done.done ? 'Done' : statusLabel(t)}</span></div>
      <div class="rside">${done.done ? nothing : myFlag(state, t, risk, today)}
        ${!item && !done.done ? html`<span class="muted">${fmtMinutes(est(t))}</span>` : nothing}
        ${done.done ? completed(t, done, sec, group)
          : preview || !oneTap ? nothing
            : html`<button class="tb complete-row" data-complete aria-label=${`Mark ${name} complete`} @click=${() => { ui.confirmComplete = null; place(t.id, group, sec); run(app.completeOwn(t.id)); }}>${ico('check', 18)} Mark complete</button>`}
        ${details(t)}</div>
    </article>`;
  };

  // ---- the sections ----
  const bySec = { now: [], attention: [], next: [] };
  for (const x of groups.open) bySec[secOf(x)].push(x);
  /** Machines down (or with planned down time before my job is expected to finish) for the rows of a section: said once, in its header. */
  const downNotes = (list) => {
    const out = [];
    const seen = new Set();
    for (const { t, done } of list) {
      if (done.done || t.machine === TASK_LIST) continue;
      const fm = f.machines[t.machine];
      if (!fm) continue;
      if (fm.down && !seen.has(`d${t.machine}`)) {
        seen.add(`d${t.machine}`);
        out.push(html`<span class="gnote t-late" data-my-down><span class="dot late" aria-hidden="true"></span>${t.machine} ${downText(fm.down, now).replace(/^Down/, 'down')}</span>`);
      } else if (!fm.down && !seen.has(`p${t.machine}`)) {
        const block = fm.blocks.find((b) => b.id === t.id);
        const end = block && (block.end || block.start);
        const planned = downAhead(state.downtime, t.machine, now).find((e) => !end || Date.parse(e.from) < end.getTime());
        if (planned) {
          seen.add(`p${t.machine}`);
          out.push(html`<span class="gnote t-risk" data-my-down-planned>${t.machine}: ${plannedText(planned, now)}, before this job is expected to finish</span>`);
        }
      }
    }
    return out;
  };
  const showAll = Boolean(ui.nextAll);
  const nextShown = showAll || bySec.next.length <= NEXT_SHOWN + 1 ? bySec.next : bySec.next.slice(0, NEXT_SHOWN);
  const group = (key, title, list, rows, more = nothing) => (list.length ? html`<section class="group" data-my-section=${key} aria-label=${title}>
      <div class="gh"><h3>${title}</h3><span class="notes">${downNotes(list)}</span></div>
      <div class="my-rows">${rows}</div>${more}</section>` : nothing);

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

  // Nothing of mine: say what is waiting with nobody on it, and where to take it from (pass 1, #2).
  const unassigned = live.filter((t) => !t.assignee && t.status !== 'done');
  const emptyMine = html`<p class="empty" data-empty-mine>Nothing assigned to you right now.${unassigned.length ? html`
    ${unassigned.length === 1 ? '1 job is' : `${unassigned.length} jobs are`} waiting with nobody assigned.
    <button class="link-btn" data-see-unassigned @click=${() => { ui.teamView = 'board'; draw(); }}>See the whole board</button> and tap one to take it.` : nothing}</p>`;
  const myTasks = html`<h2 class="sr-only">My tasks${me_ ? html`<span class="my-name" data-my-name> — ${me_.label}</span>` : nothing}</h2>
    ${ownersStrip(state, me, now)}
    ${!me ? html`<p class="empty" data-need-name>Choose who you are to see your tasks.</p>` : mine.length ? nothing : emptyMine}
    ${bySec.now.map((x) => nowCard(x, 'open', 'now'))}
    ${group('attention', 'Needs attention', bySec.attention, bySec.attention.map((x) => row(x, 'open', 'attention')))}
    ${group('next', `Up next · ${bySec.next.length}`, bySec.next, nextShown.map((x) => row(x, 'open', 'next')),
      nextShown.length < bySec.next.length || showAll && bySec.next.length > NEXT_SHOWN + 1
        ? html`<button class="trow show-all" data-next-all aria-expanded=${showAll ? 'true' : 'false'} @click=${() => { ui.nextAll = !showAll; draw(); }}>${showAll ? 'Show fewer' : `Show all ${bySec.next.length}`} ${ico('chev', 16)}</button>` : nothing)}
    ${me && mine.length && !groups.open.length ? html`<p class="empty" data-all-done>Nothing left to do right now.</p>` : nothing}
    ${groups.done.length ? html`<section class="group done-group"><div class="gh"><h3 class="done-head" data-done-head>Done today (${groups.done.length})</h3></div>
      <div class="my-rows" data-done-group>${groups.done.map((x) => row(x, 'done', 'done'))}</div></section>` : nothing}
    ${me ? html`<button class="tb fin-open" data-open-finished-list @click=${() => { ui.finMine = newFinishedFilter(); draw(); window.scrollTo(0, 0); }}>${ico('check', 16)} Finished Task List items</button>` : nothing}`;
  // My finished items, searched and filtered (1.13.0); back to My tasks with the button on top.
  const finMine = () => {
    const rows = finishedItems(state, ui.finMine, { only: me });
    return html`<section class="tl-page" data-my-finished><div class="screen-head"><div><h2>Finished items</h2><p class="screen-sub" data-finished-sub>${rows.length} finished · ${periodLabel(ui.finMine)}</p></div>
        <button class="tb" data-close-finished @click=${() => { ui.finMine = null; draw(); }}>Back to my tasks</button>
        <div class="filter-bar" role="group" aria-label="Filter finished items">${finishedFilters(ctx, ui.finMine, { only: me })}</div></div>
      ${finishedTable(ctx, rows, { only: me })}</section>`;
  };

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

  return html`<div class="page team-page">${connectionBanner(state, ui)}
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
          <button data-team-view="mine" aria-pressed=${view === 'mine' ? 'true' : 'false'} @click=${() => { ui.teamView = 'mine'; ui.finMine = null; draw(); }}>My tasks${me ? ` · ${nOpen}` : ''}</button>
          <button data-team-view="board" aria-pressed=${view === 'board' ? 'true' : 'false'} @click=${() => { ui.teamView = 'board'; draw(); }}>Whole board</button></div>
        ${!preview && me ? html`<span class="team-adds">
          <button class="tb" data-add-own @click=${() => { ui.addItem = openItemForm(ui, state, me); draw(); }}>${ico('plus', 18)} Add to my list</button>
          <button class="btn primary" data-add @click=${() => { ui.add = openAddForm(ui, state); draw(); }}>${ico('plus', 18)} Add task</button></span>` : nothing}</div>
      ${view === 'board' ? wholeBoard : html`${me && !preview ? tagPhotosBar(ctx) : nothing}<div class="mine" data-my-tasks>${ui.finMine && me ? finMine() : myTasks}</div>`}
    </div>`}
    ${ui.addItem ? addItemDialog(ctx) : nothing}
    ${ui.add && !preview ? addTaskDialog(ctx) : nothing}
    ${preview ? nothing : addedNote(ctx)}
    ${ui.card ? cardDetail(ctx) : nothing}
    ${ui.histCard && !preview ? historyDetail(ctx) : nothing}
    ${ui.mrTags && me && !preview ? mrTagsDialog(ctx) : nothing}
    ${ui.tagPhotos && me && !preview ? tagPhotosDialog(ctx) : nothing}
  </div>`;
}
