import { mondayOf, ownersIn, linePlace } from '../core/week.js';
import { lineWords } from './todayLine.js';
import { html, nothing } from 'lit-html';
import { MACHINES, STATUS_LABEL, TASK_LIST } from '../core/constants.js';
import { fmtClock, fmtMinutes, fmtDay, fmtIsoDate } from '../core/format.js';
import { orderQueue } from '../core/tasks.js';
import { estimateFn } from '../app/app.js';
import { timeLeft, queueMinutes } from '../core/estimate.js';
import { untilText } from '../core/calendar.js';
import { connectionBanner, notUpdatingSince } from './banner.js';
import { titleView, liveTasks, nameOf, hours, hoursLeft, leftText, pausedText, titleOf, workWords, since, todayIso, queueCounts, plural, ordinal, forecastFor, riskChip, downLine, bigOver, overNote, leftTitle, STOPPED_WORDS } from './shared.js';
import { progressOf } from '../core/estimate.js';
import { isOther } from '../core/other.js';
import { downSoon, plannedText } from '../core/downtime.js';
import { dueState } from '../core/cards.js';


// The TV is laid out for 1920 x 1080 and scaled as a whole to the screen (fitTv), so a 1366 x 768 TV
// shows the same rows as a 1080p one and a 4K TV shows everything twice as large.
export const TV_WIDTH = 1920;
export const TV_HEIGHT = 1080;

/** The same red Overdue / amber Due today chip the other screens show (null when neither). */
function dueChip(state, t, today) {
  const ds = dueState(t, today, state.completions);
  if (ds === 'overdue') return html`<span class="chip overdue" data-due-tag="overdue">Overdue</span>`;
  if (ds === 'today') return html`<span class="chip duetoday" data-due-tag="today">Due today</span>`;
  return nothing;
}

/** "9:15 am" today; "Mon 7 Dec, 9:15 am" when the job was paused on an earlier day. */
export function pausedSince(at, now) {
  return fmtIsoDate(at) === fmtIsoDate(now) ? fmtClock(at) : `${fmtDay(at, { weekday: true })}, ${fmtClock(at)}`;
}

/** At most one flag, as on the board: Late, then At risk, then Urgent, then Overdue / Due today (a big overrun is the amber time, C2A1). */
function tvFlag(state, t, today, risk) {
  if (risk) return riskChip(risk);
  if (t.urgent) return html`<span class="chip urgent">Urgent</span>`;
  return dueChip(state, t, today);
}

/** TV figures start with a capital: "Over by 1 h 48 min", "~6 h 36 min left" (C2B8). */
const cap = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w);



/** A paused job: one line, so it never pushes Up next off the column: "1513 · Lever  Paused · 24 min left  Jordan". */
function pausedCard(state, t, est, now) {
  const left = timeLeft(t, est(t), now, state.downtime, state.hours);
  const words = pausedText(left);
  const at = since(t);
  return html`<div class="tv-card paused compact" data-card=${t.id} title=${at ? `Paused since ${pausedSince(new Date(at), now)}` : 'Paused'}>
    <span class="tv-title" data-tv-title>${titleView(state, t)}</span>
    <span class="tv-paused-words">Paused${words !== 'Paused' ? html` · <span data-left>${words.replace(/^Paused · /, '')}</span>` : nothing}</span>
    <span class="tv-who">${nameOf(state, t.assignee)}</span>
  </div>`;
}

