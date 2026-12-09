import { html, nothing } from 'lit-html';
import { MACHINES, OTHER_REASON, HISTORY_MIN } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { normalizeJobNumber, parseQuantity, groupFor, jobNeeds, timesFor } from '../core/jobs.js';
import { enteredMinutes, estimateFor, historyStats } from '../core/estimate.js';
import { closeIcon } from './icons.js';
import { historyRecords } from '../app/app.js';

const GROUP_LABEL = { atos: 'Atos', atosC: 'Atos C', cmm: 'CMM' };

export function newAddForm(state) {
  return {
    machine: 'Atos Q', job: '', qty: '', unit: 'parts', reason: state.reasons[0] || OTHER_REASON, reasonOther: '',
    assignee: '', override: '', partName: '', cavities: '', tpp: '', setup: '', touched: {}, tried: false, busy: false,
  };
}

const positive = (s) => s.trim() !== '' && Number.isFinite(Number(s)) && Number(s) > 0;
const wholePositive = (s) => /^\d+$/.test(s.trim()) && Number(s) > 0;

/** Everything the dialog shows, worked out from the form and the board state. */
export function deriveAddForm(state, f) {
  const jobNumber = normalizeJobNumber(f.job);
  const existing = jobNumber ? state.jobs.get(jobNumber) : undefined;
  const needs = jobNumber ? jobNeeds(existing, f.machine) : null;
  const group = groupFor(f.machine, existing || {});
  const enteredTimes = { minPerPart: Number(f.tpp), ...(f.setup.trim() !== '' ? { setupMin: Number(f.setup) } : {}) };
  let job = existing;
  if (needs === 'new') {
    const cav = wholePositive(f.cavities) ? Number(f.cavities) : null;
    job = { jobNumber, partName: f.partName.trim(), cavities: cav, partsPerShot: cav, estimateFrom: {}, [group]: enteredTimes };
  } else if (needs === 'missing-time') {
    job = { ...existing, [group]: enteredTimes };
  }
  const errors = [];
  if (!jobNumber) errors.push(['job', 'Enter a job number.']);
  if (needs === 'new') {
    if (!f.partName.trim()) errors.push(['partName', 'Enter the part name.']);
    if (!wholePositive(f.cavities)) errors.push(['cavities', 'Enter the number of cavities (a whole number).']);
  }
  if (needs === 'new' || needs === 'missing-time') {
    if (!positive(f.tpp)) errors.push(['tpp', 'Enter the minutes per part.']);
    if (f.setup.trim() !== '' && !(Number(f.setup) >= 0)) errors.push(['setup', 'Setup must be a number of minutes, or blank.']);
  }
  const q = parseQuantity(f.qty, f.unit, job ? job.partsPerShot : null);
  if (q.error) errors.push(['qty', q.error]);
  if (f.override.trim() !== '' && !wholePositive(f.override)) errors.push(['override', 'The override must be whole minutes.']);
  if (f.reason === OTHER_REASON && !f.reasonOther.trim()) errors.push(['reasonOther', 'Describe the reason.']);

  const parts = q.parts || 0;
  const stats = job && jobNumber ? historyStats(historyRecords(state), jobNumber, group, job) : { n: 0, ratio: null };
  const okTimes = job && timesFor(job, f.machine);
  const entered = okTimes && parts ? enteredMinutes(job, f.machine, parts) : null;
  const override = wholePositive(f.override) ? Number(f.override) : null;
  const est = okTimes && parts
    ? estimateFor({ machine: f.machine, parts, jobNumber, estimateOverrideMin: override }, job, stats)
    : { minutes: override, source: override ? 'override' : 'entered' };
  let math = 'Enter a job, its time per part and a quantity.';
  if (est.source === 'override' && est.minutes) math = 'Set by hand for this task only.';
  else if (est.source === 'history') math = `Entered ${fmtMinutes(entered)} × ${stats.ratio.toFixed(2)} (median of the last ${stats.n} tasks of this job on ${GROUP_LABEL[group]})`;
  else if (entered != null) {
    const t = timesFor(job, f.machine);
    math = `${t.setupMin ? `${t.setupMin} min setup + ` : ''}${parts} parts × ${t.minPerPart} min`;
  }
  const histLine = needs === 'ok' && entered != null
    ? (stats.n >= HISTORY_MIN
      ? `Entered ${fmtMinutes(entered)} · History ${fmtMinutes(Math.round(entered * stats.ratio))} (${stats.n} tasks) · using ${est.source === 'history' ? 'History' : 'Entered'}`
      : `History: ${stats.n} of ${HISTORY_MIN} tasks so far · using Entered`)
    : '';
  return { jobNumber, existing, needs, group, job, errors, parts, est, math, histLine };
}

