import { html, svg, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { MACHINES, TASK_LIST, STATUS_LABEL, UNASSIGNED } from '../core/constants.js';
import { fmtIsoDate, fmtMinutes, fmtHour, fmtClock as fmtTime } from '../core/format.js';
import { isDone } from '../core/tasks.js';
import { dueState, canRunQueue } from '../core/cards.js';
import {
  fmtWhen, fmtDay, fmtRange, machinesLabel, changeHoursLabel, dayHoursLabel, changeProblem, weekProblem, sameWeek,
  untilText, WEEK_ORDER, DAY_NAMES, MONTH_NAMES, addDays, parseDate,
} from '../core/calendar.js';
import { titleView, nameOf, hours, hoursLeft, leftText, pausedText, titleOf, todayIso, forecastFor, riskChip, downLine, queueCounts, outsideClick } from './shared.js';
import { isOther, shownJob } from '../core/other.js';
import { progressOf, progressWords } from '../core/estimate.js';
import { ico } from './icons.js';
import { barPointerDown, canDragBar, nearestBar } from './calDrag.js';
import { riskText, riskLabel } from '../core/risk.js';
import {
  DOWN_REASONS, downProblem, downNow, downAhead, downPast, downText, plannedText, pastText, fromLocalInput, toLocalInput,
} from '../core/downtime.js';

const MODES = [['all', 'All machines'], ...MACHINES.map((m) => [m, m])];
// Zoom (1.8.0) is the width of a working day in pixels, anywhere from the whole 4 months on one screen to a few minutes a
// pixel; Hours, Days and Weeks are three stops on the way.
const ZOOMS = [['hours', 'Hours', 480], ['days', 'Days', 120], ['weeks', 'Weeks', 30]];
const ZOOM_MIN = 8;
const ZOOM_MAX = 1600;
const ZOOM_STEP = 1.5; // one press of + or −
const SCALE_MIN_W = 90; // days at least this wide have the hour scale
const DATES_H = 56; // month + date rows
const HOURS_H = 18; // the hour scale under the dates (Hours and Days zoom)
const LANE_H = 76;
const BIG_LANE_H = 132;
const MARK_H = 24;
const NORMAL_SPAN = { start: 480, end: 990 };
/** Short weekday names above the days ("Mon 7"), never one letter, which can't tell Tue from Thu (C2A11). */
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const RUN_MIN_W = 24; // a running task is always at least this wide, so it can be seen and clicked
const LABEL_MIN_W = 50; // a block (or each day's piece of one) at least this wide shows its whole job number (1.4.0: was 30, which gave "2…")
// 1.4.0: a day the lab is closed (weekends) is a thin strip, so the working days get the room.
const closedWidth = (W) => (W >= SCALE_MIN_W ? 18 : Math.max(4, Math.min(18, Math.round(W * 0.27))));
// Expanded: each block too narrow for its job number gets a callout under its lane, joined to it by a thin line.
const CALLOUT_H = 26; // one row of callouts
const CALLOUT_ROWS = 40; // as many rows as it takes: a label never shares a spot with another
const EXPANDED_KEY = 'lqb-cal-expanded';
function savedExpanded() { try { return localStorage.getItem(EXPANDED_KEY) === '1'; } catch { return false; } }
function saveExpanded(on) { try { localStorage.setItem(EXPANDED_KEY, on ? '1' : '0'); } catch { /* per-PC convenience only */ } }

/** Where each day sits on the timeline: open days W wide, closed days (no lab hours at all) a thin strip. */
function dayGeometry(f, W) {
  const left = [];
  const width = [];
  let at = 0;
  for (const d of f.days) {
    const w = d.span ? W : Math.min(W, closedWidth(W));
    left.push(at); width.push(w); at += w;
  }
  return { left, width, total: at };
}

/**
 * Callouts for the blocks too narrow for a label (Expanded): rows under the lane, left to right, never overlapping.
 * Each starts just right of its block where it can, else further right (its line slants to it), else on the next row.
 */
function placeCallouts(list, total, charW = 6.6) {
  // Laid out from the right: each callout sits just right of its own line, in the first row with room. Every callout
  // already in a row belongs to a bar further right, so it starts right of this line: no line ever crosses a callout.
  const rows = []; // each row's leftmost callout start
  const out = [];
  for (const c of [...list].sort((a, b) => b.cx - a.cx)) {
    const w = Math.min(220, Math.round(c.text.length * charW) + 22);
    const left = Math.max(0, Math.min(total - w, c.cx + 4));
    let r = rows.findIndex((start) => left + w + 6 <= start);
    if (r < 0) {
      if (rows.length < CALLOUT_ROWS) { r = rows.length; rows.push(Infinity); } else r = rows.length - 1;
    }
    rows[r] = Math.min(rows[r], left);
    out.push({ ...c, left, w, row: r });
  }
  return { items: out, rows: rows.length };
}

const newChange = () => ({ from: '', to: '', all: true, machines: [...MACHINES], kind: 'hours', start: '06:00', end: '22:00', note: '', error: null });
const newDown = (machine = MACHINES[0]) => ({ machine, kind: 'now', reason: 'Maintenance', note: '', back: '', from: '', to: '', error: null });
const newCal = () => ({ setup: false, mode: 'all', zoom: null, expanded: savedExpanded(), week: null, weekMsg: null, add: newChange(), onlyMine: false, confirmRemove: null, down: newDown(), confirmDown: null, backEdit: null });

/**
 * From the board's "Mark down now…" / "Plan down time…": open the Calendar View with the down time form set to that
 * machine. Down now from the board is most often a breakdown, so that is the reason it starts with (A6); closing the
 * drawer, or "Back to board" once it is saved, goes back to the board.
 */
export function openDownForm(ui, machine, { fromBoard = false, kind = 'now' } = {}) {
  const v = (ui.cal ||= newCal());
  v.down = { ...newDown(machine), kind, ...(fromBoard && kind === 'now' ? { reason: 'Breakdown' } : {}) };
  v.focusDown = true;
  v.setup = true;
  v.added = null;
  v.returnTo = fromBoard ? 'board' : null;
}

/** Open the Lab hours & down time drawer over the Calendar View, at Machine down time (a "machine is down" pop-up). */
export function openLabSetup(ui, where = 'down') {
  const v = (ui.cal ||= newCal());
  v.setup = true;
  v.jumpTo = where;
}

/** Open the Calendar View on one machine (its taller lane and table). */
export function showMachine(ui, machine) {
  (ui.cal ||= newCal()).mode = machine;
}

/**
 * Leaving the Calendar View drops what wasn't saved there (a weekly-hours draft, an open Remove question),
 * so a draft never comes back later looking as if it were saved.
 */
/** The normal weekly hours were changed in the drawer but not saved. */
export function weekUnsaved(ui, state) {
  return Boolean(ui.cal && ui.cal.week && !sameWeek(ui.cal.week, state.hours.week));
}

/**
 * Leaving the Calendar with unsaved weekly hours (pass 1, #4): instead of dropping them, open the drawer at the hours and
 * ask Save / Discard / Keep editing; `go` runs once saved or discarded. True when it asked (the caller waits).
 */
export function askBeforeLeaving(ui, state, go) {
  if (!weekUnsaved(ui, state)) return false;
  openLabSetup(ui, 'hours');
  ui.cal.askSave = { go };
  return true;
}

export function leaveCalendar(ui) {
  if (ui.cal) Object.assign(ui.cal, { setup: false, week: null, weekMsg: null, askSave: null, confirmRemove: null, confirmDown: null, backEdit: null, added: null, returnTo: null });
}

/**
 * Calendar View: how far out the queued work reaches, per machine, in working hours; plus the lab hours.
 * me: the team member using it (from the team view): their jobs are outlined and "Show only mine" is offered.
 */
export function calendarView(ctx, { me = null } = {}) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const v = (ui.cal ||= newCal());
  const now = new Date();
  const { f, risks } = forecastFor(state, now);
  if (!v.down) v.down = newDown();
  if (v.focusDown) v.setup = true;
  if (!v.zoom) v.zoom = autoZoom(f);
  const machines = v.mode === 'all' ? MACHINES : [v.mode];
  const W = v.zoom;
  const zoomTo = (w, at) => zoomCalendar(ctx, w, at);
  const onlyMine = Boolean(me && v.onlyMine);
  const opts = { me, onlyMine, risks };
  const admin = app.role === 'admin';
  const nDown = downCount(state, now);
  const jump = () => { v.setup = true; v.jumpTo = 'down'; v.returnTo = null; draw(); };
  return html`<section class="panel cal" data-calendar data-cal-mode-now=${v.mode}>
      <div class="panel-head cal-head-row"><div class="cal-title"><h2>Calendar View</h2>
          ${hint(html`When each machine's queue should be done, working through it in order from now in the lab's working hours (next 4 months). Click a block to open the task; drag a waiting one left or right to change its place in line. Zoom with + and −, Ctrl + mouse wheel over the timeline, or two fingers.${v.mode === 'all' ? html` <span data-pick-hint>Pick a machine above for each task's start and finish times.</span>` : nothing}`)}</div>
        <div class="controls cal-controls">
          <div class="seg cal-seg" role="group" aria-label="Show">${MODES.map(([k, label]) => html`<button data-cal-mode=${k} aria-pressed=${v.mode === k ? 'true' : 'false'} @click=${() => { v.mode = k; draw(); }}>${label}</button>`)}</div>
          <div class="seg cal-seg" role="group" aria-label="Zoom">${ZOOMS.map(([k, label, px]) => html`<button data-cal-zoom=${k} aria-pressed=${v.zoom === px ? 'true' : 'false'} @click=${() => zoomTo(px)}>${label}</button>`)}</div>
          <div class="seg cal-seg cal-zoom-steps" role="group" aria-label="Zoom out or in">
            <button data-cal-zoom-out aria-label="Zoom out" title="Zoom out (or Ctrl + mouse wheel over the timeline, or pinch)" ?disabled=${W <= ZOOM_MIN} @click=${() => zoomTo(W / ZOOM_STEP)}>−</button>
            <button data-cal-zoom-in aria-label="Zoom in" title="Zoom in (or Ctrl + mouse wheel over the timeline, or pinch)" ?disabled=${W >= ZOOM_MAX} @click=${() => zoomTo(W * ZOOM_STEP)}>+</button></div>
          <button class="btn small cal-expand" data-cal-expanded aria-pressed=${v.expanded && !onlyMine ? 'true' : 'false'} ?disabled=${onlyMine}
            title=${onlyMine ? 'Show only mine already writes each job number on its bar' : 'Name every job too short for its number in a label under its machine, joined to it by a line'}
            @click=${() => { v.expanded = !v.expanded; saveExpanded(v.expanded); draw(); }}>Label short jobs</button>
          ${me ? html`<button class="btn small" data-only-mine aria-pressed=${onlyMine ? 'true' : 'false'} @click=${() => { v.onlyMine = !v.onlyMine; draw(); }}>Show only mine</button>` : nothing}
          <button class="btn" data-jump-down data-lab-setup aria-haspopup="dialog" aria-expanded=${v.setup ? 'true' : 'false'}
            title=${admin ? 'Mark a machine down or plan down time; the lab hours, schedule changes and machines that run unattended' : 'Machine down time and the lab hours'}
            @click=${jump}>${ico('sliders')} Lab hours &amp; down time${nDown ? html`<span class="count-flag" data-down-count>${nDown} down</span>` : nothing}${weekUnsaved(ui, state) ? html`<span class="count-flag unsaved-flag" data-hours-unsaved>unsaved</span>` : nothing}</button>
        </div></div>
      ${timeline(ctx, f, machines, W, now, opts)}
      ${legend(Boolean(me), v.mode === 'all')}
      ${v.mode === 'all' ? nothing : machineTable(ctx, f, v.mode, opts)}
    </section>
    ${v.setup ? labSetupDrawer(ctx, now) : nothing}`;
}