function card(state, t, est, today, now, risk) {
  if (t.status === 'paused') return pausedCard(state, t, est, now);
  // A running job shows what is left of it (or that it is over its estimate), not its whole estimate.
  const left = timeLeft(t, est(t), now, state.downtime, state.hours);
  const words = leftText(left);
  const stopped = Boolean(left.stopped);
  const over = bigOver(left, est(t));
  // While the machine is down the job is Stopped: a grey chip and edge, the time in plain text (the red is kept for the
  // Down box and Finish unknown).
  // The same words as the board and My tasks ("~" only on a figure from the rate per part), with a capital (C2B2, C2B8).
  const shown = !words ? '' : cap(stopped ? words.replace(`${STOPPED_WORDS} · `, '').replace(STOPPED_WORDS, '') : words);
  const note = overNote(left, est(t));
  const time = words ? html`<div class="tv-left ${stopped ? 'stopped' : ''} ${over ? 'bigover' : ''}" ?data-stopped=${stopped} ?data-big-over=${over} data-left title=${leftTitle(est(t))}>${shown}${note ? html`<span class="tv-over-note" data-over-note> · ${note}</span>` : nothing}</div>` : nothing;
  return html`<div class="tv-card ${t.status} ${stopped ? 'stopped' : ''}" data-card=${t.id}>
    <div class="tv-card-top"><span class="tv-chips">${stopped ? html`<span class="chip stopped" data-stopped-chip>Stopped</span>` : html`<span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>`}${tvFlag(state, { ...t, urgent: false }, today, risk)}</span><span class="tv-who">${nameOf(state, t.assignee)}</span></div>
    <div class="tv-card-mid"><span class="tv-title" data-tv-title>${titleView(state, t)}</span>${words ? nothing : html`<span class="tv-est">${fmtMinutes(est(t))}</span>`}</div>
    ${time}
    <div class="tv-sub">${workWords(t)}${words ? ` · est. ${fmtMinutes(est(t))}` : ''}</div>
    ${tvProgress(t)}
  </div>`;
}

/** Parts done on the TV: a thick bar and a big "3/8", readable from across the lab. */
function tvProgress(t) {
  const p = progressOf(t);
  if (!p) return nothing;
  const pct = Math.round((p.done / p.of) * 100);
  return html`<div class="tv-progress" data-progress=${`${p.done}/${p.of}`} title=${`${p.done} of ${p.of} parts done`}>
    <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax=${p.of} aria-valuenow=${p.done} aria-label="Parts done"><span style="width:${pct}%"></span></div>
    <span class="tv-progress-num">${p.done}/${p.of}</span><span class="tv-progress-words">parts done</span></div>`;
}

function row(state, t, i, est, today, risk) {
  return html`<div class="tv-row" data-row=${t.id} data-min=${est(t) || 0} data-name=${isOther(t) ? titleOf(state, t) : `${t.jobNumber} ${(state.jobs.get(t.jobNumber) || {}).partName || ''}`.trim()}>
    <div class="tv-pos">${i + 1}</div>
    <div class="tv-row-main">
      <div class="tv-row-title"><span class="tv-row-name">${titleView(state, t)}</span>${tvFlag(state, t, today, risk)}</div>
      <div class="tv-sub">${workWords(t)}</div>
    </div>
    <div class="tv-row-side"><span class="tv-est">${fmtMinutes(est(t))}</span><span class="tv-sub ${t.assignee ? '' : 'tv-open'}">${nameOf(state, t.assignee)}</span></div>
  </div>`;
}

/**
 * A machine with nothing running or paused says so in the card's place: "Free", and what is next (or
 * that nothing is queued), so an idle machine doesn't look like a column with its top card missing.
 */
function freeCard(state, next) {
  return html`<div class="tv-free" data-free><div class="tv-free-word">Free</div>
    <div class="tv-sub" data-free-next>${next ? html`Next: ${titleView(state, next)}` : 'Nothing queued'}</div></div>`;
}

/** Where a late or overdue machine job is, for the TV header, short enough to read across the lab: "2894 Bracket — Atos Q, 6th". */
export function lateJobWhere(state, t, machine, waitingPos) {
  const job = state.jobs.get(t.jobNumber);
  const where = t.status === 'in_progress' ? 'running' : t.status === 'paused' ? 'paused' : ordinal(waitingPos + 1);
  return isOther(t) ? `${titleOf(state, t)} — ${machine}, ${where}` : `${t.jobNumber}${job ? ` ${job.partName}` : ''} — ${machine}, ${where}`;
}

