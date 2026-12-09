import { html, nothing } from 'lit-html';
import { HISTORY_MIN, GENERAL_JOB } from '../core/constants.js';
import { cavitiesText } from '../core/jobs.js';
import { statsFor } from '../app/app.js';
import { closeIcon } from './icons.js';

const GROUPS = [['atos', 'Atos (Q and C)'], ['atosC', 'Atos C (own time)'], ['cmm', 'CMM']];

function histText(stats) {
  if (stats.n < HISTORY_MIN) return `${stats.n} of ${HISTORY_MIN} tasks`;
  const d = Math.round((stats.ratio - 1) * 100);
  return `${d >= 0 ? '+' : '−'}${Math.abs(d)}% vs entered · ${stats.n} tasks`;
}

function groupRow(ctx, job, key, label) {
  const { app, run } = ctx;
  const times = job[key];
  const stats = statsFor(app.state, job.jobNumber, key);
  const ok = Boolean(times) && stats.n >= HISTORY_MIN;
  const mode = ok && job.estimateFrom && job.estimateFrom[key] === 'history' ? 'history' : 'entered';
  return html`<div class="job-group" data-group=${key}>
    <span class="g-name">${label}</span>
    <span class="g-times">${times ? `${times.minPerPart} min/part · setup ${times.setupMin ? `${times.setupMin} min` : 'blank (0)'}` : html`<span class="not-set">not set yet</span>`}</span>
    <span class="g-hist ${ok ? '' : 'muted'}" data-hist>${times ? histText(stats) : '—'}</span>
    <span class="seg two small" role="group" aria-label="${label} estimate from">
      <button type="button" data-from="entered" aria-pressed=${mode === 'entered' ? 'true' : 'false'} ?disabled=${!times}
        @click=${() => run(app.setEstimateFrom(job.jobNumber, key, 'entered'))}>Entered</button>
      <button type="button" data-from="history" aria-pressed=${mode === 'history' ? 'true' : 'false'} ?disabled=${!ok}
        @click=${() => run(app.setEstimateFrom(job.jobNumber, key, 'history'))}>History</button>
    </span>
  </div>`;
}

