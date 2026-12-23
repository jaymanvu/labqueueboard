// One person's own space (1.14.0): My tasks for a technician, My list for the lead. The main bucket holds every task of
// theirs; their own buckets, grouping, sorting, My day and row choices come from layouts/{person} (core/layout.js). A
// preview of someone else's page always shows the standard layout.
import { html, nothing } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { MACHINES, TASK_LIST, UNASSIGNED } from '../core/constants.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { orderQueue, isDone } from '../core/tasks.js';
import { dueState, dueFirst, splitDone } from '../core/cards.js';
import { estimateFn } from '../app/app.js';
import { timeLeft } from '../core/estimate.js';
import { isOther } from '../core/other.js';
import { titleView, mrChip, leftText, leftWords, pausedText, reasonText, cardTitle, dateLabel, statusLabel, ordinal, riskChip, progressControls, progressBar, leftTitle, clipCount, bigOver, BIG_OVER, saveErrorWords, liveTasks, todayIso, forecastFor, nameOf } from './shared.js';
import { ico } from './icons.js';
import { menuTrigger, menuList, isOpen } from './menu.js';
import { ownersStrip } from './owners.js';
import { repeatLabel } from '../core/repeat.js';
import { newFinishedFilter, finishedItems, finishedFilters, finishedTable, periodLabel } from './finished.js';
import { jobsOf, refLink } from './itemLinks.js';
import { downAhead, downText, plannedText } from '../core/downtime.js';
import { STANDARD, GROUPS, SORTS, SHOWS, LAYOUT_COLORS, NAME_MAX, isStandard, sortTasks, groupTasks, moveBucket, stepBucket, handOrder } from '../core/layout.js';