/** How many machines are down right now (shown on the Lab hours & down time button). */
function downCount(state, now) {
  return MACHINES.filter((m) => downNow(state.downtime || [], m, now)).length;
}

/** A "?" that shows its text on hover or keyboard focus (and is read out). */
function hint(text) {
  return html`<span class="q" tabindex="0" role="note" aria-label="About this view" data-cal-hint>?<span class="tip" role="tooltip">${text}</span></span>`;
}

/**
 * "Lab hours & down time": a drawer over the Calendar View with Machine down time first (what changes most often),
 * then the lab hours (normal week, schedule changes, machines that run unattended). Read-only for everyone but the admin.
 */
function labSetupDrawer(ctx, now) {
  const { ui, draw } = ctx;
  const v = ui.cal;
  const close = () => { closeLabSetup(ui); draw(); };
  const focusForm = Boolean(v.focusDown);
  v.focusDown = false;
  const go = v.jumpTo;
  v.jumpTo = null;
  // Down time is the first section, so "Lab hours & down time" opens at the top; from a column's "Mark down…" the
  // form is brought into view (its Machine box has the focus).
  if (go || focusForm) {
    setTimeout(() => {
      const el = document.querySelector(focusForm ? '[data-down-form]' : go === 'hours' ? '[data-lab-hours]' : '[data-downtime]');
      if (el) el.scrollIntoView({ block: 'start' });
    }, 0);
  }
  const to = (sel) => () => { const el = document.querySelector(sel); if (el) { el.scrollIntoView({ block: 'start' }); const h = el.querySelector('h2, h3'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } } };
  return html`<div class="overlay drawer-overlay" @click=${(e) => { if (outsideClick(e)) close(); }}>
    <div class="dialog drawer lab-drawer" role="dialog" aria-modal="true" aria-labelledby="lab-setup-title" data-dialog="lab-setup">
      <div class="dh"><div class="dh-top"><span>Calendar View</span><span class="acts">
          <button class="ib" data-close-lab-setup aria-label="Close" title="Close (Esc)" @click=${close}>${ico('x', 18)}</button></span></div>
        <h2 id="lab-setup-title" ?data-autofocus=${!focusForm}>Lab hours &amp; down time</h2>
        <nav class="drawer-nav" aria-label="Sections"><button class="small-link" data-go-down @click=${to('[data-downtime]')}>Down time</button>
          <button class="small-link" data-go-hours @click=${to('[data-lab-hours]')}>Lab hours</button>
          <button class="small-link" data-go-unattended @click=${to('[data-time-worked]')}>Runs unattended</button>
          <button class="small-link" data-go-changes @click=${to('[data-schedule-changes]')}>Schedule changes</button></nav></div>
      <div class="dbody">
        ${downtimePanel(ctx, now, focusForm)}
        ${labHoursPanel(ctx)}
      </div>
    </div></div>`;
}

/**
 * Close the Lab hours & down time drawer. Open Remove questions go; an unsaved weekly-hours draft is kept (it still says
 * "Unsaved changes" when the drawer is opened again) until the Calendar View is left.
 */
export function closeLabSetup(ui) {
  if (!ui.cal) return;
  const back = ui.cal.returnTo === 'board' && ui.tab === 'calendar';
  // A technician who came from the board goes back to it too (pass 2, #10).
  const teamBack = ui.cal.returnTo === 'board' && ui.teamCal;
  Object.assign(ui.cal, { setup: false, weekMsg: null, confirmRemove: null, confirmDown: null, backEdit: null, added: null, returnTo: null });
  if (back) ui.tab = 'board';
  if (teamBack) ui.teamCal = false;
}

/** The colour key under the timeline: the common colours, then the rest behind "More". */
function legend(mine, taskList) {
  const key = (cls, label) => html`<span class="cal-key-item"><span class="cal-swatch ${cls}" aria-hidden="true"></span>${label}</span>`;
  return html`<div class="cal-key" data-cal-key>
    ${key('in_progress', 'In progress')}${mine ? key('mine', 'Yours') : key('waiting', 'Waiting')}${key('risk', 'At risk')}${key('risk late', 'Late')}${key('down', 'Down')}
    <details class="cal-key-more" data-cal-key-more><summary>More</summary><span class="cal-key-rest">
      ${mine ? key('waiting', 'Waiting') : nothing}${key('off', 'Closed')}${key('overrun', 'Over its estimate')}${key('paused', 'Paused')}${key('urgent', 'Urgent')}${key('noest', 'No estimate (?)')}
      ${taskList ? html`<span class="cal-key-sep">Task List:</span>${key('mark overdue', 'Overdue')}${key('mark today', 'Due today')}${key('mark', 'Due later')}` : nothing}
      <span class="cal-key-note">At risk and Late are for the Needed by date.</span>
    </span></details>
  </div>`;
}

