import { html, nothing } from 'lit-html';
import { MACHINES, TASK_LIST, STATUS_LABEL } from '../core/constants.js';
import { fmtIsoDate, fmtMinutes } from '../core/format.js';
import { isDone } from '../core/tasks.js';
import { dueState } from '../core/cards.js';
import {
  forecast, fmtWhen, fmtDay, fmtRange, machinesLabel, changeHoursLabel, changeProblem, weekProblem,
  WEEK_ORDER, DAY_NAMES, MONTH_NAMES, addDays, parseDate,
} from '../core/calendar.js';
import { estimateFn } from '../app/app.js';
import { nameOf, hours as hoursText, titleOf, todayIso } from './shared.js';

const MODES = [['all', 'All machines'], ...MACHINES.map((m) => [m, m])];
const ZOOMS = [['hours', 'Hours', 480], ['days', 'Days', 120], ['weeks', 'Weeks', 30]];
const HEAD_H = 56; // month + date rows
const LANE_H = 76;
const BIG_LANE_H = 132;
const MARK_H = 24;
const NORMAL_SPAN = { start: 480, end: 990 };
const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const newChange = () => ({ from: '', to: '', all: true, machines: [...MACHINES], kind: 'hours', start: '06:00', end: '22:00', note: '', error: null });

/** Calendar View: how far out the queued work reaches, per machine, in working hours; plus the lab hours. */
export function calendarView(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const v = (ui.cal ||= { mode: 'all', zoom: null, week: null, weekMsg: null, add: newChange() });
  const now = new Date();
  const f = forecast({ tasks: state.tasks, completions: state.completions, hours: state.hours, now, estimateOf: estimateFn(state) });
  if (!v.zoom) v.zoom = autoZoom(f);
  const machines = v.mode === 'all' ? MACHINES : [v.mode];
  const W = ZOOMS.find((z) => z[0] === v.zoom)[2];
  return html`<section class="panel cal" data-calendar data-cal-mode-now=${v.mode}>
      <div class="panel-head"><h2>Calendar View</h2>
        <div class="controls">
          <div class="seg cal-seg" role="group" aria-label="Show">${MODES.map(([k, label]) => html`<button data-cal-mode=${k} aria-pressed=${v.mode === k ? 'true' : 'false'} @click=${() => { v.mode = k; draw(); }}>${label}</button>`)}</div>
          <div class="seg cal-seg" role="group" aria-label="Zoom">${ZOOMS.map(([k, label]) => html`<button data-cal-zoom=${k} aria-pressed=${v.zoom === k ? 'true' : 'false'} @click=${() => { v.zoom = k; draw(); }}>${label}</button>`)}</div>
        </div></div>
      <p class="status-note">When each machine's queue should be done, working through it in order from now in the lab's working hours (next 4 months). Click a block to open the task.</p>
      ${timeline(ctx, f, machines, W, now)}
      ${v.mode === 'all' ? nothing : machineTable(ctx, f, v.mode)}
    </section>
    ${labHoursPanel(ctx)}`;
}

/** First zoom: close enough to read the blocks of the longest queue (hours for a few days of work, weeks for months). */
function autoZoom(f) {
  const ends = MACHINES.map((m) => f.machines[m]).map((fm) => (fm.beyond ? f.end : fm.bookedUntil)).filter(Boolean);
  if (!ends.length) return 'days';
  const days = (Math.max(...ends.map((d) => d.getTime())) - parseDate(f.start).getTime()) / 86400000;
  return days < 3 ? 'hours' : days < 21 ? 'days' : 'weeks';
}

/** Position on the timeline of a moment: its day column, and the share of that day's shown span. */
function xMapper(f, W) {
  const index = new Map(f.days.map((d, i) => [d.date, i]));
  return (when) => {
    const date = fmtIsoDate(when);
    const i = index.get(date);
    if (i === undefined) return when < f.days[0] ? 0 : f.days.length * W;
    const span = f.days[i].span || NORMAL_SPAN;
    const min = when.getHours() * 60 + when.getMinutes() + when.getSeconds() / 60;
    const share = Math.min(1, Math.max(0, (min - span.start) / (span.end - span.start)));
    return i * W + share * W;
  };
}