/** Where a card of mine stands: running, paused, its place in the machine's line, or a Task List item's due date. */
function whereLabel(t, m, done, pos, showDue) {
  if (done.done) return `${m} · finished`;
  if (t.status === 'in_progress') return `${m} · running now`;
  if (t.status === 'paused') return `${m} · paused`;
  if (m === UNASSIGNED) return 'Unassigned · no machine yet';
  if (m === TASK_LIST) return t.dueDate && showDue ? `${m} · due ${dateLabel(t.dueDate)}` : pos === 0 ? `${m} · next up` : m;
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
export function watchSeen(app) {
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

/** @returns {{nOpen: number, view}} the page's own part, and how many tasks are open. */
export function mySpace(ctx, { me, preview = false, finishedButton = true } = {}) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const layout = preview || !me || me !== state.me.userId ? STANDARD : app.myLayout();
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
      mine.push({ t, done, where: whereLabel(t, m, done, pos, layout.show.due) });
    }
  }
  // Overdue and due-today first; otherwise the queue order above. Finished cards go after the open ones
  // ("Done today"), except a card tapped since this person was picked, which keeps its place (splitDone).
  mine = dueFirst(mine, today, (x) => x.t);
  const placed = preview ? {} : (ui.placed || {});
  const groups = splitDone(mine, { isDone: (x) => x.done.done, idOf: (x) => x.t.id, placed });
  // A card tapped since the name was picked stays in the part of the list it was tapped in.
  groups.open = sortTasks(groups.open, layout, (x) => x.t);
  const secOf = (x) => (placed[x.t.id] && ui.placedSec && ui.placedSec[x.t.id]) || sectionOf(x.t, today, risks);
  const place = (id, group, sec) => { ui.placed = { ...(ui.placed || {}), [id]: group }; ui.placedSec = { ...(ui.placedSec || {}), [id]: sec }; };
  const open = (t) => { ui.card = { id: t.id }; draw(); };
  const me_ = state.people.find((p) => p.id === me);

  // ---- this person's buckets ----
  const buckets = ui.bucketDrag && ui.bucketDrag.order ? ui.bucketDrag.order.map((id) => layout.buckets.find((b) => b.id === id)).filter(Boolean) : layout.buckets;
  const bucketOf = (t) => buckets.find((b) => b.id === layout.tasks[t.id]) || null;
  const inDay = (t) => layout.myDay && layout.day[t.id] === today;
  const byHand = layout.sort === 'hand';
  const personal = buckets.length > 0 || layout.myDay || byHand;
  const canDrag = (done) => personal && !done.done;
  const dropKeys = [...buckets.map((b) => `b:${b.id}`), ...(layout.myDay ? ['main:day'] : [])].join('|');
  const bucketChip = (t) => { const b = bucketOf(t); return b ? html`<span class="bchip" data-in-bucket=${b.id}><i style="background:${b.color}"></i><span>${b.name}</span></span>` : nothing; };
  const shown = groups.open.map((x) => x.t.id);
  ui.myShown = shown;
  const step = (t, dir) => {
    // Among the rows of the same part of the page, as drawn.
    const el = [...document.querySelectorAll('[data-my-tasks] .my-rows [data-my]')].find((e) => e.dataset.my === t.id);
    const ids = el ? [...el.parentElement.querySelectorAll('[data-my]')].map((e) => e.dataset.my).filter((id) => shown.includes(id)) : shown;
    const to = ids.indexOf(t.id) + dir;
    if (to < 0 || to >= ids.length) return;
    run(app.setHandOrder(dir < 0 ? handOrder(shown, t.id, ids[to]) : handOrder(shown, t.id, null, ids[to])));
  };
  /** The ⋯ menu of a task: only what is personal about it (its details have the rest). None on the standard page. */
  const taskMenu = (t, id) => {
    if (!personal) return nothing;
    const name = cardTitle(state, t);
    const b = bucketOf(t);
    return html`<span class="menu-host">${menuTrigger(ctx, id, { cls: 'go', attr: 'data-my-menu', value: t.id, label: `${name}: where I keep it`, content: ico('kebab', 18) })}${isOpen(ui, id) ? menuList(ctx, id, [
      ...(layout.myDay && t.status === 'waiting' ? [{ label: inDay(t) ? 'Take out of My day' : 'Add to My day', icon: ico('sun'), attr: 'data-my-day', onSelect: () => run(app.setMyDay(t.id, !inDay(t))) }, 'sep'] : []),
      ...(byHand && (t.status === 'waiting') ? [
        { label: 'Move up', icon: ico('arrow'), attr: 'data-hand-up', keepOpen: true, onSelect: () => step(t, -1) },
        { label: 'Move down', icon: ico('down'), attr: 'data-hand-down', keepOpen: true, onSelect: () => step(t, 1) }, 'sep'] : []),
      { heading: 'My buckets' },
      ...buckets.map((x) => ({ label: x.name, attr: 'data-put-bucket', value: x.id, checked: Boolean(b && b.id === x.id), icon: html`<i class="bdot" style="background:${x.color}"></i>`, onSelect: () => run(app.putInBucket(t.id, x.id)) })),
      ...(buckets.length ? [{ label: 'Only in the main bucket', attr: 'data-put-bucket', value: '', checked: !b, icon: html`<i class="bdot none"></i>`, onSelect: () => run(app.putInBucket(t.id, null)) }] : []),
      { label: 'New bucket…', icon: ico('plus'), attr: 'data-menu-new-bucket', onSelect: () => { openBucket(ui, null, [t.id]); draw(); } },
    ], { cls: 'card-menu', label: `${name}: where I keep it` }) : nothing}</span>`;
  };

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
    const subParts = [isOther(t) ? 'Other' : `${t.parts} parts`, layout.show.reason && !isOther(t) ? reasonText(t) : null, t.neededBy && layout.show.due ? `needed by ${dateLabel(t.neededBy)}` : null].filter(Boolean).join(' · ');
    const big = !done.done && bigOver(left, est(t));
    // The quiet over note: whenever the board shows this job as over (amber), My tasks says so too (C2B2).
    const note = big ? `More than ${BIG_OVER}× its ${fmtMinutes(est(t))} estimate` : '';
    return html`<article class="tcard ${done.done ? 'finished' : running ? (stopped ? 'stopped' : 'run') : 'paused'} ${isOpen(ui, `my:${t.id}`) ? 'menu-open' : ''}" data-my=${t.id} data-flip=${'my-' + t.id} aria-label=${`${name}, ${where}`}>
      <div class="tc-where"><span class="dot ${done.done ? 'done' : stopped ? 'late' : running ? 'run' : 'hollow'}" aria-hidden="true"></span><span class="status-note"><strong class=${stopped ? 't-late' : ''} data-my-head>${head}</strong></span>
        <span class="chip sr-only">${done.done ? 'Done' : statusLabel(t)}</span>${done.done ? nothing : riskChip(risks.get(t.id))}${newDot(!preview && app.isUnread(t.id) && !done.done, t)}${done.done ? nothing : html`${bucketChip(t)}<span class="tc-menu">${taskMenu(t, `my:${t.id}`)}</span>`}</div>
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
      ? [layout.show.reason ? reasonText(t) : null, t.repeat ? `repeats ${repeatLabel(t.repeat)}` : null].filter(Boolean)
      : [isOther(t) ? 'Other' : `${t.parts} parts`, layout.show.reason && !isOther(t) ? reasonText(t) : null, t.neededBy && layout.show.due ? `needed by ${dateLabel(t.neededBy)}` : null].filter(Boolean);
    if (layout.show.notes && t.description) extra.push(t.description.split('\n')[0]);
    // One tap completes Task List items (and anything not waiting in a machine's line); a waiting machine job is
    // completed from its panel, which asks first.
    const oneTap = item || t.status !== 'waiting';
    return html`<article class="trow ${done.done ? 'finished' : ''} ${isOpen(ui, `my:${t.id}`) ? 'menu-open' : ''} ${canDrag(done) ? 'draggable' : ''}" data-my=${t.id}
      data-drag=${canDrag(done) ? t.id : nothing} data-drag-kind=${canDrag(done) ? 'my' : nothing} data-status="waiting" data-urgent="false" data-drag-to=${canDrag(done) && sec !== 'day' ? dropKeys : nothing} data-flip=${'my-' + t.id} aria-label=${`${name}, ${where}`}>
      <div class="rmain"><div class="title"><button class="card-open" data-open-card @click=${() => open(t)}>${titleView(state, t)}</button>${newDot(!preview && app.isUnread(t.id) && !done.done, t)}${done.done ? nothing : bucketChip(t)}</div>
        <div class="where card-top"><span class="status-note">${where}</span>${extra.length ? html`<span class="where-more"> · ${extra.join(' · ')}</span>` : nothing}${item && layout.show.linked ? jobsOf(state, t).map((r) => html` ${refLink(ctx, r)}`) : nothing}${clipCount(t, ctx)} ${mrChip(state, t)}</div>
        <span class="chip sr-only">${done.done ? 'Done' : statusLabel(t)}</span></div>
      <div class="rside">${done.done ? nothing : myFlag(state, t, risk, today)}
        ${!item && !done.done ? html`<span class="muted">${fmtMinutes(est(t))}</span>` : nothing}
        ${done.done ? completed(t, done, sec, group)
          : preview || !oneTap ? nothing
            : html`<button class="tb complete-row" data-complete aria-label=${`Mark ${name} complete`} @click=${() => { ui.confirmComplete = null; place(t.id, group, sec); run(app.completeOwn(t.id)); }}>${ico('check', 18)}<span class="cr-words"> Mark complete</span></button>`}
        ${done.done ? nothing : taskMenu(t, `my:${t.id}`)}${details(t)}</div>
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
  const group = (key, title, list, rows, more = nothing, head = null) => (list.length ? html`<section class="group" data-my-section=${key} aria-label=${title}>
      <div class="gh"><h3>${head || title}</h3><span class="notes">${downNotes(list)}</span></div>
      <div class="my-rows" data-drop=${`main:${key}`} data-drop-kind="my">${rows}</div>${more}</section>` : nothing);


  // ---- my own buckets ----
  const bucketRow = (x) => {
    const { t, where } = x;
    const name = cardTitle(state, t);
    const oneTap = t.machine === TASK_LIST || t.status !== 'waiting';
    const id = `bk:${t.id}`;
    const more = [layout.show.reason ? reasonText(t) : null, layout.show.notes && t.description ? t.description.split('\n')[0] : null].filter(Boolean).join(' · ');
    return html`<article class="brow draggable ${isOpen(ui, id) ? 'menu-open' : ''}" data-bucket-task=${t.id} data-drag=${t.id} data-drag-kind="my" data-status="waiting" data-urgent="false" data-flip=${`bk-${t.id}`} aria-label=${`${name}, ${where}`}>
      ${oneTap ? html`<button class="tick" data-bucket-complete aria-label=${`Mark ${name} complete`} title="Mark complete" @click=${() => { ui.confirmComplete = null; place(t.id, 'open', secOf(x)); run(app.completeOwn(t.id)); }}>${ico('check', 14)}</button>` : html`<span class="tick-gap" aria-hidden="true"><span class="dot hollow"></span></span>`}
      <div class="rmain"><div class="title"><button class="card-open" data-open-card @click=${() => open(t)}>${titleView(state, t)}</button></div>
        <div class="where"><span class="status-note">${where}</span>${more ? html`<span class="where-more"> · ${more}</span>` : nothing}</div></div>
      <div class="rside">${myFlag(state, t, risks.get(t.id), today)}${taskMenu(t, id)}</div></article>`;
  };
  const bucketMenu = (b) => {
    const id = `bucket:${b.id}`;
    const n = groups.open.filter((x) => layout.tasks[x.t.id] === b.id).length;
    const up = stepBucket(layout.buckets, b.id, -1); const down = stepBucket(layout.buckets, b.id, 1);
    const asking = ui.bucketGone === b.id;
    const extra = asking ? html`<div class="menu-confirm confirm" role="alertdialog" aria-label=${`Remove ${b.name}?`} data-confirm-id=${`bucket-${b.id}`}><span>Remove this bucket?${n ? ` Its ${n === 1 ? 'task stays' : `${n} tasks stay`} in your main bucket.` : ''}</span>
      <span class="menu-confirm-btns"><button class="btn small" data-confirm-bucket-gone @click=${(e) => { e.stopPropagation(); ui.bucketGone = null; ui.menu = null; run(app.removeBucket(b.id)); }}>Remove bucket</button>
      <button class="btn small" @click=${(e) => { e.stopPropagation(); ui.bucketGone = null; draw(); }}>Cancel</button></span></div>` : nothing;
    return html`<span class="menu-host">${menuTrigger(ctx, id, { cls: 'go', attr: 'data-bucket-menu', value: b.id, label: `${b.name}: bucket actions`, content: ico('kebab', 18) })}${isOpen(ui, id) ? menuList(ctx, id, [
      { label: 'Rename, color…', icon: ico('edit'), attr: 'data-bucket-edit', onSelect: () => { openBucket(ui, b); draw(); } },
      { label: b.pin ? 'Unpin, so it can move' : 'Pin its place', icon: ico('pin'), attr: 'data-bucket-pin', onSelect: () => run(app.pinBucket(b.id, !b.pin)) },
      { label: 'Move up', icon: ico('arrow'), attr: 'data-bucket-up', keepOpen: true, disabled: up === null, sub: b.pin ? 'Pinned' : '', onSelect: () => run(app.placeBucket(b.id, up)) },
      { label: 'Move down', icon: ico('down'), attr: 'data-bucket-down', keepOpen: true, disabled: down === null, onSelect: () => run(app.placeBucket(b.id, down)) },
      'sep',
      { label: 'Remove bucket…', icon: ico('x'), attr: 'data-bucket-remove', keepOpen: true, onSelect: () => { ui.bucketGone = b.id; draw(); } },
    ], { cls: 'card-menu', label: `${b.name}: bucket actions`, extra }) : nothing}</span>`;
  };
  const bucketsView = () => html`${repeat(buckets, (b) => b.id, (b) => {
    const list = groups.open.filter((x) => layout.tasks[x.t.id] === b.id);
    return html`<section class="bucket ${ui.bucketDrag && ui.bucketDrag.id === b.id && ui.bucketDrag.order ? 'held' : ''}" data-bucket=${b.id} data-pinned=${b.pin ? 'true' : 'false'} data-flip=${`bucket-${b.id}`} data-drop=${`b:${b.id}`} data-drop-kind="my" aria-label=${`${b.name}, my bucket`}>
      <div class="bucket-h"><i class="bdot" style="background:${b.color}"></i><h4>${b.name}</h4><span class="count">${list.length}</span>
        <span class="bucket-acts"><button class="go pin ${b.pin ? 'on' : ''}" data-pin aria-pressed=${b.pin ? 'true' : 'false'} aria-label=${b.pin ? `Unpin ${b.name}` : `Pin ${b.name} here`} title=${b.pin ? 'Pinned: click to unpin' : 'Pin it here'} @click=${() => run(app.pinBucket(b.id, !b.pin))}>${ico('pin', 18)}</button>
        ${b.pin ? nothing : html`<span class="go bgrip" data-bucket-grip title="Drag to move this bucket" aria-hidden="true" @pointerdown=${(e) => dragBucket(ctx, e, layout.buckets, b.id)}>${ico('grip', 18)}</span>`}
        ${bucketMenu(b)}</span></div>
      ${repeat(list, (x) => x.t.id, bucketRow)}
      ${list.length ? nothing : html`<p class="bucket-empty">Drag tasks here, or use a task’s ⋯ menu.</p>`}</section>`;
  })}<button class="new-bucket wide" data-new-bucket @click=${() => { openBucket(ui); draw(); }}>${ico('plus', 16)} New bucket</button>`;

  // Nothing of mine: say what is waiting with nobody on it, and where to take it from (pass 1, #2).
  const unassigned = live.filter((t) => !t.assignee && t.status !== 'done');
  const emptyMine = html`<p class="empty" data-empty-mine>Nothing assigned to you right now.${unassigned.length ? html`
    ${unassigned.length === 1 ? '1 job is' : `${unassigned.length} jobs are`} waiting with nobody assigned.
    <button class="link-btn" data-see-unassigned @click=${() => { ui.teamView = 'board'; draw(); }}>See the whole board</button> and tap one to take it.` : nothing}</p>`;
  // ---- the main bucket: every task of mine, in the standard sections or grouped as this person chose ----
  const dayRows = layout.myDay ? groups.open.filter((x) => inDay(x.t) && secOf(x) !== 'now') : [];
  const daySection = layout.myDay && me ? html`<section class="group my-day" data-my-section="day" aria-label="My day">
      <div class="gh"><h3>My day</h3><span class="notes status-note">for today only, empty again tomorrow</span></div>
      <div class="my-rows" data-drop="main:day" data-drop-kind="my">${dayRows.length ? dayRows.map((x) => row(x, 'open', 'day')) : html`<p class="empty day-empty">Pick today’s tasks: a task’s ⋯ menu → Add to My day.</p>`}</div></section>` : nothing;
  const grouped = () => groupTasks(groups.open.filter((x) => secOf(x) !== 'now' && !inDay(x.t)), layout, today, { taskOf: (x) => x.t, reasonOf: reasonText })
    .map((g) => group(g.key, g.kind === 'job' ? (g.value ? cardTitle(state, { jobNumber: g.value, machine: MACHINES[0] }) : 'No job number') : g.value, g.list, g.list.map((x) => row(x, 'open', secOf(x))), nothing,
      g.kind === 'job' && g.value ? html`<span class="job-head">${titleView(state, { jobNumber: g.value, machine: MACHINES[0] })}</span>` : null));
  const standard = () => html`${group('attention', 'Needs attention', bySec.attention, bySec.attention.map((x) => row(x, 'open', 'attention')))}
    ${group('next', `Up next · ${bySec.next.length}`, bySec.next, nextShown.map((x) => row(x, 'open', 'next')),
      nextShown.length < bySec.next.length || showAll && bySec.next.length > NEXT_SHOWN + 1
        ? html`<button class="trow show-all" data-next-all aria-expanded=${showAll ? 'true' : 'false'} @click=${() => { ui.nextAll = !showAll; draw(); }}>${showAll ? 'Show fewer' : `Show all ${bySec.next.length}`} ${ico('chev', 16)}</button>` : nothing)}`;
  const mainBucket = html`${bySec.now.map((x) => nowCard(x, 'open', 'now'))}
    ${daySection}
    ${layout.group === 'std' ? standard() : grouped()}
    ${me && mine.length && !groups.open.length ? html`<p class="empty" data-all-done>Nothing left to do right now.</p>` : nothing}
    ${groups.done.length ? html`<section class="group done-group"><div class="gh"><h3 class="done-head" data-done-head>Done today (${groups.done.length})</h3></div>
      <div class="my-rows" data-done-group>${groups.done.map((x) => row(x, 'done', 'done'))}</div></section>` : nothing}`;
  const foot = me && !preview ? html`<div class="space-foot">${finishedButton ? html`<button class="tb fin-open" data-open-finished-list @click=${() => { ui.finMine = newFinishedFilter(); draw(); window.scrollTo(0, 0); }}>${ico('check', 16)} Finished Task List items</button>` : nothing}
      ${buckets.length ? nothing : html`<button class="tb new-bucket" data-new-bucket @click=${() => { openBucket(ui); draw(); }}>${ico('plus', 16)} New bucket</button>`}</div>` : nothing;
  const myTasks = html`<h2 class="sr-only">My tasks${me_ ? html`<span class="my-name" data-my-name> — ${me_.label}</span>` : nothing}</h2>
    ${ownersStrip(state, me, now)}
    ${!me ? html`<p class="empty" data-need-name>Choose who you are to see your tasks.</p>` : mine.length ? nothing : emptyMine}
    ${buckets.length ? html`<div class="my-split"><div class="my-main"><h3 class="space-h">Main bucket <span>every task of yours</span></h3>${mainBucket}${foot}</div>
      <div class="my-buckets"><h3 class="space-h">My buckets <span>only you see these</span></h3>${bucketsView()}</div></div>` : html`${mainBucket}${foot}`}`;
  // My finished items, searched and filtered (1.13.0); back to My tasks with the button on top.
  const finMine = () => {
    const rows = finishedItems(state, ui.finMine, { only: me });
    return html`<section class="tl-page" data-my-finished><div class="screen-head"><div><h2>Finished items</h2><p class="screen-sub" data-finished-sub>${rows.length} finished · ${periodLabel(ui.finMine)}</p></div>
        <button class="tb" data-close-finished @click=${() => { ui.finMine = null; draw(); }}>Back to my tasks</button>
        <div class="filter-bar" role="group" aria-label="Filter finished items">${finishedFilters(ctx, ui.finMine, { only: me })}</div></div>
      ${finishedTable(ctx, rows, { only: me })}</section>`;
  };

  const view = html`<div class="mine ${layout.compact ? 'compact-rows' : ''} ${layout.color ? 'tinted' : ''}" data-my-tasks style=${layout.color ? `--mine:${layout.color}` : ''}>${finishedButton && ui.finMine && me ? finMine() : myTasks}</div>`;
  return { nOpen: mine.filter((x) => !x.done.done).length, view };
}

