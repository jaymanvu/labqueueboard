import { html, nothing } from 'lit-html';
import { MACHINES, STATUS_LABEL } from '../core/constants.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { orderQueue } from '../core/tasks.js';
import { estimateFn } from '../app/app.js';
import { connectionBanner } from './banner.js';
import { liveTasks, nameOf, hours, titleOf, reasonText, since, todayIso } from './shared.js';
import { dueState } from '../core/cards.js';

const DATE_FMT = { weekday: 'short', day: 'numeric', month: 'short' };

function card(state, t, est) {
  const at = since(t);
  const note = t.status === 'paused' && at ? ` · Paused since ${fmtClock(new Date(at))}` : '';
  return html`<div class="tv-card ${t.status}" data-card=${t.id}>
    <div class="tv-card-top"><span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span><span class="tv-who">${nameOf(state, t.assignee)}</span></div>
    <div class="tv-card-mid"><span class="tv-title">${titleOf(state, t)}</span><span class="tv-est">${fmtMinutes(est(t))}</span></div>
    <div class="tv-sub">${t.parts} parts · ${reasonText(t)}${note}</div>
  </div>`;
}

function row(state, t, i, est) {
  return html`<div class="tv-row" data-row=${t.id}>
    <div class="tv-pos">${i + 1}</div>
    <div class="tv-row-main">
      <div class="tv-row-title">${titleOf(state, t)}${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
      <div class="tv-sub">${t.parts} parts · ${reasonText(t)}</div>
    </div>
    <div class="tv-row-side"><span class="tv-est">${fmtMinutes(est(t))}</span><span class="tv-sub ${t.assignee ? '' : 'tv-open'}">${nameOf(state, t.assignee)}</span></div>
  </div>`;
}

/** Read-only board for the lab TV. */
export function tvView(state, { now, timedOut }) {
  const est = estimateFn(state);
  const live = liveTasks(state);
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
        <div><div class="tv-hours" data-hours>${hours(mins)}</div><div class="tv-count">${active.length} running · ${waiting.length} waiting</div></div>
      </div>
      ${active.map((t) => card(state, t, est))}
      ${waiting.length ? html`<div class="tv-label">Up next</div>` : nothing}
      ${waiting.map((t, i) => row(state, t, i, est))}
      ${q.length ? nothing : html`<div class="tv-empty">Nothing queued</div>`}
      <div class="tv-more" data-more hidden></div>
    </section>`;
  });
  const today = todayIso();
  const overdue = live.filter((t) => dueState(t, today, state.completions) === 'overdue').length;
  return html`<div class="tv">
    ${connectionBanner(state, { timedOut })}
    <div class="tv-wrap">
      <header class="tv-head">
        <div><h1>Metrology queue</h1><div class="sub">Total backlog ${hours(total)} · ${count} tasks across 3 machines${overdue ? html` · <span class="tv-overdue" data-overdue>${overdue} overdue</span>` : ''}</div></div>
        <div><div class="tv-clock">${fmtClock(now)}</div><div class="sub">${now.toLocaleDateString('en-GB', DATE_FMT)} · updates live</div></div>
      </header>
      <div class="tv-cols">${cols}</div>
    </div>
  </div>`;
}

/** After render: hide rows that don't fit and say how many are hidden. */
export function fitTvColumns(root) {
  for (const col of root.querySelectorAll('.tv-col')) {
    const rows = [...col.querySelectorAll('.tv-row')];
    const more = col.querySelector('[data-more]');
    rows.forEach((r) => { r.hidden = false; });
    more.hidden = true;
    if (col.scrollHeight <= col.clientHeight) continue;
    more.hidden = false;
    let hidden = 0;
    for (let i = rows.length - 1; i >= 0 && col.scrollHeight > col.clientHeight; i--) {
      rows[i].hidden = true;
      hidden += 1;
      more.textContent = `+${hidden} more`;
    }
  }
}
