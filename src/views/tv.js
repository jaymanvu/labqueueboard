import { html, nothing } from 'lit-html';
import { MACHINES, STATUS_LABEL, TASK_LIST } from '../core/constants.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { orderQueue } from '../core/tasks.js';
import { estimateFn } from '../app/app.js';
import { connectionBanner, notUpdatingSince } from './banner.js';
import { liveTasks, nameOf, hours, titleOf, reasonText, since, todayIso, queueCounts, plural } from './shared.js';
import { dueState } from '../core/cards.js';

const DATE_FMT = { weekday: 'short', day: 'numeric', month: 'short' };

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

function card(state, t, est, today) {
  const at = since(t);
  const note = t.status === 'paused' && at ? ` · Paused since ${fmtClock(new Date(at))}` : '';
  return html`<div class="tv-card ${t.status}" data-card=${t.id}>
    <div class="tv-card-top"><span class="tv-chips"><span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>${dueChip(state, t, today)}</span><span class="tv-who">${nameOf(state, t.assignee)}</span></div>
    <div class="tv-card-mid"><span class="tv-title">${titleOf(state, t)}</span><span class="tv-est">${fmtMinutes(est(t))}</span></div>
    <div class="tv-sub">${t.parts} parts · ${reasonText(t)}${note}</div>
  </div>`;
}

function row(state, t, i, est, today) {
  return html`<div class="tv-row" data-row=${t.id} data-min=${est(t) || 0}>
    <div class="tv-pos">${i + 1}</div>
    <div class="tv-row-main">
      <div class="tv-row-title"><span class="tv-row-name">${titleOf(state, t)}</span>${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}${dueChip(state, t, today)}</div>
      <div class="tv-sub">${t.parts} parts · ${reasonText(t)}</div>
    </div>
    <div class="tv-row-side"><span class="tv-est">${fmtMinutes(est(t))}</span><span class="tv-sub ${t.assignee ? '' : 'tv-open'}">${nameOf(state, t.assignee)}</span></div>
  </div>`;
}

/** Read-only board for the lab TV. */
export function tvView(state, { now, timedOut }) {
  const est = estimateFn(state);
  const live = liveTasks(state);
  const today = todayIso();
  let total = 0;
  let count = 0;
  const cols = MACHINES.map((m) => {
    const q = orderQueue(live, m);
    const mins = q.reduce((s, t) => s + (est(t) || 0), 0);
    total += mins;
    count += q.length;
    const active = q.filter((t) => t.status !== 'waiting');
    const waiting = q.filter((t) => t.status === 'waiting');
    return html`<section class="tv-col" data-col=${m}>
      <div class="tv-col-head">
        <h2>${m}</h2>
        <div><div class="tv-hours" data-hours>${hours(mins)}</div><div class="tv-count" data-counts>${queueCounts(q)}</div></div>
      </div>
      ${active.map((t) => card(state, t, est, today))}
      ${waiting.length ? html`<div class="tv-label">Up next</div>` : nothing}
      ${waiting.map((t, i) => row(state, t, i, est, today))}
      ${q.length ? nothing : html`<div class="tv-empty">Nothing queued</div>`}
      <div class="tv-more" data-more hidden></div>
    </section>`;
  });
  // Overdue machine jobs are tagged on their cards; Task List items aren't on the TV, so only their count shows.
  const isOverdue = (t) => dueState(t, today, state.completions) === 'overdue';
  const lateJobs = live.filter((t) => t.machine !== TASK_LIST && isOverdue(t)).length;
  const lateItems = live.filter((t) => t.machine === TASK_LIST && isOverdue(t)).length;
  const stale = notUpdatingSince(state, { timedOut });
  return html`<div class="tv ${stale ? 'stale' : ''}">
    ${connectionBanner(state, { timedOut })}
    <div class="tv-wrap">
      <header class="tv-head">
        <div><h1>Metrology queue</h1><div class="sub">Total backlog ${hours(total)} · ${count} tasks across 3 machines${lateJobs ? html` · <span class="tv-overdue" data-overdue-jobs>${plural(lateJobs, 'overdue job')}</span>` : ''}${lateItems ? html` · <span class="tv-overdue" data-overdue>${plural(lateItems, 'Task List item', 'Task List items')} overdue</span>` : ''}</div></div>
        <div><div class="tv-clock">${fmtClock(now)}</div><div class="sub">${now.toLocaleDateString('en-GB', DATE_FMT)} · ${stale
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

/** After render: hide rows that don't fit and say how many are hidden, and their hours. */
export function fitTvColumns(root) {
  for (const col of root.querySelectorAll('.tv-col')) {
    const rows = [...col.querySelectorAll('.tv-row')];
    const more = col.querySelector('[data-more]');
    rows.forEach((r) => { r.hidden = false; });
    more.hidden = true;
    if (col.scrollHeight <= col.clientHeight) continue;
    more.hidden = false;
    let hidden = 0;
    let mins = 0;
    for (let i = rows.length - 1; i >= 0 && col.scrollHeight > col.clientHeight; i--) {
      rows[i].hidden = true;
      hidden += 1;
      mins += Number(rows[i].getAttribute('data-min')) || 0;
      more.textContent = `+${hidden} more · ${hours(mins)}`;
    }
  }
}