/** This PC remembers the zoom last chosen here (a per-viewer convenience; nothing breaks without it). */
const ZOOM_KEY = 'lqb-cal-zoom';
function savedZoom() {
  try {
    const z = localStorage.getItem(ZOOM_KEY);
    const stop = ZOOMS.find(([k]) => k === z);
    if (stop) return stop[2];
    return z && Number(z) >= ZOOM_MIN && Number(z) <= ZOOM_MAX ? Number(z) : null;
  } catch { return null; }
}
/** A stop is kept by its name (as before 1.8.0), any other zoom as its width. */
function saveZoom(w) {
  const stop = ZOOMS.find(([, , px]) => px === w);
  try { localStorage.setItem(ZOOM_KEY, stop ? stop[0] : String(w)); } catch { /* not kept: the default is used next time */ }
}

/**
 * Zoom to `to` px a day, keeping one moment where it is on screen: the one under the mouse or fingers
 * (at = {x: screen x now, day, share} from momentAt), else now when it is in view, else the middle of the view.
 */
function zoomCalendar(ctx, to, at = null) {
  const v = ctx.ui.cal;
  let w = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(to)));
  // + and − stop at Hours, Days and Weeks on the way past, so the three stay easy to land on.
  if (!at) { const stop = ZOOMS.map((z) => z[2]).find((px) => px !== v.zoom && px !== w && (px - v.zoom) * (px - w) < 0); if (stop && !ZOOMS.some((z) => z[2] === w)) w = stop; }
  const el = document.querySelector('[data-cal-scroll]');
  let keep = at;
  if (!keep && el && v.geo) {
    const r = el.getBoundingClientRect();
    const line = el.querySelector('[data-now]');
    const nx = line ? line.getBoundingClientRect().left : -1;
    keep = momentAt(el, v.geo, nx >= r.left && nx <= r.right ? nx : r.left + r.width / 2);
  }
  if (w === v.zoom && !at) return;
  if (w !== v.zoom) { v.zoom = w; saveZoom(w); ctx.draw(); }
  if (!el || !keep || !v.geo) return;
  el.scrollLeft = v.geo.left[keep.day] + keep.share * v.geo.width[keep.day] - (keep.x - el.getBoundingClientRect().left);
}

/** The moment at a screen x on the timeline, as its day column and how far across it: the same at every zoom. */
function momentAt(el, geo, clientX) {
  const px = Math.max(0, Math.min(geo.total - 0.01, el.scrollLeft + clientX - el.getBoundingClientRect().left));
  let day = geo.left.findIndex((l, i) => px < l + geo.width[i]);
  if (day < 0) day = geo.left.length - 1;
  return { x: clientX, day, share: (px - geo.left[day]) / geo.width[day] };
}

/** Ctrl + wheel over the timeline (a touchpad's pinch arrives the same way). A plain wheel scrolls as always. */
const wheelZoom = (ctx) => (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault(); // even at the last zoom, so the page itself never zooms
  const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  if (!dy) return;
  const v = ctx.ui.cal;
  // A mouse wheel notch is about 100; a touchpad sends many small steps.
  const factor = Math.exp(-Math.max(-200, Math.min(200, dy)) * (Math.abs(dy) < 40 ? 0.01 : 0.002));
  const next = Math.round(v.zoom * factor);
  zoomCalendar(ctx, next === v.zoom ? v.zoom - Math.sign(dy) : next, momentAt(e.currentTarget, v.geo, e.clientX));
};

/** Pinch with two fingers: the moment between them stays between them. One finger scrolls as always. */
let pinch = null;
const fingers = (e) => { const [a, b] = e.touches; return { gap: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2 }; };
const pinchStart = (ctx) => (e) => {
  if (e.touches.length !== 2) { pinch = null; return; }
  const v = ctx.ui.cal;
  const t = fingers(e);
  pinch = { gap: t.gap, zoom: v.zoom, at: momentAt(e.currentTarget, v.geo, t.x) };
};
const pinchMove = (ctx) => (e) => {
  if (!pinch || e.touches.length !== 2) return;
  if (e.cancelable) e.preventDefault();
  const t = fingers(e);
  zoomCalendar(ctx, pinch.zoom * (t.gap / pinch.gap), { ...pinch.at, x: t.x });
};
const pinchEnd = (e) => { if (e.touches.length < 2) pinch = null; };

/**
 * First zoom: the one last chosen on this PC, else close enough to read the blocks (Hours for a few days of work,
 * otherwise Days). Weeks is never the default: its blocks are too narrow to read (A9 / B13); it stays one tap away.
 */
function autoZoom(f) {
  const saved = savedZoom();
  if (saved) return saved;
  const ends = MACHINES.map((m) => f.machines[m]).map((fm) => (fm.beyond ? f.end : fm.bookedUntil)).filter(Boolean);
  if (!ends.length) return 120;
  const days = (Math.max(...ends.map((d) => d.getTime())) - parseDate(f.start).getTime()) / 86400000;
  return days < 3 ? 480 : 120;
}

/** Position on the timeline of a moment: its day column, and the share of that day's shown span. */
function xMapper(f, geo) {
  const index = new Map(f.days.map((d, i) => [d.date, i]));
  return (when) => {
    const date = fmtIsoDate(when);
    const i = index.get(date);
    if (i === undefined) return when < f.days[0] ? 0 : geo.total;
    const span = f.days[i].span || NORMAL_SPAN;
    const min = when.getHours() * 60 + when.getMinutes() + when.getSeconds() / 60;
    const share = Math.min(1, Math.max(0, (min - span.start) / (span.end - span.start)));
    return geo.left[i] + share * geo.width[i];
  };
}

/** "Booked until Tue 8 Dec, 8:19 am", never breaking inside the time ("8:19 / am"). */
function bookedUntil(when) {
  const cut = when.lastIndexOf(', ');
  return cut < 0 ? `Booked until ${when}` : html`Booked until ${when.slice(0, cut + 2)}<span class="nowrap">${when.slice(cut + 2)}</span>`;
}

/**
 * A machine down with no back time can't place its jobs on the timeline (the lane is shaded as down), so the
 * lane says how many jobs are on it, counted as the board and the TV count them, and how many of those are At risk
 * or Late ("1 running · 25 waiting · 1 at risk", "Yours: 1 running · 1 waiting · 1 at risk"), and in All machines
 * links to that machine's list.
 */
export function downLaneWords(tasks, { onlyMine = false, risk = 0, late = 0 } = {}) {
  return [`${onlyMine ? 'Yours: ' : ''}${queueCounts(tasks)}`, risk ? `${risk} at risk` : '', late ? `${late} late` : ''].filter(Boolean).join(' · ');
}

function waitingWhileDown(ctx, fm, m, { onlyMine, isMine, risks, big }) {
  const waiting = fm.blocks.filter((b) => b.unknown && (!onlyMine || isMine(b.task)));
  if (!waiting.length) return onlyMine ? html`<span class="status-note" data-down-waiting>none of yours waiting</span>` : nothing;
  const late = waiting.filter((b) => risks.get(b.id) && risks.get(b.id).state === 'late').length;
  const risk = waiting.filter((b) => risks.get(b.id) && risks.get(b.id).state === 'risk').length;
  const words = downLaneWords(waiting.map((b) => b.task), { onlyMine, risk, late });
  return html`<span class="status-note down-waiting ${risk || late ? 'bad' : ''}" data-down-waiting=${m}>${words}${big ? nothing : html` · <button class="link-btn" data-down-list=${m}
    @click=${() => { ctx.ui.cal.mode = m; ctx.draw(); }}>List them</button>`}</span>`;
}

function laneSummary(fm) {
  const missing = fm.blocks.filter((b) => b.noEstimate).length;
  // The same words as the TV ("Booked until …"); the time is kept on one line here.
  const until = fm.bookedUntil && !fm.beyond ? bookedUntil(fmtWhen(fm.bookedUntil)) : untilText(fm);
  // Down with no back time: the hours can't be "left" until a time, so they read as work queued.
  return { until, work: fm.unknown ? `${hours(fm.totalMinutes)} of work` : hoursLeft(fm.totalMinutes), missing };
}