/** The header's list of late jobs: the first two, then "+3 more". */
export function lateJobsText(list) {
  if (!list.length) return '';
  const shown = list.slice(0, 2).join(' · ');
  return list.length > 2 ? `${shown} · +${list.length - 2} more` : shown;
}

/** "Booked until Wed 2 Dec, 2:30 pm" with the time kept on one line, so "pm" is never left alone when it wraps. */
export function keepClock(text) {
  const m = /(\d{1,2}:\d\d [ap]m)$/.exec(text);
  return m ? html`${text.slice(0, m.index)}<span class="nowrap" data-clock>${m[1]}</span>` : text;
}

/** Read-only board for the lab TV. */
export function tvView(state, { now, timedOut }) {
  const est = estimateFn(state);
  const live = liveTasks(state);
  const today = todayIso();
  // The same forecast as the Calendar View: when each machine's queue should be done, in lab hours.
  const { f, risks } = forecastFor(state, now);
  const isOverdue = (t) => dueState(t, today, state.completions) === 'overdue';
  let count = 0;
  const late = []; // overdue machine jobs, named in the header: a column may hide them under "+N more"
  const lateNeeded = []; // jobs Late for their Needed by date, named the same way
  const week = mondayOf(now);
  const cols = MACHINES.map((m) => {
    const q = orderQueue(live, m);
    const mins = queueMinutes(q, est, now, state.downtime, state.hours);
    count += q.length;
    const active = q.filter((t) => t.status !== 'waiting');
    const waiting = q.filter((t) => t.status === 'waiting');
    for (const t of q) {
      if (isOverdue(t)) late.push(lateJobWhere(state, t, m, waiting.indexOf(t)));
      const r = risks.get(t.id);
      if (r && r.state === 'late') lateNeeded.push(lateJobWhere(state, t, m, waiting.indexOf(t)));
    }
    // An empty queue shows only the Free card: no "0 min left" and no "nothing queued" said three times.
    const fm = f.machines[m];
    const down = fm.down;
    // Down with no back time: no finish can be given, so the big figure says so and the hours go to the small line.
    const unknown = Boolean(down && fm.unknown);
    // Planned down time still shows while the machine is down now (under the red line), so it isn't a surprise later.
    const soon = downSoon(state.downtime, m, now);
    const owner = ownersIn(state.owners, state.people, week)[m].id;
    const line = (state.today || {})[m];
    const lineAt = line && waiting.length ? linePlace(line, waiting.map((t) => t.id)) : -1;
    const lineEl = () => html`<div class="tv-today" data-today-line><i aria-hidden="true"></i><b>${lineWords(line, now)}</b></div>`;
    return html`<section class="tv-col ${down ? 'down' : ''}" data-col=${m} ?data-machine-down=${Boolean(down)}>
      <div class="tv-col-head">
        <h2>${m}</h2>
        ${q.length ? html`<div class="tv-head-right"><div class="tv-hours ${unknown ? 'bad' : 'quiet'}" data-hours title="Hours of work left in this queue">${unknown ? 'Finish unknown' : hoursLeft(mins)}</div>
          <div class="tv-count" data-counts>${queueCounts(q)}</div></div>` : nothing}
      </div>
      ${q.length ? html`<div class="tv-until ${fm.beyond && !unknown ? 'bad' : ''}" data-booked-until>${unknown ? `${hours(mins)} of work waiting for it` : keepClock(untilText(fm))}</div>` : nothing}
      ${owner ? html`<div class="tv-owner" data-owner=${owner}><strong>${nameOf(state, owner)}</strong> this week</div>` : nothing}
      ${downLine(down, now, 'tv-down')}
      ${soon.map((e) => html`<div class="tv-planned" data-planned-down=${e.id}>${plannedText(e, now)}</div>`)}
      ${active.length ? active.map((t) => card(state, t, est, today, now, risks.get(t.id))) : down ? nothing : freeCard(state, waiting[0])}
      ${waiting.length ? html`<div class="tv-label">Up next</div>` : nothing}
      ${lineAt === 0 ? lineEl() : nothing}
      ${waiting.map((t, i) => html`${row(state, t, i, est, today, risks.get(t.id))}${i + 1 === lineAt ? lineEl() : nothing}`)}
      <div class="tv-more" data-more hidden></div>
    </section>`;
  });
  // Overdue machine jobs are tagged on their cards and named in the header; Task List items aren't on the TV,
  // so only their count shows.
  const lateJobs = late.length;
  const lateItems = live.filter((t) => t.machine === TASK_LIST && isOverdue(t)).length;
  const stale = notUpdatingSince(state, { timedOut });
  return html`<div class="tv ${stale ? 'stale' : ''}">
    ${connectionBanner(state, { timedOut })}
    <div class="tv-wrap">
      <header class="tv-head">
        <div><h1>Metrology queue</h1><div class="sub">${count ? `${plural(count, 'task')} queued across 3 machines` : 'Nothing queued on any machine'}${f.unassigned && f.unassigned.tasks.length ? html` · <span data-tv-unassigned>${f.unassigned.tasks.length} unassigned (~${hours(f.unassigned.totalMinutes)})</span>` : ''}${lateItems ? html` · <span class="tv-items" data-overdue>${plural(lateItems, 'Task List item', 'Task List items')} overdue</span>` : ''}</div>
          ${lateNeeded.length || lateJobs ? html`<div class="tv-late-line" data-tv-late>${lateNeeded.length ? html`<span class="tv-overdue" data-late-jobs>Late</span><span data-late-where>: ${lateJobsText(lateNeeded)}</span>` : ''}${lateNeeded.length && lateJobs ? html`<span class="tv-sep"> · </span>` : ''}${lateJobs ? html`<span class="tv-overdue" data-overdue-jobs>Overdue</span><span data-overdue-where>: ${lateJobsText(late)}</span>` : ''}</div>` : nothing}</div>
        <div><div class="tv-clock">${fmtClock(now)}</div><div class="sub">${fmtDay(now, { weekday: true })} · ${stale
          ? html`<span class="tv-stale" data-not-updating>${stale.at ? `Not updating since ${fmtClock(stale.at)}` : 'Not updating'}</span>`
          : 'updates live'}</div></div>
      </header>
      <div class="tv-cols">${cols}</div>
    </div>
  </div>`;
}