/** Drag a bucket by its grip; pinned ones keep their place. Esc puts it back. */
function dragBucket(ctx, e, buckets, id) {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault(); e.stopPropagation();
  const { app, ui, run, draw } = ctx;
  const x0 = e.clientX; const y0 = e.clientY;
  let order = null;
  const move = (ev) => {
    if (!order && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
    order ||= buckets.map((b) => b.id);
    ev.preventDefault();
    const over = [...document.querySelectorAll('[data-bucket]')].find((el) => { const r = el.getBoundingClientRect(); return ev.clientY >= r.top && ev.clientY <= r.bottom; });
    const to = over && over.dataset.bucket;
    if (to && to !== id) {
      const r = over.getBoundingClientRect(); const i = order.indexOf(to); const later = order.indexOf(id) < i;
      // Past the middle of the one it goes over, so buckets of different heights don't flicker back and forth.
      if (later ? ev.clientY > r.top + r.height / 2 : ev.clientY < r.top + r.height / 2) order = moveBucket(order.map((x) => buckets.find((b) => b.id === x)), id, i);
    }
    ui.bucketDrag = { id, order }; draw();
  };
  const end = (keep) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true);
    const moved = keep && order && order.join() !== buckets.map((b) => b.id).join();
    const done = () => { ui.bucketDrag = null; draw(); };
    if (moved) run(app.placeBucket(id, order.indexOf(id)).finally(done)); else done();
  };
  const up = () => end(true); const cancel = () => end(false);
  const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); end(false); } };
  window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true);
}