/** The hour scale under the dates: a tick every hour, labelled as often as there is room (every hour, 2 or 4 hours). */
function hourScale(f, W, geo) {
  const marks = [];
  f.days.forEach((d, i) => {
    if (!d.span) return;
    const len = d.span.end - d.span.start;
    const hourW = (W * 60) / len;
    const every = hourW >= 40 ? 1 : hourW >= 22 ? 2 : 4;
    for (let h = Math.ceil(d.span.start / 60); h * 60 <= d.span.end; h++) {
      const px = geo.left[i] + ((h * 60 - d.span.start) / len) * W;
      // No label right at the end of a day, where it would run into the next day's first one.
      const label = h % every === 0 && geo.left[i] + W - px >= 34;
      marks.push(html`<span class="cal-tick ${label ? 'major' : ''}" style="left:${px}px">${label ? html`<span class="cal-tick-label" data-hour-label>${fmtHour(h)}</span>` : nothing}</span>`);
    }
  });
  return html`<div class="cal-hours" data-hour-scale style="height:${HOURS_H}px">${marks}</div>`;
}

function timeline(ctx, f, machines, W, now, { me, onlyMine, risks }) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const big = machines.length === 1;
  const laneH = big ? BIG_LANE_H : LANE_H;
  // "Label short jobs" (Expanded); Show only mine already writes every number up its bar, so it is off there.
  const expanded = Boolean(ui.cal.expanded) && !onlyMine;
  const geo = dayGeometry(f, W);
  ui.cal.geo = geo; // for zooming about a point
  const x = xMapper(f, geo);
  const width = geo.total;
  const open = (id) => { ui.card = { id }; draw(); };
  const scale = W >= SCALE_MIN_W;
  const headH = DATES_H + (scale ? HOURS_H : 0);
  const isMine = (t) => Boolean(me) && t.assignee === me;
  // A tap just beside a narrow block (a finger is wider than a 4 px job) opens the nearest one within 24 px.
  const tapNear = (e) => {
    if (e.target.closest('[data-block]')) return;
    const best = nearestBar(e.currentTarget, e.clientX);
    if (best) open(best.getAttribute('data-block'));
  };

  // Task List lane: open items as markers on their due dates (overdue ones on today, in red).
  const today = todayIso();
  const items = big ? [] : state.tasks.filter((t) => t.machine === TASK_LIST && !isDone(t, state.completions).done && (!onlyMine || isMine(t)));
  const noDue = items.filter((t) => !t.dueDate).length;
  const last = f.days[f.days.length - 1].date;
  const later = items.filter((t) => t.dueDate && t.dueDate > last).length;
  const stacks = new Map();
  const marks = items.filter((t) => t.dueDate && t.dueDate <= last)
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
    .map((t) => {
      const date = t.dueDate < f.start ? f.start : t.dueDate;
      const row = stacks.get(date) || 0;
      stacks.set(date, row + 1);
      return { t, i: f.days.findIndex((d) => d.date === date), row, state: dueState(t, today, state.completions) };
    });
  const tlH = Math.max(LANE_H, 10 + Math.max(0, ...stacks.values()) * MARK_H);

  const months = f.days.map((d, i) => ({ d, i })).filter(({ d, i }) => i === 0 || d.date.endsWith('-01'));
  const nowX = x(now);

  const dayCells = (isOpen) => f.days.map((d, i) => (isOpen(d) ? nothing : html`<div class="cal-off ${d.span ? '' : 'closed'}" style="left:${geo.left[i]}px;width:${geo.width[i]}px"></div>`));
  // 1.4.0: bars are laid out strictly in order, each starting where the one before it ends (plus a gap), so none ever
  // overlaps another, even when a bar is drawn wider than its time (a running job is at least RUN_MIN_W wide, any job at
  // least 4 px, so it can be seen and tapped). After a run of very short jobs a bar can sit a few pixels later than its
  // exact time; its end stays at its real end whenever it has the room, so the drift doesn't build up. Its tooltip and
  // card give the exact times.
  // Zoomed out past Weeks the least widths shrink with the days (1.8.0), or many short jobs would reach weeks too far.
  const far = W < 30;
  const GAP = !far ? 2 : W >= 18 ? 1 : 0;
  const MIN_W = far ? Math.max(1, Math.round((4 * W) / 30)) : 4;
  const HELD_W = far ? Math.max(5, Math.round((RUN_MIN_W * W) / 30)) : RUN_MIN_W;
  const block = (b, m, lane = { cursor: 0 }) => {
    const t = b.task;
    if (onlyMine && !isMine(t)) return nothing;
    // Down with no back time: nothing after that point can be placed (the lane says so instead).
    if (b.unknown && !b.segments.length) return nothing;
    const job = state.jobs.get(t.jobNumber);
    const grab = canDragBar(app, t) ? ' grab' : '';
    const cls = t.status === 'in_progress' ? 'in_progress' : t.status === 'paused' ? 'paused' : t.urgent ? 'urgent' : 'waiting';
    const mine = isMine(t);
    const running = leftText(b) || (b.paused ? pausedText(b) : null); // paused: "Paused · 24 min left", as everywhere (C2A4)
    const time = b.noEstimate ? 'no estimate' : running || fmtMinutes(b.minutes);
    const risk = risks.get(b.id);
    const prog = progressOf(t);
    const tip = `${titleOf(state, t)} · ${nameOf(state, t.assignee)}${mine ? ' (you)' : ''} · ${time}${prog ? ` · ${progressWords(prog)} done` : ''}${b.unknown ? ' · finish unknown while down' : b.beyond ? ' · past the next 4 months' : b.end && !b.noEstimate ? ` · finishes ${fmtWhen(b.end)}` : ''}${risk ? ` · ${riskLabel(risk)}: ${riskText(risk)}` : ''}`;
    const riskCls = risk ? ` risk ${risk.state}` : '';
    if (b.noEstimate) {
      const left = Math.max(x(b.start) - 1, lane.cursor);
      lane.cursor = left + (far ? MIN_W : 16) + GAP;
      return html`<button class="cal-block noest${grab}${mine ? ' mine' : ''}${riskCls}" data-block=${b.id} data-no-estimate ?data-mine=${mine} data-risk=${risk ? risk.state : ''} title=${tip} style="left:${left}px;top:6px;height:${laneH - 12}px${far ? `;width:${MIN_W}px;padding:0` : ''}" @click=${() => open(b.id)}>${far ? '' : '?'}</button>`;
    }
    // A running (or paused) task that has used up its estimate has no time left, but it still shows (at now) as a block to
    // click. Two of them on one machine (Start asks first, but it is allowed) sit side by side, never one over the other.
    const held = b.running || b.paused;
    const segments = b.segments.length ? b.segments : held ? [{ start: b.start, end: b.start }] : [];
    return segments.map((s, k) => {
      // In order: never before the end of the bar before it (two running jobs sit side by side, never one over the other).
      const left = Math.max(x(s.start), lane.cursor);
      const w = Math.max((held && k === 0 ? HELD_W : MIN_W), x(s.end) - left - GAP);
      lane.cursor = left + w + GAP;
      // Each day's piece of a job that runs over several days carries the label, when it is wide enough.
      const label = w >= LABEL_MIN_W || (onlyMine && w >= 12);
      const vlabel = label && w < LABEL_MIN_W;
      if (expanded && !label && k === 0 && lane.callouts) {
        const part = isOther(t) ? t.title : job ? job.partName : '';
        lane.callouts.push({ id: b.id, cx: left + w / 2, cls, mine, risk: risk ? risk.state : '', tip,
          // Short, so they sit right under their bars: the job and its time (the part name is in the tooltip and the panel).
          text: `${shownJob(t) || 'Other'} · ${time}`, part });
      }
      return html`<button class="cal-block ${cls}${grab}${b.over ? ' overrun' : ''}${mine ? ' mine' : ''}${b.beyond ? ' beyond' : ''}${vlabel ? ' vlabel' : ''}${w < 14 ? ' thin' : ''}${w < 4 ? ' sliver' : ''}${riskCls}" data-block=${b.id} data-machine=${m}
          ?data-mine=${mine} ?data-over=${b.over > 0} ?data-label=${label} data-risk=${risk ? risk.state : ''} title=${tip}
          style="left:${left}px;width:${w}px;top:6px;height:${laneH - 12}px" @click=${() => open(b.id)}>
        ${prog && k === 0 ? html`<span class="cal-progress" data-block-progress style="width:${Math.round((prog.done / prog.of) * 100)}%"></span>` : nothing}
        ${label ? html`<span class="cal-job">${shownJob(t) || 'Other'}${big && w >= 110 && (job || isOther(t)) ? html` · ${isOther(t) ? t.title : job.partName}` : nothing}</span>${big && w >= 64 ? html`<span class="cal-who">${running && w >= 110 ? running : nameOf(state, t.assignee)}</span>` : nothing}` : nothing}
      </button>`;
    });
  };

  // On a touch screen the callouts are taller (a finger), so their rows are too (pass 2, #5).
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const rowH = coarse ? 38 : CALLOUT_H;
  const boxH = coarse ? 32 : 20;
  // Each lane's blocks first (they say which need a callout), then its height: the blocks, plus the callout rows.
  const lanes = machines.map((m) => {
    const fm = f.machines[m];
    const lane = { cursor: 0, callouts: expanded ? [] : null };
    const blocks = fm.blocks.map((b) => block(b, m, lane));
    const placed = expanded ? placeCallouts(lane.callouts, width, coarse ? 7.4 : 6.6) : { items: [], rows: 0 };
    const top = laneH + (fm.unknown && !big ? 90 : 0); // a machine down with no back time gets room for its "N waiting" line (narrow column: more lines)
    const band = placed.rows ? placed.rows * rowH + 10 : 0;
    return { m, fm, blocks, placed, top, h: top + band };
  });
  // Unassigned (1.5.0): tasks with no machine yet, as one solid bar from now as long as their total estimate in the lab's
  // hours: how much work is waiting to be routed. Not on any machine's line. All machines view only.
  const un = f.unassigned || { tasks: [], segments: [], totalMinutes: 0, noEstimate: 0 };
  const unShown = !big && !onlyMine;
  const unH = unShown ? 56 : 0;
  const goRoute = () => {
    if (app.role === 'team') { leaveCalendar(ui); ui.teamCal = false; ui.teamView = 'board'; } else { leaveCalendar(ui); ui.tab = 'board'; }
    draw();
    setTimeout(() => { const el = document.querySelector('[data-unassigned]'); if (el) el.scrollIntoView({ block: 'start' }); }, 0);
  };
  const unWords = `${un.tasks.length} ${un.tasks.length === 1 ? 'task' : 'tasks'} · ~${hours(un.totalMinutes)}`;
  const unBars = un.segments.map((s, k) => {
    const left = x(s.start);
    const w = Math.max(4, x(s.end) - left - 2);
    return html`<button class="cal-unassigned" data-unassigned-bar title=${`Unassigned: ${unWords}${un.noEstimate ? ` (${un.noEstimate} with no estimate)` : ''}, as if one person did it all from now${un.end ? `: until ${fmtWhen(un.end)}` : ''}. Tap to route them on the board.`}
      style="left:${left}px;width:${w}px;top:10px;height:${unH - 20}px" @click=${goRoute}>${k === 0 && w >= 70 ? unWords : ''}</button>`;
  });
  const totalH = lanes.reduce((sum, l) => sum + l.h, 0) + (big ? 0 : tlH) + unH;
  const callouts = ({ placed, top }) => (placed.items.length ? html`
    <svg class="cal-leaders" aria-hidden="true" width=${width} height=${top + placed.rows * rowH + 10}>${placed.items.map((c) => {
      const y = top + 6 + c.row * rowH + boxH / 2;
      return svg`<polyline points=${`${c.cx},${laneH - 6} ${c.cx},${y} ${c.left + 2},${y}`} class=${`cal-leader ${c.cls}`} />`;
    })}</svg>
    ${placed.items.map((c) => html`<button class="cal-callout ${c.cls}${c.mine ? ' mine' : ''}${c.risk ? ` risk ${c.risk}` : ''}" data-callout=${c.id} title=${c.tip}
      style="left:${c.left}px;top:${top + 6 + c.row * rowH}px;max-width:${c.w}px" @click=${(e) => { e.stopPropagation(); open(c.id); }}>${c.text}</button>`)}` : nothing);

  return html`<div class="cal-frame">
    <div class="cal-heads">
      <div class="cal-corner" style="height:${headH}px"></div>
      ${lanes.map(({ m, h, fm }) => {
        const s = laneSummary(fm);
        return html`<div class="cal-head" data-lane-head=${m} style="height:${h}px">
          <strong>${m}${fm.down && !big ? html` <span class="down-badge" data-down-badge title=${downText(fm.down, now)}>Down</span>` : nothing}</strong>
          <span class="cal-until ${fm.beyond || fm.unknown ? 'bad' : ''}" data-booked-until>${s.until}</span>
          <span class="status-note" data-work>${s.work}${s.missing ? html` · <span class="noest-note" data-missing>${s.missing} with no estimate</span>` : nothing}</span>
          ${big ? downLine(fm.down, now, 'down-word cal-down-head') : nothing}
          ${fm.unknown ? waitingWhileDown(ctx, fm, m, { onlyMine, isMine, risks, big }) : nothing}
        </div>`;
      })}
      ${unShown ? html`<div class="cal-head" data-lane-head=${UNASSIGNED} style="height:${unH}px">
        <strong>${UNASSIGNED}</strong>
        <span class="status-note" data-unassigned-summary>${un.tasks.length ? unWords : 'Nothing waiting'}${un.noEstimate ? ` · ${un.noEstimate} with no estimate` : ''}</span>
      </div>` : nothing}
      ${big ? nothing : html`<div class="cal-head" data-lane-head=${TASK_LIST} style="height:${tlH}px">
        <strong>${TASK_LIST}</strong>
        <span class="status-note" data-tl-summary>${items.length} ${onlyMine ? 'of yours ' : ''}to do${noDue ? ` · ${noDue} without a due date` : ''}${later ? ` · ${later} due later` : ''}</span>
      </div>`}
    </div>
    <div class="cal-scroll" data-cal-scroll data-zoom=${W} tabindex="0" aria-label="Timeline" @wheel=${wheelZoom(ctx)}
        @touchstart=${pinchStart(ctx)} @touchmove=${pinchMove(ctx)} @touchend=${pinchEnd} @touchcancel=${pinchEnd}>
      <div class="cal-canvas" @pointerdown=${barPointerDown(ctx)} style="width:${width}px;height:${headH + totalH}px">
        <div class="cal-months">${months.map(({ d, i }, k) => {
          // The room up to the next month's label: a month that only shows its last day or two gets a short label (or
          // none), so labels never run into each other (n3 E11).
          const room = (k + 1 < months.length ? geo.left[months[k + 1].i] : width) - geo.left[i];
          const name = MONTH_NAMES[Number(d.date.slice(5, 7)) - 1];
          const label = room >= 120 ? `${name} ${d.date.slice(0, 4)}` : room >= 44 ? name.slice(0, 3) : '';
          return html`<span class="cal-month" data-month=${d.date.slice(0, 7)} title=${`${name} ${d.date.slice(0, 4)}`} style="left:${geo.left[i]}px;width:${room}px"><span class="cal-stick">${label}</span></span>`;
        })}</div>
        <div class="cal-dates">${f.days.map((d, i) => {
          const notes = d.changes.map((c) => `${machinesLabel(c.machines)}: ${changeHoursLabel(c)}${c.note ? ` — ${c.note}` : ''}`).join('\n');
          return html`<div class="cal-date ${d.span ? '' : 'off'} ${d.span && geo.width[i] < 24 ? 'slim' : ''} ${d.changes.length ? 'changed' : ''} ${d.date === f.start ? 'today' : ''}" data-day=${d.date}
              ?data-changed=${d.changes.length > 0} title=${notes ? `${fmtDay(d.date)}\n${notes}` : fmtDay(d.date)} style="left:${geo.left[i]}px;width:${geo.width[i]}px">
            ${geo.width[i] < 24 && d.span ? (d.dow === 1 || i === 0 ? html`<span class="cal-dnum">${Number(d.date.slice(8))}</span>` : nothing) : geo.width[i] >= 24 ? html`<span class="cal-dnum">${geo.width[i] >= 60 ? `${DAY_SHORT[d.dow]} ` : ''}${Number(d.date.slice(8))}</span>` : geo.width[i] >= 8 ? html`<span class="cal-dnum closed-day" aria-label=${fmtDay(d.date)}>${DAY_SHORT[d.dow][0]}</span>` : nothing}
            ${d.changes.length && geo.width[i] >= 60 ? html`<span class="cal-note" data-day-note>${d.changes.map((c) => c.note || changeHoursLabel(c)).join(' · ')}</span>` : nothing}
          </div>`;
        })}</div>
        ${scale ? hourScale(f, W, geo) : nothing}
        ${lanes.map((ln) => { const { m, h, fm } = ln; return html`<div class="cal-lane ${ln.placed.rows ? 'has-callouts' : ''}" data-lane=${m} style="height:${h}px" @click=${tapNear}>
          ${dayCells((d) => d.open[m])}
          ${fm.downWindows.map((w) => {
            const left = Math.max(0, x(w.start < now ? now : w.start));
            const right = w.end ? x(w.end) : width;
            if (right - left < 1) return nothing;
            const words = w.start <= now ? downText(w.entry, now) : plannedText(w.entry, now);
            return html`<div class="cal-down" data-down-window=${w.entry.id} title=${words} style="left:${left}px;width:${right - left}px">${right - left >= 90 ? html`<span>${w.end ? w.entry.reason === 'Other' ? 'Down' : `Down · ${w.entry.reason}` : 'Down — no back time'}</span>` : nothing}</div>`;
          })}
          ${ln.blocks}
          ${callouts(ln)}
        </div>`; })}
        ${unShown ? html`<div class="cal-lane unassigned-lane" data-lane=${UNASSIGNED} style="height:${unH}px">
          ${dayCells((d) => d.span)}${unBars}
        </div>` : nothing}
        ${big ? nothing : html`<div class="cal-lane tl" data-lane=${TASK_LIST} style="height:${tlH}px">
          ${dayCells((d) => d.span)}
          ${marks.map(({ t, i, row, state: ds }) => html`<button class="cal-mark ${ds || ''}${isMine(t) ? ' mine' : ''}" data-marker=${t.id} ?data-overdue=${ds === 'overdue'} ?data-mine=${isMine(t)}
              title=${`${t.title} · ${nameOf(state, t.assignee)} · due ${fmtDay(t.dueDate)}${ds === 'overdue' ? ' (overdue)' : ''}`}
              style="left:${geo.left[i] + 2}px;width:${Math.max(geo.width[i] - 4, 14)}px;top:${6 + row * MARK_H}px" @click=${() => open(t.id)}>${W >= 60 ? html`<span class="cal-stick">${t.title}</span>` : ''}</button>`)}
        </div>`}
        <div class="cal-now" data-now style="left:${nowX}px;top:${headH - 6}px" title="Now"></div>
      </div>
    </div>
  </div>`;
}