function editDialog(ctx) {
  const { app, ui, draw } = ctx;
  const f = ui.jobEdit;
  const set = (k) => (e) => { f[k] = e.target.value; draw(); };
  const close = () => { ui.jobEdit = null; draw(); };
  const whole = (s) => /^\d+$/.test(String(s).trim()) && Number(s) > 0;
  const num = (s) => String(s).trim() === '' || Number(s) > 0;
  const setupOk = (s) => String(s).trim() === '' || Number(s) >= 0;
  const errors = [];
  // The built-in 0000 (General / odd jobs) only has a name: it never goes on a machine.
  const builtin = f.original.jobNumber === GENERAL_JOB;
  if (!f.partName.trim()) errors.push('Enter the part name.');
  if (!builtin) {
    if (!whole(f.cavities)) errors.push('Cavities must be a whole number.');
    if (!whole(f.partsPerShot)) errors.push('Parts per shot must be a whole number.');
    for (const g of ['atos', 'atosC', 'cmm']) {
      if (!num(f[`${g}Tpp`]) || !setupOk(f[`${g}Setup`])) errors.push('Times must be positive numbers of minutes.');
    }
  }
  // null clears a machine group or its setup; the save merges only these fields into the job,
  // so an Entered/History switch made meanwhile in another window is kept.
  const times = (g) => (String(f[`${g}Tpp`]).trim() === '' ? null
    : { minPerPart: Number(f[`${g}Tpp`]), setupMin: String(f[`${g}Setup`]).trim() !== '' ? Number(f[`${g}Setup`]) : null });
  async function save() {
    if (errors.length) return;
    const patch = builtin ? { partName: f.partName.trim() } : {
      partName: f.partName.trim(), cavities: Number(f.cavities), partsPerShot: Number(f.partsPerShot),
      atos: times('atos'), atosC: f.ownAtosC ? times('atosC') : null, cmm: times('cmm'),
    };
    try { await app.updateJob(f.original.jobNumber, patch); ui.jobEdit = null; } catch (e) { f.error = `Couldn't save — ${e.code || e.message}.`; }
    draw();
  }
  const pair = (g, label) => html`<label class="field">${label} min per part<input name="${g}Tpp" inputmode="decimal" .value=${f[`${g}Tpp`]} @input=${set(`${g}Tpp`)}></label>
    <label class="field">${label} setup min (optional)<input name="${g}Setup" inputmode="decimal" placeholder="blank = 0" .value=${f[`${g}Setup`]} @input=${set(`${g}Setup`)}></label>`;
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="job-title" data-dialog="job">
      <div class="top"><h2 id="job-title">Job ${f.original.jobNumber}</h2><button class="icon-btn" aria-label="Close" @click=${close}>${closeIcon}</button></div>
      ${builtin ? html`<div class="grid2"><label class="field">Name<input name="partName" .value=${f.partName} @input=${set('partName')}></label></div>
        <p class="status-note">Built-in job for Task List items and odd jobs: it has no cavities or machine times.</p>` : html`
      <div class="grid2">
        <label class="field">Part name<input name="partName" .value=${f.partName} @input=${set('partName')}></label>
        <label class="field">Cavities<input name="cavities" inputmode="numeric" .value=${f.cavities} @input=${set('cavities')}></label>
        <label class="field">Parts per shot<input name="partsPerShot" inputmode="numeric" .value=${f.partsPerShot} @input=${set('partsPerShot')}></label>
        <span></span>
        ${pair('atos', 'Atos')}
        ${f.ownAtosC ? pair('atosC', 'Atos C') : nothing}
        ${pair('cmm', 'CMM')}
      </div>
      <button class="btn small" type="button" data-atosc-toggle aria-pressed=${f.ownAtosC ? 'true' : 'false'} @click=${() => { f.ownAtosC = !f.ownAtosC; draw(); }}>
        ${f.ownAtosC ? 'Atos C uses the shared Atos time' : 'Atos C needs its own time'}</button>`}
      <div class="form-error" role="alert">${f.error || errors[0] || ''}</div>
      <div class="actions"><button class="btn" type="button" @click=${close}>Cancel</button>
        <button class="btn primary" type="button" data-save-job ?disabled=${errors.length > 0} @click=${save}>Save job</button></div>
    </div></div>`;
}

function openEditor(ctx, job) {
  const v = (g, k) => (job[g] && job[g][k] != null ? String(job[g][k]) : '');
  ctx.ui.jobEdit = {
    original: job, partName: job.partName || '', cavities: String(job.cavities ?? ''), partsPerShot: String(job.partsPerShot ?? job.cavities ?? ''),
    atosTpp: v('atos', 'minPerPart'), atosSetup: v('atos', 'setupMin'), atosCTpp: v('atosC', 'minPerPart'), atosCSetup: v('atosC', 'setupMin'),
    cmmTpp: v('cmm', 'minPerPart'), cmmSetup: v('cmm', 'setupMin'), ownAtosC: Boolean(job.atosC), error: null,
  };
  ctx.draw();
}

/** Delete for a job nothing uses yet (a mistyped number), with an inline confirm. */
function deleteControl(ctx, job) {
  const { app, ui, draw, run } = ctx;
  if (!app.jobUnused(job.jobNumber)) return nothing;
  if (ui.confirmDeleteJob === job.jobNumber) {
    return html`<span class="confirm" data-delete-job-confirm>Delete job ${job.jobNumber} from the Job library?
      <button class="btn small danger" data-confirm-delete-job @click=${() => { ui.confirmDeleteJob = null; run(app.deleteJob(job.jobNumber)); }}>Delete job</button>
      <button class="btn small" @click=${() => { ui.confirmDeleteJob = null; draw(); }}>Cancel</button></span>`;
  }
  return html`<button class="btn small" data-delete-job title="No tasks or history use this job yet" @click=${() => { ui.confirmDeleteJob = job.jobNumber; draw(); }}>Delete</button>`;
}

/** Job library tab. */
export function jobsView(ctx) {
  const { app, ui } = ctx;
  const all = [...app.state.jobs.values()].sort((a, b) => a.jobNumber.localeCompare(b.jobNumber, undefined, { numeric: true }));
  const builtin = all.find((j) => j.jobNumber === GENERAL_JOB);
  const jobs = all.filter((j) => j.jobNumber !== GENERAL_JOB);
  return html`<section class="panel">
    <div class="panel-head"><h2>Job library</h2>
      <span class="status-note">Atos Q and Atos C share one time and history unless a job has its own Atos C time · blank setup counts as 0 · History = median of the last 10 counted tasks, used once there are 3</span></div>
    ${jobs.length ? nothing : html`<p class="empty" data-no-jobs>No jobs yet. They're added the first time you add a task for a new job number.</p>`}
    <div class="job-list">
    ${builtin ? html`<article class="job builtin" data-job=${builtin.jobNumber} data-builtin>
      <div class="job-head"><strong>${builtin.jobNumber} · ${builtin.partName}</strong>
        <span class="status-note">Built-in: for Task List items and odd jobs · no machine times needed</span>
        <button class="btn small" data-edit-job @click=${() => openEditor(ctx, builtin)}>Rename</button></div>
    </article>` : nothing}
    ${jobs.map((job) => html`<article class="job" data-job=${job.jobNumber}>
      <div class="job-head"><strong>${job.jobNumber} · ${job.partName}</strong>
        <span class="status-note ${cavitiesText(job) === 'cavities not set' ? 'not-set' : ''}" data-cavities>${cavitiesText(job)}</span>
        <button class="btn small" data-edit-job @click=${() => openEditor(ctx, job)}>Edit</button>
        ${deleteControl(ctx, job)}</div>
      ${GROUPS.filter(([k]) => k !== 'atosC' || job.atosC).map(([k, label]) => groupRow(ctx, job, k, label))}
    </article>`)}</div>
    ${ui.jobEdit ? editDialog(ctx) : nothing}
  </section>`;
}