/** A task dropped in my space (views/dnd.js, kind 'my'): into a bucket, back to the main one, in or out of My day, or in my own order. */
export function dropMine({ app, ui }, { id, from, to, beforeId }) {
  const jobs = [];
  const same = from === to;
  if (to.startsWith('b:') && !same) jobs.push(() => app.putInBucket(id, to.slice(2)));
  if (to.startsWith('main:') && from.startsWith('b:')) jobs.push(() => app.putInBucket(id, null));
  if (to === 'main:day' && !same) jobs.push(() => app.setMyDay(id, true));
  if (from === 'main:day' && to.startsWith('main:') && !same) jobs.push(() => app.setMyDay(id, false));
  if (app.myLayout().sort === 'hand' && (same || beforeId)) {
    const zone = document.querySelector(`[data-drop="${CSS.escape(to)}"]`);
    const ids = zone ? [...zone.querySelectorAll('[data-drag]')].map((e) => e.getAttribute('data-drag')).filter((x) => x !== id) : [];
    jobs.push(() => app.setHandOrder(handOrder(ui.myShown || [], id, beforeId, ids[ids.length - 1] || null)));
  }
  return jobs.reduce((p, f) => p.then(f), Promise.resolve());
}

/** Open the bucket window: a new one (with these tasks ticked), or one to rename. */
export function openBucket(ui, b = null, tasks = []) {
  ui.menu = null;
  ui.bucketForm = b ? { id: b.id, name: b.name, color: b.color, tasks: new Set() } : { id: null, name: '', color: null, pin: false, tasks: new Set(tasks) };
  setTimeout(() => { const el = document.querySelector('input[name="bucketName"]'); if (el) el.focus(); }, 0);
}