/**
 * After render: scale the 1920 x 1080 layout to the screen. On the TV it fills the window (a screen
 * that isn't 16:9 gets more or less height); in the admin's preview (inside .tv-stage) it is drawn as
 * a 1920 x 1080 frame scaled to fit, which is exactly what any 16:9 TV shows.
 */
export function fitTvScale(root, win = window) {
  for (const tv of root.querySelectorAll('.tv')) {
    const stage = tv.closest('.tv-stage');
    const w = stage ? stage.clientWidth : win.innerWidth;
    const h = stage ? stage.clientHeight : win.innerHeight;
    if (!w || !h) continue;
    const s = Math.min(w / TV_WIDTH, h / TV_HEIGHT);
    tv.style.zoom = String(s);
    tv.style.width = stage ? `${TV_WIDTH}px` : '';
    tv.style.height = `${stage ? TV_HEIGHT : Math.floor(h / s)}px`;
  }
}

/** After render: scale to the screen, then hide the rows that don't fit. */
export function fitTv(root) {
  fitTvScale(root);
  fitTvColumns(root);
}

/**
 * After render: hide rows that don't fit and say how many are hidden, their hours, and how many of them
 * are overdue or due today, or Late / At risk for their Needed by date (in red / amber), so a late job is
 * never hidden without a word. Rows stay in
 * queue order: pulling a late row up would make the TV disagree with the board.
 */