function laneSummary(fm) {
  const missing = fm.blocks.filter((b) => b.noEstimate).length;
  const until = !fm.blocks.length ? 'Nothing booked'
    : fm.beyond ? 'Booked past the next 4 months'
      : `Booked until ${fmtWhen(fm.bookedUntil)}`;
  return { until, work: `${hoursText(fm.totalMinutes)} of work`, missing };
}

function timeline(ctx, f, machines, W, now) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const big = machines.length === 1;
  const laneH = big ? BIG_LANE_H : LANE_H;
  const x = xMapper(f, W);
  const width = f.days.length * W;
  const open = (id) => { ui.card = { id }; draw(); };

  // Task List lane: open items as markers on their due dates (overdue ones on today, in red).
  const today = todayIso();
  const items = big ? [] : state.tasks.filter((t) => t.machine === TASK_LIST && !isDone(t, state.completions).done);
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
  const lanes = machines.map((m) => ({ m, h: laneH, fm: f.machines[m] }));
  const totalH = lanes.length * laneH + (big ? 0 : tlH);

  const dayCells = (open) => f.days.map((d, i) => (open(d) ? nothing : html`<div class="cal-off" style="left:${i * W}px;width:${W}px"></div>`));
  const block = (b, m) => {
    const t = b.task;
    const job = state.jobs.get(t.jobNumber);
    const cls = t.status === 'in_progress' ? 'in_progress' : t.status === 'paused' ? 'paused' : t.urgent ? 'urgent' : 'waiting';
    const tip = `${titleOf(state, t)} · ${nameOf(state, t.assignee)} · ${b.noEstimate ? 'no estimate' : fmtMinutes(b.minutes)}${b.beyond ? ' · past the next 4 months' : b.end ? ` · finishes ${fmtWhen(b.end)}` : ''}`;
    if (b.noEstimate) {
      const left = x(b.start);
      return html`<button class="cal-block noest" data-block=${b.id} data-no-estimate title=${tip} style="left:${left - 1}px;top:6px;height:${laneH - 12}px" @click=${() => open(b.id)}>?</button>`;
    }
    return b.segments.map((s, k) => {
      const left = x(s.start);
      const w = Math.max(4, x(s.end) - left);
      const label = k === 0 && w >= 30;
      return html`<button class="cal-block ${cls}${b.beyond ? ' beyond' : ''}" data-block=${b.id} data-machine=${m} title=${tip}
          style="left:${left}px;width:${w}px;top:6px;height:${laneH - 12}px" @click=${() => open(b.id)}>
        ${label ? html`<span class="cal-job">${t.jobNumber}${big && w >= 110 && job ? html` · ${job.partName}` : nothing}</span>${w >= 64 ? html`<span class="cal-who">${nameOf(state, t.assignee)}</span>` : nothing}` : nothing}
      </button>`;
    });
  };

  return html`<div class="cal-frame">
    <div class="cal-heads">
      <div class="cal-corner" style="height:${HEAD_H}px"></div>
      ${lanes.map(({ m, h, fm }) => {
        const s = laneSummary(fm);
        return html`<div class="cal-head" data-lane-head=${m} style="height:${h}px">
          <strong>${m}</strong>
          <span class="cal-until ${fm.beyond ? 'bad' : ''}" data-booked-until>${s.until}</span>
          <span class="status-note" data-work>${s.work}${s.missing ? html` · <span class="noest-note" data-missing>${s.missing} with no estimate</span>` : nothing}</span>
        </div>`;
      })}
      ${big ? nothing : html`<div class="cal-head" data-lane-head=${TASK_LIST} style="height:${tlH}px">
        <strong>${TASK_LIST}</strong>
        <span class="status-note" data-tl-summary>${items.length} open${noDue ? ` · ${noDue} without a due date` : ''}${later ? ` · ${later} due later` : ''}</span>
      </div>`}
    </div>
    <div class="cal-scroll" data-cal-scroll tabindex="0" aria-label="Timeline">
      <div class="cal-canvas" style="width:${width}px;height:${HEAD_H + totalH}px">
        <div class="cal-months">${months.map(({ d, i }) => html`<span class="cal-month" style="left:${i * W}px">${MONTH_NAMES[Number(d.date.slice(5, 7)) - 1]} ${d.date.slice(0, 4)}</span>`)}</div>
        <div class="cal-dates">${f.days.map((d, i) => {
          const notes = d.changes.map((c) => `${machinesLabel(c.machines)}: ${changeHoursLabel(c)}${c.note ? ` — ${c.note}` : ''}`).join('\n');
          return html`<div class="cal-date ${d.span ? '' : 'off'} ${d.changes.length ? 'changed' : ''} ${d.date === f.start ? 'today' : ''}" data-day=${d.date}
              ?data-changed=${d.changes.length > 0} title=${notes ? `${fmtDay(d.date)}\n${notes}` : fmtDay(d.date)} style="left:${i * W}px;width:${W}px">
            <span class="cal-dnum">${W >= 60 ? `${DAY_LETTER[d.dow]} ` : ''}${Number(d.date.slice(8))}</span>
            ${d.changes.length && W >= 60 ? html`<span class="cal-note" data-day-note>${d.changes.map((c) => c.note || changeHoursLabel(c)).join(' · ')}</span>` : nothing}
          </div>`;
        })}</div>
        ${lanes.map(({ m, h, fm }) => html`<div class="cal-lane" data-lane=${m} style="height:${h}px">
          ${dayCells((d) => d.open[m])}
          ${fm.blocks.map((b) => block(b, m))}
        </div>`)}
        ${big ? nothing : html`<div class="cal-lane tl" data-lane=${TASK_LIST} style="height:${tlH}px">
          ${dayCells((d) => d.span)}
          ${marks.map(({ t, i, row, state: ds }) => html`<button class="cal-mark ${ds || ''}" data-marker=${t.id} ?data-overdue=${ds === 'overdue'}
              title=${`${t.title} · ${nameOf(state, t.assignee)} · due ${fmtDay(t.dueDate)}${ds === 'overdue' ? ' (overdue)' : ''}`}
              style="left:${i * W + 2}px;width:${Math.max(W - 4, 14)}px;top:${6 + row * MARK_H}px" @click=${() => open(t.id)}>${W >= 60 ? t.title : ''}</button>`)}
        </div>`}
        <div class="cal-now" data-now style="left:${nowX}px;top:${HEAD_H - 6}px" title="Now"></div>
      </div>
    </div>
  </div>`;
}

