// Admin → Stats: per machine and per week, how much was measured, how long work waited, how close the
// estimates were and how much down time there was; the Task List too. Numbers come from src/core/stats.js.
import { html, svg, nothing } from 'lit-html';
import { MACHINES } from '../core/constants.js';
import { fmtIsoDate } from '../core/format.js';
import { labStats, csvForStats, periodRange, STAT_RANGES, CLOSE_PCT, hoursNum, pctText, shareText, spanText, axisLabelIndexes } from '../core/stats.js';
import { historyRecords } from '../app/app.js';
import { ico } from './icons.js';

const WIDTH = 640;
const HEIGHT = 200;
const PAD = { l: 48, r: 12, t: 14, b: 30 };

/** Nice round top for an axis: 0..max -> 1, 2, 5, 10, 20, 50 … */
function niceMax(max) {
  if (!(max > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 5, 10]) if (max <= m * p) return m * p;
  return 10 * p;
}
const fmtAxis = (v) => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));

/**
 * A small chart in inline SVG: bars for `bars`, an optional line for `line` (null values leave a gap).
 * The picture is described in its aria-label; the same numbers are in the table below it.
 */
function chart({ id, title, labels, bars = null, line = null, max = null, unit = '', barName = '', lineName = '', describe, w: W = WIDTH, h: H = HEIGHT }) {
  const vals = [...(bars ? bars.values : []), ...(line ? line.values.filter((v) => v !== null) : [])];
  const top = max ?? niceMax(Math.max(0, ...vals));
  const n = labels.length;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / n;
  const y = (v) => PAD.t + ih - (Math.max(0, Math.min(v, top)) / top) * ih;
  const xMid = (i) => PAD.l + step * i + step / 2;
  const shown = axisLabelIndexes(n, step);
  const ticks = [0, top / 2, top];
  let path = '';
  if (line) {
    let pen = false;
    line.values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      path += `${pen ? 'L' : 'M'}${xMid(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    });
  }
  return html`<figure class="chart" data-chart=${id}>
    <figcaption><strong>${title}</strong>
      ${bars && line ? html`<span class="chart-key"><span class="key-bar ${bars.cls}"></span>${barName}<span class="key-line ${line.cls}"></span>${lineName}</span>` : nothing}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label=${describe} class="chart-svg">
      ${ticks.map((t) => svg`<line class="grid" x1=${PAD.l} x2=${W - PAD.r} y1=${y(t)} y2=${y(t)}></line>
        <text class="axis" x=${PAD.l - 6} y=${y(t) + 4} text-anchor="end">${fmtAxis(t)}${unit}</text>`)}
      ${bars ? bars.values.map((v, i) => svg`<rect class="bar ${bars.cls}" x=${PAD.l + step * i + step * 0.18} width=${step * 0.64}
        y=${y(v)} height=${Math.max(0, PAD.t + ih - y(v))}><title>${labels[i]}: ${bars.fmt ? bars.fmt(v) : v}</title></rect>`) : nothing}
      ${line && path ? svg`<path class="line ${line.cls}" d=${path}></path>` : nothing}
      ${line ? line.values.map((v, i) => (v === null ? nothing : svg`<circle class="dot ${line.cls}" cx=${xMid(i)} cy=${y(v)} r="3.5"><title>${labels[i]}: ${line.fmt ? line.fmt(v) : v}</title></circle>`)) : nothing}
      ${labels.map((l, i) => (shown.has(i) ? svg`<text class="axis" data-week-label x=${xMid(i)} y=${H - 10} text-anchor="middle">${l}</text>` : nothing))}
    </svg></figure>`;
}

const listOf = (labels, values, fmt) => labels.map((l, i) => `${l}: ${fmt(values[i])}`).join('; ');

/** The Stats tab. */
export function statsView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const f = (ui.stats ||= { weeks: 12, machine: '', period: '', from: '', to: '' });
  const now = new Date();
  // A calendar month or chosen dates (n3 L3) instead of the last N weeks; custom dates not filled in yet fall back to the weeks.
  const range = f.period ? periodRange(f.period, now, f.from, f.to) : null;
  const s = labStats({ records: historyRecords(state), downtime: state.downtime || [], hours: state.hours, now, weeks: f.weeks, range });
  const periodValue = f.period || String(f.weeks);
  const setPeriod = (v) => { if (/^\d+$/.test(v)) { f.weeks = Number(v); f.period = ''; } else f.period = v; draw(); };
  const fileTag = range ? (f.period === 'custom' ? `${f.from}-to-${f.to}` : fmtIsoDate(range.from).slice(0, 7)) : `${f.weeks}-weeks`;
  const pick = f.machine ? s.machines[f.machine] : s.all;
  const name = f.machine || 'All machines';
  const t = pick.total;
  const labels = s.weeks.map((w) => w.label);
  const rows = pick.byWeek;
  const exportCsv = () => run(ctx.saveFile({ defaultName: `lab-stats-${fileTag}-${fmtIsoDate(now)}.csv`, data: csvForStats(s) }));
  const hoursFmt = (v) => `${hoursNum(v)} h`;
  const within = rows.map((r) => (r.withinShare === null ? null : Math.round(r.withinShare * 100)));
  const tl = s.taskList;
  const more = Boolean(f.details);
  const how = Boolean(f.how);
  const field = (label, control) => html`<label class="fb-field"><span>${label}</span>${control}</label>`;
  const kpi = (key, label, value, extra = nothing) => html`<div class="kpi" data-stat=${key}><span>${label}</span><strong>${value}</strong>${extra}</div>`;
  return html`<section class="panel stats-page" data-stats>
    <div class="screen-head"><div><h2>Lab stats</h2>
      <p class="screen-sub" data-stats-period>${range ? `${range.label}: finished work by the week it was finished (weeks start on Monday; the first and last week are cut to the period).` : 'Finished work by the week it was finished (weeks start on Monday). This week so far is included.'}</p></div>
      <div class="screen-acts">
        <div class="filter-bar" role="group" aria-label="Period and machine">
          ${field('Period', html`<select name="statsWeeks" @change=${(e) => setPeriod(e.target.value)}>
            ${STAT_RANGES.map((n) => html`<option value=${n} ?selected=${String(n) === periodValue}>Last ${n} weeks</option>`)}
            <option value="this-month" ?selected=${periodValue === 'this-month'}>This month</option>
            <option value="last-month" ?selected=${periodValue === 'last-month'}>Last month</option>
            <option value="custom" ?selected=${periodValue === 'custom'}>Choose dates…</option></select>`)}
          ${f.period === 'custom' ? html`${field('From', html`<input type="date" name="statsFrom" .value=${f.from} @change=${(e) => { f.from = e.target.value; draw(); }}>`)}
            ${field('To', html`<input type="date" name="statsTo" .value=${f.to} @change=${(e) => { f.to = e.target.value; draw(); }}>`)}` : nothing}
          ${field('Machine', html`<select name="statsMachine" @change=${(e) => { f.machine = e.target.value; draw(); }}>
            <option value="" ?selected=${!f.machine}>All machines</option>${MACHINES.map((m) => html`<option value=${m} ?selected=${m === f.machine}>${m}</option>`)}</select>`)}
        </div>
        <button class="btn" data-export-stats @click=${exportCsv}>${ico('download')} Export CSV</button></div>
    </div>
    ${f.period === 'custom' && !range ? html`<p class="status-note" data-stats-range-note>Pick the first and last day; until then the last ${f.weeks} weeks are shown.</p>` : nothing}
    <div class="stats-summary">
      <div class="kpis" data-stats-totals>
        ${kpi('jobs', html`Jobs completed <span class="period-label" data-stats-kpi-period>· ${range ? range.label : `last ${f.weeks} weeks`}</span>`, t.jobs)}
        ${kpi('parts', 'Parts measured', t.parts)}
        ${kpi('hours', 'Measured hours', `${hoursNum(t.hours) || '0'} h`)}
        ${kpi('wait', 'Average wait, added to started', spanText(t.avgWaitH))}
        ${kpi('within', html`Within ±${CLOSE_PCT}% of the estimate*`, t.compared ? shareText(t.withinShare) : '—')}
        ${kpi('down-lab', 'Down time in lab working hours', `${hoursNum(t.downLabHours) || '0'} h`)}
      </div>
      ${chart({
        id: 'jobs', title: `Jobs completed per week · ${name}`, labels, bars: { values: rows.map((r) => r.jobs), cls: 'c-accent' }, w: 1000, h: 250,
        describe: `Bar chart of jobs completed per week, ${name}. ${listOf(labels, rows.map((r) => r.jobs), String)}.`,
      })}
    </div>
    <div><button class="disclose" data-stats-details aria-expanded=${more ? 'true' : 'false'} aria-controls="stats-details" @click=${() => { f.details = !more; draw(); }}>
      <span class="chev" aria-hidden="true">${ico('chev', 14)}</span>${more ? 'Hide details' : 'Show details'}<span class="disclose-sub">more numbers, two charts, by machine, week by week and the Task List</span></button></div>
    <div class="stats-details" id="stats-details" ?hidden=${!more}>
    <div class="kpis small">
      ${kpi('flow', 'Average time, added to finished', spanText(t.avgFlowH))}
      ${kpi('accuracy', html`Estimates: median difference* <small data-plus-means>(+ = took longer than estimated)</small>`, t.compared ? pctText(t.medianPct) : '—')}
      ${kpi('down', html`Down time, clock hours <small>(nights and weekends included)</small>`, `${hoursNum(t.downHours) || '0'} h`)}
    </div>
    <div class="charts">
      ${chart({
        id: 'hours', title: `Measured hours and down time per week · ${name}`, labels, unit: ' h', barName: 'Measured', lineName: 'Down time (lab working hours)',
        bars: { values: rows.map((r) => r.hours), cls: 'c-accent', fmt: hoursFmt }, line: { values: rows.map((r) => r.downLabHours), cls: 'c-bad', fmt: hoursFmt },
        describe: `Bars: measured hours per week; line: down time per week in lab working hours, ${name}. ${labels.map((l, i) => `${l}: ${hoursNum(rows[i].hours)} h measured, ${hoursNum(rows[i].downLabHours)} h down in working hours`).join('; ')}.`,
      })}
      ${chart({
        id: 'accuracy', title: `Share of jobs within ±${CLOSE_PCT}% of the estimate · ${name}*`, labels, unit: '%', max: 100,
        line: { values: within, cls: 'c-good', fmt: (v) => `${v}%` },
        describe: `Line chart of the share of jobs finished within ${CLOSE_PCT} percent of the estimate per week, ${name}. ${listOf(labels, within, (v) => (v === null ? 'no jobs to compare' : `${v}%`))}.`,
      })}
    </div>

    <h3>By machine · last ${f.weeks} weeks</h3>
    <div class="table-wrap"><table class="table stats-table" data-stats-machines>
      <thead><tr><th>Machine</th><th>Jobs completed</th><th>Parts measured</th><th>Measured hours</th><th>Average wait, added to started</th>
        <th>Average time, added to finished</th><th>Estimates compared*</th><th title="+ = took longer than estimated">Median difference* (+ = longer)</th><th>Within ±${CLOSE_PCT}%*</th><th>Down time, lab hours</th><th>Down time, clock hours</th></tr></thead>
      <tbody>${[...MACHINES.map((m) => [m, s.machines[m].total]), ['All machines', s.all.total]].map(([m, r]) => html`<tr data-stats-row=${m} class=${m === 'All machines' ? 'total' : ''}>
        <th scope="row">${m}</th><td>${r.jobs}</td><td>${r.parts}</td><td>${hoursNum(r.hours) || '0'} h</td><td>${spanText(r.avgWaitH)}</td><td>${spanText(r.avgFlowH)}</td>
        <td>${r.compared}</td><td>${r.compared ? pctText(r.medianPct) : '—'}</td><td>${r.compared ? shareText(r.withinShare) : '—'}</td><td data-down-lab>${hoursNum(r.downLabHours) || '0'} h</td><td>${hoursNum(r.downHours) || '0'} h</td></tr>`)}</tbody>
    </table></div>

    <h3>Week by week · ${name}</h3>
    <div class="table-wrap"><table class="table stats-table" data-stats-weeks>
      <thead><tr><th>Week starting</th><th>Jobs completed</th><th>Parts measured</th><th>Measured hours</th><th>Average wait, added to started</th>
        <th>Average time, added to finished</th><th>Estimates compared*</th><th title="+ = took longer than estimated">Median difference* (+ = longer)</th><th>Within ±${CLOSE_PCT}%*</th><th>Down time, lab hours</th><th>Down time, clock hours</th></tr></thead>
      <tbody>${s.weeks.map((w, i) => { const r = rows[i]; return html`<tr data-stats-week=${w.id}>
        <th scope="row">${w.label}</th><td>${r.jobs}</td><td>${r.parts}</td><td>${hoursNum(r.hours) || '0'} h</td><td>${spanText(r.avgWaitH)}</td><td>${spanText(r.avgFlowH)}</td>
        <td>${r.compared}</td><td>${r.compared ? pctText(r.medianPct) : '—'}</td><td>${r.compared ? shareText(r.withinShare) : '—'}</td><td data-down-lab>${hoursNum(r.downLabHours) || '0'} h</td><td>${hoursNum(r.downHours) || '0'} h</td></tr>`; })}</tbody>
    </table></div>

    <h3>Task List · last ${f.weeks} weeks</h3>
    <div class="kpis small" data-stats-tasklist>
      <div class="kpi"><span>Items completed</span><strong>${tl.total.done}</strong></div>
      <div class="kpi"><span>Overdue when completed</span><strong>${tl.total.overdue}${tl.total.withDue ? html` <small>of ${tl.total.withDue} with a due date</small>` : nothing}</strong></div>
      <div class="kpi"><span>Average days late (overdue items)</span><strong>${tl.total.avgDaysLate === null ? '—' : `${hoursNum(tl.total.avgDaysLate)} days`}</strong></div>
    </div>
    <div class="table-wrap"><table class="table stats-table narrow" data-stats-tl-weeks>
      <thead><tr><th>Week starting</th><th>Items completed</th><th>With a due date</th><th>Overdue when completed</th><th>Average days late</th></tr></thead>
      <tbody>${s.weeks.map((w, i) => { const r = tl.byWeek[i]; return html`<tr>
        <th scope="row">${w.label}</th><td>${r.done}</td><td>${r.withDue}</td><td>${r.overdue}</td><td>${r.avgDaysLate === null ? '—' : hoursNum(r.avgDaysLate)}</td></tr>`; })}</tbody>
    </table></div>

    </div>
    <div class="stats-how"><button class="disclose" data-stats-how aria-expanded=${how ? 'true' : 'false'} aria-controls="stats-how" @click=${() => { f.how = !how; draw(); }}>
      <span class="chev" aria-hidden="true">${ico('chev', 14)}</span>How these are worked out</button>
    <p class="status-note stats-foot" id="stats-how" ?hidden=${!how} data-stats-footnote>* Estimate accuracy compares the estimate with the time actually spent In progress.
      In the median difference + means the job took longer than estimated (+10% = 10% longer) and − means it was quicker.
      Jobs marked "Left out of estimates" in History (${s.excluded} in this period) and jobs that never ran are left out of it, but they are still counted in jobs completed, parts and hours.
      Jobs flagged "Check this one — not counted" in History (time worked more than 3× the estimate, often a job left In progress) are also left out of measured hours until the admin counts them.
      Time worked counts only each machine's lab working hours (Lab hours under the Calendar View), unless the machine is set to run unattended.
      Waits and times from added to finished are clock time (nights and weekends included); jobs finished before this version of the app have no start time and are left out of the wait.
      Down time comes from the machine down time list, up to now: the chart and "lab hours" count only the lab's working hours (Lab hours under the Calendar View),
      "clock hours" count the whole time (a breakdown over a night counts the night too).</p></div>
  </section>`;
}