/** One machine: every task in queue order with its expected start and finish. */
function machineTable(ctx, f, m, { me, onlyMine, risks }) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const fm = f.machines[m];
  const horizon = fmtDay(addDays(f.start, f.days.length - 1));
  const isMine = (t) => Boolean(me) && t.assignee === me;
  const rows = fm.blocks.map((b, i) => ({ b, i })).filter(({ b }) => !onlyMine || isMine(b.task));
  return html`<div class="table-wrap"><table class="table cal-table" data-cal-table>
    <thead><tr><th>#</th><th>Task</th><th>Assigned</th><th>Estimate</th><th>Expected start</th><th>Expected finish</th></tr></thead>
    <tbody>${rows.map(({ b, i }) => {
      const t = b.task;
      const running = leftText(b) || (b.paused ? pausedText(b) : null);
      return html`<tr data-cal-row=${t.id} class=${isMine(t) ? 'mine' : ''} ?data-mine=${isMine(t)}>
        <td>${i + 1}</td>
        <td><button class="card-open" @click=${() => { ui.card = { id: t.id }; draw(); }}><strong>${titleView(state, t)}</strong></button>
          ${t.status !== 'waiting' ? html` <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>` : t.urgent ? html` <span class="chip urgent">Urgent</span>` : nothing}
          ${risks.get(t.id) ? html` ${riskChip(risks.get(t.id))}` : nothing}
          ${t.neededBy ? html`<div class="status-note" data-needed-cell>Needed by ${fmtDay(t.neededBy)}${t.requestedBy ? ` · for ${t.requestedBy}` : ''}</div>` : nothing}</td>
        <td class=${t.assignee ? '' : 'muted'}>${nameOf(state, t.assignee)}</td>
        <td>${b.noEstimate ? html`<span class="noest-note" data-no-estimate>no estimate</span>` : html`${fmtMinutes(b.estimate)}${running ? html` <span class=${b.over ? 'over-note' : 'status-note'} data-left>(${running})</span>` : nothing}`}
          ${progressOf(t) ? html`<div class="status-note" data-table-progress>${progressWords(progressOf(t))} done</div>` : nothing}</td>
        <td data-start>${b.start === null ? 'unknown while down' : b.start < f.end ? fmtWhen(b.start) : `after ${horizon}`}</td>
        <td data-finish>${b.unknown ? 'unknown while down' : b.beyond ? `after ${horizon}` : b.noEstimate ? '—' : fmtWhen(b.end)}</td>
      </tr>`;
    })}</tbody></table>
    ${rows.length ? nothing : html`<p class="empty">${onlyMine && fm.blocks.length ? `None of your tasks are queued on the ${m}.` : `Nothing queued on the ${m}.`}</p>`}</div>`;
}