export function fitTvColumns(root) {
  for (const col of root.querySelectorAll('.tv-col')) {
    const rows = [...col.querySelectorAll('.tv-row')];
    const more = col.querySelector('[data-more]');
    const line = col.querySelector('[data-today-line]');
    rows.forEach((r) => { r.hidden = false; });
    if (line) line.hidden = false;
    col.classList.remove('tight');
    more.hidden = true;
    if (col.scrollHeight <= col.clientHeight) continue;
    more.hidden = false;
    let hidden = 0;
    let mins = 0;
    const tags = { overdue: 0, today: 0, late: 0, risk: 0, names: {} };
    // At least two Up next rows stay: when the cards above leave no room for them, the cards drop their detail line
    // (.tight) first, and only then are those rows hidden too.
    const KEEP = Math.min(2, rows.length);
    for (let i = rows.length - 1; i >= 0 && col.scrollHeight > col.clientHeight; i--) {
      if (i < KEEP && !col.classList.contains('tight')) {
        col.classList.add('tight');
        if (col.scrollHeight <= col.clientHeight) break;
      }
      rows[i].hidden = true;
      // The Today line goes with the job it is under; the note below says it is further down.
      if (line && rows[i].nextElementSibling === line) { line.hidden = true; tags.line = true; }
      hidden += 1;
      mins += Number(rows[i].getAttribute('data-min')) || 0;
      const name = rows[i].getAttribute('data-name') || '';
      const count = (k) => { tags[k] += 1; tags.names[k] = name; }; // walking up from the end: the last kept is the first in line
      const tag = rows[i].querySelector('[data-due-tag]');
      if (tag) count(tag.getAttribute('data-due-tag'));
      const risk = rows[i].querySelector('[data-risk]');
      if (risk && risk.getAttribute('data-risk') in tags) count(risk.getAttribute('data-risk'));
      setMore(more, hidden, mins, tags);
    }
  }
}

function setMore(more, hidden, mins, tags) {
  const doc = more.ownerDocument;
  const parts = [doc.createTextNode(`+${hidden} more · ${hours(mins)}`)];
  // "1 at risk: 2894 Bracket" — one hidden flagged job is named; more say how many and name the first in line ("2 late, first 2894 Bracket").
  const flag = (n, words, cls, attr, key) => {
    if (!n) return;
    const s = doc.createElement('span');
    const name = tags.names && tags.names[key];
    s.className = cls; s.setAttribute(attr, ''); s.textContent = `${n} ${words}${name ? (n === 1 ? `: ${name}` : `, first ${name}`) : ''}`;
    parts.push(doc.createTextNode(' · '), s);
  };
  flag(tags.overdue, 'overdue', 'tv-more-overdue', 'data-more-overdue', 'overdue');
  flag(tags.today, 'due today', 'tv-more-today', 'data-more-today', 'today');
  flag(tags.late, 'late', 'tv-more-overdue', 'data-more-late', 'late');
  flag(tags.risk, 'at risk', 'tv-more-today', 'data-more-risk', 'risk');
  if (tags.line) {
    const s = doc.createElement('span');
    s.className = 'tv-more-line'; s.setAttribute('data-more-line', ''); s.textContent = 'Today’s line is further down';
    parts.push(s);
  }
  more.replaceChildren(...parts);
}

/**
 * The way out, shown for a few seconds when someone moves the mouse or taps the TV (main.js hides it again).
 * TV mode: "Exit TV mode…" opens the admin PIN screen. The TV window: full screen on/off and Close.
 */
export function tvControls({ inWindow = false, onExit, onFullScreen, onClose }) {
  if (inWindow) {
    return html`<div class="tv-controls" data-tv-controls role="toolbar" aria-label="TV window">
      <span class="tv-controls-hint">Double-click or F11: full screen · Esc: leave full screen</span>
      <button class="btn" type="button" data-tv-fullscreen @click=${onFullScreen}>Full screen on / off</button>
      <button class="btn" type="button" data-tv-close @click=${onClose}>Close TV window</button></div>`;
  }
  return html`<div class="tv-controls" data-tv-controls role="toolbar" aria-label="TV mode">
    <span class="tv-controls-hint">This PC is in TV mode.</span>
    <button class="btn" type="button" data-tv-exit @click=${onExit}>Exit TV mode…</button></div>`;
}