export const customizeButton = (ctx) => (ctx.app.state.me.userId ? html`<button class="tb" data-customize aria-label="Customize my tasks" @click=${() => { ctx.ui.customize = true; ctx.draw(); }}>${ico('sliders', 18)} Customize</button>` : nothing);

const colorRow = (value, onPick, { none = false } = {}) => html`<span class="lay-colors" role="group" aria-label="Color">${none ? html`<button type="button" class="swatch none" data-lay-color="" aria-label="No color" aria-pressed=${value ? 'false' : 'true'} @click=${() => onPick(null)}></button>` : nothing}
  ${LAYOUT_COLORS.map((c, i) => html`<button type="button" class="swatch" data-lay-color=${c} aria-label=${['Blue', 'Green', 'Orange', 'Purple', 'Pink', 'Grey'][i]} aria-pressed=${value === c ? 'true' : 'false'} style="background:${c}" @click=${() => onPick(c)}></button>`)}</span>`;

/** The bucket window and the Customize window. */
export function spaceDialogs(ctx) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  if (!state.me.userId) return nothing;
  const l = app.myLayout();
  if (ui.bucketForm) {
    const f = ui.bucketForm;
    const close = () => { ui.bucketForm = null; draw(); };
    const color = f.color || LAYOUT_COLORS.find((c) => !l.buckets.some((b) => b.color === c)) || LAYOUT_COLORS[0];
    const mine = state.tasks.filter((t) => t.assignee === state.me.userId && !isDone(t, state.completions).done);
    const save = async (e) => {
      e.preventDefault();
      if (f.saving) return;
      f.saving = true; f.error = null;
      try { await app.saveBucket({ id: f.id, name: f.name, color, ...(f.id ? {} : { pin: f.pin, taskIds: [...f.tasks].filter((id) => mine.some((t) => t.id === id)) }) }); ui.bucketForm = null; } catch (x) {
        f.error = { 'bad-bucket': 'Give the bucket a name.', 'bucket-exists': 'You already have a bucket with that name.', 'too-many-buckets': 'That is the most buckets one person can have.', 'bucket-missing': 'This bucket was removed on another PC.' }[x.code] || saveErrorWords(x);
      }
      f.saving = false; draw();
    };
    return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget && !f.name && !f.tasks.size) close(); }}><form class="dialog lay-dialog" role="dialog" aria-modal="true" aria-labelledby="bucket-title" data-dialog="bucket" @submit=${save}>
      <div class="top"><h2 id="bucket-title">${f.id ? 'Change bucket' : 'New bucket'}</h2><button type="button" class="icon-btn" data-close-bucket aria-label="Close" @click=${close}>×</button></div>
      <label class="field">Name<input name="bucketName" autocomplete="off" maxlength=${NAME_MAX} placeholder="For example: PPAP week" .value=${f.name} @input=${(e) => { f.name = e.target.value; }}></label>
      <div class="field"><span>Color</span>${colorRow(color, (c) => { f.color = c; draw(); })}</div>
      ${f.id ? nothing : html`${mine.length ? html`<fieldset class="field pick-tasks"><legend>Put in it (optional)</legend>${mine.map((t) => html`<label class="check"><input type="checkbox" name="bucketTask" value=${t.id} .checked=${f.tasks.has(t.id)} @change=${(e) => { if (e.target.checked) f.tasks.add(t.id); else f.tasks.delete(t.id); }}> <span>${titleView(state, t)}</span></label>`)}</fieldset>` : nothing}
        <label class="check"><input type="checkbox" name="bucketPin" .checked=${f.pin} @change=${(e) => { f.pin = e.target.checked; }}> Pin its place</label>`}
      ${f.error ? html`<p class="form-error" role="alert" data-form-error>${f.error}</p>` : nothing}
      <div class="actions"><button type="button" class="btn" @click=${close}>Cancel</button><button class="btn primary" data-save-bucket>${f.id ? 'Save' : 'Create bucket'}</button></div></form></div>`;
  }
  if (!ui.customize) return nothing;
  const close = () => { ui.customize = false; draw(); };
  const set = (patch) => run(app.setLayout(patch));
  const seg = (key, list, label) => html`<div class="seg two lay-seg" role="group" aria-label=${label}>${list.map(([k, text]) => html`<button type="button" data-lay=${`${key}:${k}`} aria-pressed=${l[key] === k ? 'true' : 'false'} @click=${() => set({ [key]: k })}>${text}</button>`)}</div>`;
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}><div class="dialog lay-dialog" role="dialog" aria-modal="true" aria-labelledby="lay-title" data-dialog="customize">
    <div class="top"><h2 id="lay-title">Customize my tasks</h2><button type="button" class="icon-btn" data-close-customize aria-label="Close" @click=${close}>×</button></div>
    <p class="status-note">Only for ${nameOf(state, state.me.userId)}, on every PC. Other people’s screens and the machines’ order stay the same.</p>
    <div class="lay-grid"><span>Group by</span>${seg('group', GROUPS, 'Group by')}
      <span>Sort by</span>${seg('sort', SORTS, 'Sort by')}
      <span>Each row shows</span><div class="lay-checks">${SHOWS.map(([k, text]) => html`<label class="check"><input type="checkbox" data-lay-show=${k} .checked=${l.show[k]} @change=${(e) => set({ show: { [k]: e.target.checked } })}> ${text}</label>`)}</div>
      <span>Row size</span><div class="seg two lay-seg" role="group" aria-label="Row size">${[[false, 'Roomy'], [true, 'Compact']].map(([v, text]) => html`<button type="button" data-lay=${`compact:${v}`} aria-pressed=${l.compact === v ? 'true' : 'false'} @click=${() => set({ compact: v })}>${text}</button>`)}</div>
      <span>My day</span><label class="check"><input type="checkbox" data-lay-day .checked=${l.myDay} @change=${(e) => set({ myDay: e.target.checked })}> Show “My day” at the top</label>
      <span>My color</span>${colorRow(l.color, (c) => set({ color: c }), { none: true })}</div>
    ${l.sort === 'hand' ? html`<p class="status-note" data-hand-note>Drag your tasks into the order you want, or use a task’s ⋯ menu.</p>` : nothing}
    <div class="actions"><button type="button" class="btn" data-lay-reset ?disabled=${isStandard(l)} @click=${() => run(app.resetLayout())}>Back to standard</button><button type="button" class="btn primary" data-lay-done @click=${close}>Done</button></div></div></div>`;
}