/** Lab hours: the normal week and the schedule changes. The admin can change them; everyone else reads them. */
function labHoursPanel(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const v = ui.cal;
  const admin = app.role === 'admin';
  const today = todayIso();
  const changes = [...state.hours.changes].filter((c) => (c.to || c.from) >= today)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const past = state.hours.changes.length - changes.length;

  // The weekly hours draft exists only once the admin changes something; it is dropped on leaving the tab.
  const week = admin && v.week ? v.week : state.hours.week;
  const unsaved = Boolean(admin && v.week && !sameWeek(v.week, state.hours.week));
  const draft = () => (v.week ||= structuredClone(state.hours.week));
  const setDay = (d, patch) => { const w = draft(); w[d] = { ...(w[d] || { start: '08:00', end: '16:30' }), ...patch }; v.weekMsg = null; draw(); };
  const setOff = (d) => { draft()[d] = null; v.weekMsg = null; draw(); };
  const saveWeek = () => {
    const w = v.week || state.hours.week;
    const problem = weekProblem(w);
    if (problem) { v.weekMsg = { bad: true, text: problem }; draw(); return; }
    v.weekMsg = null;
    run(app.setWeekHours(w).then(() => { v.week = null; v.weekMsg = { bad: false, text: 'Weekly hours saved.' }; draw(); }));
  };
  const discardWeek = () => { v.week = null; v.weekMsg = null; draw(); };
  // Asked on leaving the Calendar with unsaved hours: save (if they are valid) or discard, then go on.
  const ask = v.askSave;
  const askBlock = ask ? html`<div class="confirm ask-save" role="alertdialog" aria-label="Save the new weekly hours?" data-ask-save-week>
      <span><strong>You changed the normal weekly hours but didn't save them.</strong> Save them before you go?</span>
      <span class="menu-confirm-btns">
        <button class="btn small primary" data-ask-save @click=${() => {
          const w = v.week; const problem = weekProblem(w);
          if (problem) { v.askSave = null; v.weekMsg = { bad: true, text: problem }; draw(); return; }
          v.askSave = null;
          run(app.setWeekHours(w).then(() => { v.week = null; ask.go(); }));
        }}>Save and continue</button>
        <button class="btn small" data-ask-discard @click=${() => { v.askSave = null; v.week = null; v.weekMsg = null; ask.go(); }}>Discard changes</button>
        <button class="btn small ghost" data-ask-keep data-confirm-cancel @click=${() => { v.askSave = null; draw(); }}>Keep editing</button></span></div>` : nothing;
  const a = v.add;
  const setA = (k) => (e) => { a[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; a.error = null; draw(); };
  const toggleMachine = (m) => (e) => {
    a.machines = e.target.checked ? [...new Set([...a.machines, m])] : a.machines.filter((x) => x !== m);
    a.all = a.machines.length === MACHINES.length;
    a.error = null; draw();
  };
  const addChange = () => {
    const c = { from: a.from, to: a.to || a.from, machines: a.all ? [] : a.machines, start: a.start, end: a.end, closed: a.kind === 'closed', note: a.note };
    const problem = !a.all && !a.machines.length ? 'Pick which machines this is for.' : changeProblem(c, today);
    if (problem) { a.error = problem; draw(); return; }
    v.add = newChange();
    run(app.addHoursChange(c));
  };
  const removeButton = (c) => (v.confirmRemove === c.id
    ? html`<span class="confirm" role="alertdialog" aria-label="Remove this schedule change?" data-confirm-id=${`remove-change-${c.id}`} data-return-to=${`[data-remove-change="${c.id}"]`} data-confirm-remove-change>Remove this change?
        <button class="btn small danger" data-confirm-remove=${c.id} @click=${() => { v.confirmRemove = null; run(app.removeHoursChange(c.id)); }}>Remove</button>
        <button class="btn small" data-cancel-remove data-confirm-cancel @click=${() => { v.confirmRemove = null; draw(); }}>Cancel</button></span>`
    : html`<button class="btn small" data-remove-change=${c.id} @click=${() => { v.confirmRemove = c.id; draw(); }}>Remove</button>`);

  return html`<section class="block ls-sec" data-lab-hours>
    <div class="bh"><h3>Lab hours</h3>${admin ? nothing : html`<span class="right status-note">Set by the admin</span>`}</div>
    ${askBlock}
    <div class="hours-grid">
      <div class="hours-week" data-week>
        <h4>Normal weekly hours</h4>
        ${admin ? html`
          ${WEEK_ORDER.map((d) => html`<div class="hours-row" data-week-day=${d}>
            <label class="check"><input type="checkbox" data-week-open=${d} .checked=${Boolean(week[d])} @change=${(e) => { if (e.target.checked) setDay(d, {}); else setOff(d); }}> ${DAY_NAMES[d]}</label>
            ${week[d] ? html`<input type="time" name=${`start${d}`} aria-label=${`${DAY_NAMES[d]} start`} .value=${week[d].start} @input=${(e) => setDay(d, { start: e.target.value })}>
              <span>to</span><input type="time" name=${`end${d}`} aria-label=${`${DAY_NAMES[d]} end`} .value=${week[d].end} @input=${(e) => setDay(d, { end: e.target.value })}>` : html`<span class="muted">Off</span>`}
          </div>`)}
          ${v.weekMsg ? html`<p class=${v.weekMsg.bad ? 'form-error' : 'status-note'} data-week-msg>${v.weekMsg.text}</p>` : nothing}
          <div class="controls">
            ${unsaved ? html`<span class="unsaved-note" role="status" data-week-unsaved>Unsaved changes — the forecast still uses the saved hours.</span>` : nothing}
            <button class="btn small primary" data-save-week ?disabled=${!unsaved} @click=${saveWeek}>Save weekly hours</button>
            ${unsaved ? html`<button class="btn small" data-discard-week @click=${discardWeek}>Discard</button>` : nothing}
          </div>`
        : html`<dl class="facts">${WEEK_ORDER.map((d) => html`<dt>${DAY_NAMES[d]}</dt><dd data-week-day=${d}>${dayHoursLabel(week[d])}</dd>`)}</dl>`}
      </div>
      <div class="hours-worked" data-time-worked>
        <h4>Runs unattended <span class="q" tabindex="0" role="note" aria-label="About time worked">?<span class="tip" role="tooltip">Time worked on a job counts only the lab's working hours (and never down time), so a job left
          In progress overnight or over a weekend doesn't count those hours. A machine that runs on its own outside those hours can count every hour.</span></span></h4>
        <div class="unattended" role="group" aria-label="Machines that run unattended" data-unattended>
          ${MACHINES.map((m) => (admin
            ? html`<label class="switch-row"><span class="grow">${m}<span class="sub">${state.hours.unattended && state.hours.unattended[m] ? 'Counts every hour' : 'Lab hours only'}</span></span>
                <input type="checkbox" class="switch" data-unattended-machine=${m} aria-label=${`${m}: Runs unattended (count all hours)`} .checked=${live(Boolean(state.hours.unattended && state.hours.unattended[m]))}
                @change=${(e) => run(app.setUnattended(m, e.target.checked))}></label>`
            : html`<span class="status-note" data-unattended-machine=${m}>${m}: ${state.hours.unattended && state.hours.unattended[m] ? 'runs unattended (all hours count)' : 'lab hours only'}</span>`))}
        </div>
      </div>
      <div class="hours-changes" data-schedule-changes>
        <h4>Schedule changes <span class="q" tabindex="0" role="note" aria-label="About schedule changes">?<span class="tip" role="tooltip">Longer shifts, closed days or a working Saturday. If two changes cover the same day and machine, the one added last counts.</span></span></h4>
        <div class="list" data-changes>${changes.map((c) => html`<div class="list-row" data-change=${c.id}>
          <span class="grow"><strong>${fmtRange(c.from, c.to)}</strong> · ${machinesLabel(c.machines)} · <span class=${c.closed ? 'not-set' : ''}>${changeHoursLabel(c)}</span>${c.note ? html` · ${c.note}` : nothing}</span>
          ${admin ? removeButton(c) : nothing}
        </div>`)}</div>
        ${changes.length ? nothing : html`<p class="empty">No schedule changes coming up.</p>`}
        ${past ? html`<p class="status-note">${past} past change${past === 1 ? '' : 's'} not shown.</p>` : nothing}
        ${admin ? html`<div class="hours-add" data-add-change-form>
          <h4 class="sub-h">Add a schedule change</h4>
          <div class="controls">
            <label class="field">From<input type="date" name="chFrom" min=${today} .value=${a.from} @input=${setA('from')}></label>
            <label class="field">To (optional)<input type="date" name="chTo" min=${a.from || today} .value=${a.to} @input=${setA('to')}></label>
          </div>
          <div class="controls" role="group" aria-label="Machines">
            <label class="check"><input type="checkbox" name="chAll" .checked=${a.all} @change=${(e) => { a.all = e.target.checked; a.machines = a.all ? [...MACHINES] : []; a.error = null; draw(); }}> All machines</label>
            ${MACHINES.map((m) => html`<label class="check"><input type="checkbox" data-ch-machine=${m} .checked=${a.all || a.machines.includes(m)} @change=${toggleMachine(m)}> ${m}</label>`)}
          </div>
          <div class="controls">
            <div class="seg two" role="group" aria-label="Hours or closed">
              <button data-ch-kind="hours" aria-pressed=${a.kind === 'hours' ? 'true' : 'false'} @click=${() => { a.kind = 'hours'; a.error = null; draw(); }}>Hours</button>
              <button data-ch-kind="closed" aria-pressed=${a.kind === 'closed' ? 'true' : 'false'} @click=${() => { a.kind = 'closed'; a.error = null; draw(); }}>Closed</button>
            </div>
            ${a.kind === 'hours' ? html`<label class="field">Start<input type="time" name="chStart" .value=${a.start} @input=${setA('start')}></label>
              <label class="field">End<input type="time" name="chEnd" .value=${a.end} @input=${setA('end')}></label>` : nothing}
            <label class="field grow">Note (optional)<input name="chNote" placeholder="e.g. Long shift for the Gear launch" .value=${a.note} @input=${setA('note')}></label>
          </div>
          ${a.error ? html`<p class="form-error" role="alert" data-change-error>${a.error}</p>` : nothing}
          <div><button class="btn small primary" data-add-change @click=${addChange}>Add</button></div>
        </div>` : nothing}
      </div>
    </div>
  </section>`;
}

/**
 * Machine down time: each machine's state now, planned down time and past down time; the admin marks a
 * machine down now or plans a down window, ends it when the machine is back, and removes mistakes.
 */
function downtimePanel(ctx, now, focusForm = false) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const v = ui.cal;
  // The lead plans, changes and removes down time; since 1.4.0 a team member (under their name) marks a machine down
  // now and ends it, as they are usually the first to see a breakdown.
  const admin = app.role === 'admin';
  const runs = canRunQueue({ role: app.role, me: state.me.userId });
  const list = state.downtime || [];
  const d = v.down;
  if (!admin && d) d.kind = 'now'; // a team member only marks a machine down now
  const setD = (k) => (e) => { d[k] = e.target.value; d.error = null; draw(); };
  const add = () => {
    const entry = d.kind === 'now'
      ? { kind: 'now', machine: d.machine, to: fromLocalInput(d.back), reason: d.reason, note: d.note }
      : { kind: 'planned', machine: d.machine, from: fromLocalInput(d.from), to: fromLocalInput(d.to), reason: d.reason, note: d.note };
    if (d.kind === 'now' && d.back && !entry.to) { d.error = 'The back time is not a real time.'; draw(); return; }
    const problem = downProblem(entry, list, new Date());
    if (problem) { d.error = problem; draw(); return; }
    v.down = newDown(d.machine);
    const saving = app.addDowntime(entry);
    run(saving);
    // Saved: say so where the form was, instead of showing an empty form again (A6).
    Promise.resolve(saving).then(() => {
      v.added = { machine: entry.machine, kind: entry.kind };
      draw();
      setTimeout(() => { const el = document.querySelector('[data-down-added]'); if (el) el.scrollIntoView({ block: 'nearest' }); }, 0);
    }, () => {});
  };
  const backToBoard = () => { closeLabSetup(ui); if (admin) ui.tab = 'board'; else ui.teamCal = false; draw(); };
  const confirmRemove = (e) => (v.confirmDown === e.id
    ? html`<span class="confirm" role="alertdialog" aria-label="Remove this down time?" data-confirm-id=${`remove-down-${e.id}`} data-return-to=${`[data-remove-down="${e.id}"]`} data-confirm-remove-down>Remove this down time?
        <button class="btn small danger" data-confirm-remove-down-btn=${e.id} @click=${() => { v.confirmDown = null; run(app.removeDowntime(e.id)); }}>Remove</button>
        <button class="btn small" data-confirm-cancel @click=${() => { v.confirmDown = null; draw(); }}>Cancel</button></span>`
    : html`<button class="btn small" data-remove-down=${e.id} @click=${() => { v.confirmDown = e.id; draw(); }}>Remove</button>`);
  const backEditor = (e) => {
    const b = v.backEdit;
    const save = () => {
      const to = b.value ? fromLocalInput(b.value) : null;
      if (b.value && (!to || Date.parse(to) <= Date.now())) { b.error = 'The back time must be later than now.'; draw(); return; }
      v.backEdit = null;
      run(app.setDowntimeBack(e.id, to));
    };
    return html`<span class="controls" data-back-edit>
      <label class="field">Back at (blank = not known)<input type="datetime-local" name="downBackEdit" .value=${b.value} @input=${(ev) => { b.value = ev.target.value; b.error = null; draw(); }}></label>
      <button class="btn small primary" data-save-back @click=${save}>Save</button>
      <button class="btn small" @click=${() => { v.backEdit = null; draw(); }}>Cancel</button>
      ${b.error ? html`<span class="form-error" role="alert">${b.error}</span>` : nothing}</span>`;
  };
  return html`<section class="block ls-sec" data-downtime>
    <div class="bh"><h3>Machine down time <span class="q" tabindex="0" role="note" aria-label="About down time">?<span class="tip" role="tooltip">While a machine is down the forecast skips that time. Down with no back time: its finish times are unknown until someone ends the down time.</span></span></h3>${admin ? nothing : html`<span class="right status-note">${runs ? 'Planning down time, back times and removing a mistake: ask the lab lead' : 'Set by the admin'}</span>`}</div>
    <div class="down-grid">${MACHINES.map((m) => {
      const cur = downNow(list, m, now);
      const ahead = downAhead(list, m, now);
      const past = downPast(list, m, now);
      return html`<div class="down-machine" data-down-machine=${m}>
        <h4>${m}${cur ? nothing : html`<span class="up-word" data-up-now>Running normally</span>`}</h4>
        ${cur ? html`<div class="list-row" data-down-current=${cur.id}>
            <span class="grow">${downLine(cur, now, 'down-word')}<span class="status-note">since ${whenFrom(cur.from, now)}${cur.by ? ` · ${nameOf(state, cur.by)}` : ''}</span></span>
            ${runs ? html`<span class="controls">
              <button class="btn small primary" data-end-down=${cur.id} @click=${() => run(app.endDowntime(cur.id))}>Back up — end down time</button>
              ${!admin ? nothing : v.backEdit && v.backEdit.id === cur.id ? backEditor(cur) : html`<button class="btn small" data-change-back=${cur.id} @click=${() => { v.backEdit = { id: cur.id, value: toLocalInput(cur.to), error: null }; draw(); }}>${cur.to ? 'Change back time' : 'Set back time'}</button>`}
              ${admin ? confirmRemove(cur) : nothing}</span>` : nothing}
          </div>` : nothing}
        ${ahead.map((e) => html`<div class="list-row" data-down-planned=${e.id}><span class="grow">${plannedText(e, now)}${e.note && e.reason !== 'Other' ? ` · ${e.note}` : ''}</span>${admin ? confirmRemove(e) : nothing}</div>`)}
        <details class="down-past" data-down-past=${m}><summary>Past down time (${past.length})</summary>
          ${past.length ? html`<ul class="activity">${past.slice(0, 20).map((e) => html`<li data-down-past-row=${e.id}>${pastText(e)} · ${e.reason}${e.note ? ` · ${e.note}` : ''}</li>`)}</ul>` : html`<p class="empty">None yet.</p>`}
        </details>
      </div>`;
    })}</div>
    ${runs && v.added ? html`<div class="hours-add down-added" role="status" data-down-added>
      <p><strong>${v.added.kind === 'now' ? `${v.added.machine} is marked down.` : `Down time planned for ${v.added.machine}.`}</strong>
        ${v.added.kind === 'now' ? ' Its column on the board says so, with End down time.' : ''}</p>
      ${v.returnTo === 'board' ? html`<div class="controls"><button class="btn small primary" data-back-to-board @click=${backToBoard}>Back to board</button>
        <button class="btn small ghost" data-down-another @click=${() => { v.added = null; v.returnTo = null; draw(); }}>Mark another down…</button></div>` : nothing}
    </div>` : nothing}
    ${runs && !(v.added && v.returnTo === 'board') ? html`<div class="hours-add" data-down-form>
      <h4 class="sub-h">Mark a machine down</h4>
      <div class="controls">
        <label class="field">Machine<select name="downMachine" ?data-autofocus=${focusForm} .value=${d.machine} @change=${setD('machine')}>
          ${MACHINES.map((m) => html`<option value=${m} ?selected=${m === d.machine}>${m}</option>`)}</select></label>
        ${admin ? html`<div class="seg two" role="group" aria-label="Down now or planned">
          <button data-down-kind="now" aria-pressed=${d.kind === 'now' ? 'true' : 'false'} @click=${() => { d.kind = 'now'; d.error = null; draw(); }}>Down now</button>
          <button data-down-kind="planned" aria-pressed=${d.kind === 'planned' ? 'true' : 'false'} @click=${() => { d.kind = 'planned'; d.error = null; draw(); }}>Planned ahead</button>
        </div>` : nothing}
        <label class="field">Reason<select name="downReason" .value=${d.reason} @change=${setD('reason')}>
          ${DOWN_REASONS.map((r) => html`<option value=${r} ?selected=${r === d.reason}>${r}</option>`)}</select></label>
      </div>
      <div class="controls">
        ${d.kind === 'now'
          ? html`<label class="field">Back at (optional)<input type="datetime-local" name="downBack" .value=${d.back} @input=${setD('back')}></label>`
          : html`<label class="field">From<input type="datetime-local" name="downFrom" .value=${d.from} @input=${setD('from')}></label>
            <label class="field">Back at<input type="datetime-local" name="downTo" .value=${d.to} @input=${setD('to')}></label>`}
        <label class="field grow">Note${d.reason === 'Other' ? '' : ' (optional)'}<input name="downNote" placeholder="e.g. Annual calibration by the service engineer" .value=${d.note} @input=${setD('note')}></label>
      </div>
      ${d.error ? html`<p class="form-error" role="alert" data-down-error>${d.error}</p>` : nothing}
      <div><button class="btn small primary" data-add-down @click=${add}>${d.kind === 'now' ? `Mark ${d.machine} down now` : 'Add planned down time'}</button></div>
    </div>` : nothing}
  </section>`;
}

/** "8:05 am" today, or "Tue 1 Dec, 8:05 am". */
function whenFrom(iso, now) {
  const dt = new Date(iso);
  return fmtIsoDate(dt) === fmtIsoDate(now) ? fmtTime(dt) : fmtWhen(dt);
}