/** One machine: every task in queue order with its expected start and finish. */
function machineTable(ctx, f, m) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const fm = f.machines[m];
  const horizon = fmtDay(addDays(f.start, f.days.length - 1));
  return html`<div class="table-wrap"><table class="table cal-table" data-cal-table>
    <thead><tr><th>#</th><th>Task</th><th>Assigned</th><th>Estimate</th><th>Expected start</th><th>Expected finish</th></tr></thead>
    <tbody>${fm.blocks.map((b, i) => {
      const t = b.task;
      return html`<tr data-cal-row=${t.id}>
        <td>${i + 1}</td>
        <td><button class="card-open" @click=${() => { ui.card = { id: t.id }; draw(); }}><strong>${titleOf(state, t)}</strong></button>
          ${t.status !== 'waiting' ? html` <span class="chip ${t.status}">${STATUS_LABEL[t.status]}</span>` : t.urgent ? html` <span class="chip urgent">Urgent</span>` : nothing}</td>
        <td class=${t.assignee ? '' : 'muted'}>${nameOf(state, t.assignee)}</td>
        <td>${b.noEstimate ? html`<span class="noest-note" data-no-estimate>no estimate</span>` : html`${fmtMinutes(b.estimate)}${t.status === 'in_progress' ? html` <span class="status-note">(${fmtMinutes(b.minutes)} left)</span>` : nothing}`}</td>
        <td data-start>${b.start < f.end ? fmtWhen(b.start) : `after ${horizon}`}</td>
        <td data-finish>${b.beyond ? `after ${horizon}` : b.noEstimate ? '—' : fmtWhen(b.end)}</td>
      </tr>`;
    })}</tbody></table>
    ${fm.blocks.length ? nothing : html`<p class="empty">Nothing queued on the ${m}.</p>`}</div>`;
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
  const dayText = (h) => (h ? `${h.start}–${h.end}` : 'Off');

  const week = admin ? (v.week ||= structuredClone(state.hours.week)) : state.hours.week;
  const setDay = (d, patch) => { week[d] = { ...(week[d] || { start: '08:00', end: '16:30' }), ...patch }; v.weekMsg = null; draw(); };
  const saveWeek = () => {
    const problem = weekProblem(week);
    if (problem) { v.weekMsg = { bad: true, text: problem }; draw(); return; }
    v.weekMsg = null;
    run(app.setWeekHours(week).then(() => { v.week = null; v.weekMsg = { bad: false, text: 'Weekly hours saved.' }; draw(); }));
  };
  const a = v.add;
  const setA = (k) => (e) => { a[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; a.error = null; draw(); };
  const toggleMachine = (m) => (e) => {
    a.machines = e.target.checked ? [...new Set([...a.machines, m])] : a.machines.filter((x) => x !== m);
    a.all = a.machines.length === MACHINES.length;
    a.error = null; draw();
  };
  const addChange = () => {
    const c = { from: a.from, to: a.to || a.from, machines: a.all ? [] : a.machines, start: a.start, end: a.end, closed: a.kind === 'closed', note: a.note };
    const problem = !a.all && !a.machines.length ? 'Pick which machines this is for.' : changeProblem(c);
    if (problem) { a.error = problem; draw(); return; }
    v.add = newChange();
    run(app.addHoursChange(c));
  };

  return html`<section class="panel" data-lab-hours>
    <div class="panel-head"><h2>Lab hours</h2>${admin ? nothing : html`<span class="status-note">Set by the admin</span>`}</div>
    <div class="hours-grid">
      <div class="hours-week" data-week>
        <h3>Normal weekly hours</h3>
        ${admin ? html`
          ${WEEK_ORDER.map((d) => html`<div class="hours-row" data-week-day=${d}>
            <label class="check"><input type="checkbox" data-week-open=${d} .checked=${Boolean(week[d])} @change=${(e) => { if (e.target.checked) setDay(d, {}); else { week[d] = null; v.weekMsg = null; draw(); } }}> ${DAY_NAMES[d]}</label>
            ${week[d] ? html`<input type="time" name=${`start${d}`} aria-label=${`${DAY_NAMES[d]} start`} .value=${week[d].start} @input=${(e) => setDay(d, { start: e.target.value })}>
              <span>to</span><input type="time" name=${`end${d}`} aria-label=${`${DAY_NAMES[d]} end`} .value=${week[d].end} @input=${(e) => setDay(d, { end: e.target.value })}>` : html`<span class="muted">Off</span>`}
          </div>`)}
          ${v.weekMsg ? html`<p class=${v.weekMsg.bad ? 'form-error' : 'status-note'} data-week-msg>${v.weekMsg.text}</p>` : nothing}
          <div><button class="btn small primary" data-save-week @click=${saveWeek}>Save weekly hours</button></div>`
        : html`<dl class="facts">${WEEK_ORDER.map((d) => html`<dt>${DAY_NAMES[d]}</dt><dd data-week-day=${d}>${dayText(week[d])}</dd>`)}</dl>`}
      </div>
      <div class="hours-changes">
        <h3>Schedule changes</h3>
        <p class="status-note">Longer shifts, closed days or a working Saturday. If two changes cover the same day and machine, the one added last counts.</p>
        <div class="list" data-changes>${changes.map((c) => html`<div class="list-row" data-change=${c.id}>
          <span class="grow"><strong>${fmtRange(c.from, c.to)}</strong> · ${machinesLabel(c.machines)} · <span class=${c.closed ? 'not-set' : ''}>${changeHoursLabel(c)}</span>${c.note ? html` · ${c.note}` : nothing}</span>
          ${admin ? html`<button class="btn small" data-remove-change=${c.id} @click=${() => run(app.removeHoursChange(c.id))}>Remove</button>` : nothing}
        </div>`)}</div>
        ${changes.length ? nothing : html`<p class="empty">No schedule changes coming up.</p>`}
        ${past ? html`<p class="status-note">${past} past change${past === 1 ? '' : 's'} not shown.</p>` : nothing}
        ${admin ? html`<div class="hours-add" data-add-change-form>
          <h3>Add a schedule change</h3>
          <div class="controls">
            <label class="field">From<input type="date" name="chFrom" .value=${a.from} @input=${setA('from')}></label>
            <label class="field">To (optional)<input type="date" name="chTo" .value=${a.to} @input=${setA('to')}></label>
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