/** The Add task dialog (admin). */
export function addTaskDialog(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const f = ui.add;
  const d = deriveAddForm(state, f);
  const set = (key) => (e) => { f[key] = e.target.value; f.touched[key] = true; draw(); };
  const shown = d.errors.find(([k]) => f.tried || f.touched[k]);
  const close = () => { ui.add = null; draw(); };
  const groupLabel = d.group === 'cmm' ? 'CMM' : d.group === 'atosC' ? 'Atos C' : 'Atos';
  const times = d.existing && timesFor(d.existing, f.machine);
  async function submit() {
    f.tried = true;
    if (d.errors.length) { draw(); return; }
    f.busy = true; draw();
    try {
      if (d.needs === 'new') await app.saveJob(d.job);
      else if (d.needs === 'missing-time') await app.updateJob(d.jobNumber, { [d.group]: d.job[d.group] });
      await app.addTask({
        machine: f.machine, jobNumber: d.jobNumber, parts: d.parts, reason: f.reason,
        reasonOther: f.reason === OTHER_REASON ? f.reasonOther.trim() : null, assignee: f.assignee || null,
        estimateOverrideMin: f.override.trim() ? Number(f.override) : null, job: d.job,
      });
      ui.add = null;
    } catch (e) {
      f.busy = false;
      f.saveError = `Couldn't save — ${e.code || e.message}. Try again.`;
    }
    draw();
  }
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="add-title" data-dialog="add" @keydown=${(e) => { if (e.key === 'Escape') close(); }}>
      <div class="top"><h2 id="add-title">Add task</h2><button class="icon-btn" aria-label="Close" data-cancel @click=${close}>${closeIcon}</button></div>
      <div class="big-field">Machine
        <div class="seg" role="group" aria-label="Machine">
          ${MACHINES.map((m) => html`<button type="button" data-pick-machine=${m} aria-pressed=${f.machine === m ? 'true' : 'false'} @click=${() => { f.machine = m; draw(); }}>${m}</button>`)}
        </div></div>
      <label class="big-field">Job number<input name="job" autocomplete="off" .value=${f.job} @input=${set('job')} placeholder="e.g. 2238"></label>

      ${d.needs === 'ok' ? html`<div class="note known" data-job-summary>
        <strong>${d.jobNumber} · ${d.existing.partName} · ${d.existing.cavities} cavities</strong>
        <span>${d.group === 'cmm' ? 'CMM' : d.group === 'atosC' ? 'Atos C' : 'Atos (Q and C)'}: ${times.minPerPart} min/part · setup ${times.setupMin ? `${times.setupMin} min` : 'blank (0)'}</span>
        ${d.histLine ? html`<span>${d.histLine}</span>` : nothing}</div>` : nothing}

      ${d.needs === 'missing-time' ? html`<div class="note missing" data-missing>
        <strong>Job ${d.jobNumber} (${d.existing.partName}) has no ${groupLabel} time yet</strong>
        <span>Enter it once and it is saved to the job for next time.</span>
        <div class="grid2">
          <label class="field">${groupLabel} min per part<input name="tpp" inputmode="decimal" placeholder="required" .value=${f.tpp} @input=${set('tpp')}></label>
          <label class="field">Setup min (optional)<input name="setup" inputmode="decimal" placeholder="blank = 0" .value=${f.setup} @input=${set('setup')}></label>
        </div></div>` : nothing}

      ${d.needs === 'new' ? html`<div class="note new" data-new-job>
        <strong>New job ${d.jobNumber} is not in the library yet</strong>
        <span>Enter its details and it is saved as a new job.</span>
        <div class="grid2">
          <label class="field">Part name<input name="partName" .value=${f.partName} @input=${set('partName')}></label>
          <label class="field">Cavities<input name="cavities" inputmode="numeric" .value=${f.cavities} @input=${set('cavities')}></label>
          <label class="field">${groupLabel} min per part<input name="tpp" inputmode="decimal" placeholder="required" .value=${f.tpp} @input=${set('tpp')}></label>
          <label class="field">Setup min (optional)<input name="setup" inputmode="decimal" placeholder="blank = 0" .value=${f.setup} @input=${set('setup')}></label>
        </div>
        <span>Parts per shot starts equal to cavities; change it on the job later for a blocked cavity.</span></div>` : nothing}

      <div class="big-field">Quantity
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <input name="qty" inputmode="numeric" aria-label="Quantity" style="flex:1;min-width:120px" .value=${f.qty} @input=${set('qty')}>
          <div class="seg two" role="group" aria-label="Quantity unit">
            ${['parts', 'shots'].map((u) => html`<button type="button" data-unit=${u} aria-pressed=${f.unit === u ? 'true' : 'false'} @click=${() => { f.unit = u; draw(); }}>${u === 'parts' ? 'Parts' : 'Shots'}</button>`)}
          </div></div>
        <span class="status-note" data-parts-line>${d.parts && f.unit === 'shots' ? `= ${d.parts} parts` : d.parts && d.job && d.job.partsPerShot ? `= ${Math.round((d.parts / d.job.partsPerShot) * 10) / 10} shots at ${d.job.partsPerShot} per shot` : ''}</span>
      </div>
      <div class="grid2">
        <label class="big-field">Reason<select name="reason" .value=${f.reason} @change=${set('reason')}>
          ${[...state.reasons, OTHER_REASON].map((r) => html`<option value=${r} ?selected=${r === f.reason}>${r}</option>`)}</select></label>
        <label class="big-field">Assign to<select name="assignee" .value=${f.assignee} @change=${set('assignee')}>
          <option value="" ?selected=${!f.assignee}>Open</option>
          ${state.people.filter((p) => p.active !== false).map((p) => html`<option value=${p.id} ?selected=${p.id === f.assignee}>${p.label}</option>`)}</select></label>
      </div>
      ${f.reason === OTHER_REASON ? html`<label class="big-field">Describe the reason<input name="reasonOther" .value=${f.reasonOther} @input=${set('reasonOther')}></label>` : nothing}
      <div class="est-box">
        <div class="row"><span class="muted">Estimated time · ${d.est.source === 'history' ? 'from History' : d.est.source === 'override' ? 'set by hand' : 'from Entered times'}</span><span class="big" data-est-text>${fmtMinutes(d.est.minutes)}</span></div>
        <div class="muted" data-est-math>${d.math}</div>
        <label class="row muted">Override for this task only<input name="override" inputmode="numeric" placeholder="min" .value=${f.override} @input=${set('override')}></label>
      </div>
      <div class="form-error" role="alert" data-form-error>${f.saveError || (shown ? shown[1] : '')}</div>
      <div class="actions">
        <button class="btn" type="button" @click=${close}>Cancel</button>
        <button class="btn primary" type="button" data-submit ?disabled=${d.errors.length > 0 || f.busy} @click=${submit}>Add to ${f.machine} queue</button>
      </div>
    </div></div>`;
}
