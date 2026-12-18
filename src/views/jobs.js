import { html, nothing } from 'lit-html';
import { HISTORY_MIN, GENERAL_JOB, MACHINES } from '../core/constants.js';
import { cavitiesText, normalizeJobNumber } from '../core/jobs.js';
import { fmtMinutes } from '../core/format.js';
import { statsFor, historySwitchEffect } from '../app/app.js';
import { hours } from './shared.js';
import { closeIcon, ico } from './icons.js';

const GROUPS = [['atos', 'Atos (Q and C)'], ['atosC', 'Atos C (own time)'], ['cmm', 'CMM']];

/**
 * How close the last tasks were to their own estimates: the same measure as the Stats page (each task's actual
 * time against the estimate it had), so the two pages never disagree.
 */
export function histText(stats, effect) {
  if (stats.n < HISTORY_MIN) return `${stats.n} of ${HISTORY_MIN} tasks`;
  const a = effect && effect.accuracy;
  if (!a || !a.compared) return `no estimates to compare · ${stats.n} tasks`;
  const d = Math.round(a.medianPct);
  // Those tasks had estimates from an older entered time when History (from the entered time now) says something
  // very different, e.g. +5% here but "about 5.29× the entered time" below: say why the two disagree.
  const r = effect.ratio;
  const changed = r && (r / (1 + a.medianPct / 100) >= CHANGED_FACTOR || (1 + a.medianPct / 100) / r >= CHANGED_FACTOR);
  return `${d >= 0 ? '+' : '−'}${Math.abs(d)}% vs their estimates · ${a.compared} task${a.compared === 1 ? '' : 's'}${changed ? ' (your entered time has changed since)' : ''}`;
}
/** History and the tasks' own estimates disagreeing by this factor or more means the entered time was changed. */
const CHANGED_FACTOR = 1.5;
const HIST_TITLE = 'Median difference between the time each of the last tasks took and the estimate it had (+ = took longer), the same measure as on the Stats page';

/** "+9.8 h", "−12 min": a change in queued work. */
const signed = (min) => `${min >= 0 ? '+' : '−'}${min >= 600 ? hours(Math.abs(min)) : fmtMinutes(Math.abs(min))}`;

/** "about 2.75× the entered time" (or "about the same as …" when they are within 3%). */
const ratioWords = (r) => (Math.abs(r - 1) < 0.03 ? 'about the same as the entered time' : `about ${r.toFixed(2)}× the entered time`);

/**
 * What the Entered / History switch does, said before it is used: how History sets the estimate and how much
 * the queued work for this job changes on each machine; with the choice to put the history time in as the
 * entered time instead.
 */
function switchEffect(ctx, job, key, mode, effect) {
  const { app, run } = ctx;
  if (!effect || !effect.ratio) return null;
  const machines = MACHINES.filter((m) => effect.change[m] !== undefined && Math.round(effect.change[m]) !== 0);
  const changes = (sign) => machines.map((m) => `${m} ${signed(sign * effect.change[m])}`).join(', ');
  const queued = machines.length ? null : 'none of the queued tasks change';
  const text = mode === 'history'
    ? `Using history: estimates are ${ratioWords(effect.ratio)} (median of the last ${effect.n} tasks). Entered would change the queued work: ${queued || changes(-1)}.`
    : `History would make estimates ${ratioWords(effect.ratio)} (median of the last ${effect.n} tasks) and change the queued work: ${queued || changes(1)}.`;
  const t = effect.times;
  const offer = t && effect.suggestMinPerPart && Math.abs(effect.ratio - 1) >= 0.05 && effect.suggestMinPerPart !== Number(t.minPerPart);
  // The long explanation is behind a "?" beside the history figure (A5); the Update action stays in sight below.
  return {
    tip: html`<span class="g-effect-q" data-switch-effect><span class="q q-css" tabindex="0" role="note" aria-label=${text}><span class="tip" role="tooltip">${text}</span></span></span>`,
    // One click used to change the job straight away (pass 1, #10): now it says what changes and asks first.
    offer: !offer ? nothing : ctx.ui.adopt === `${job.jobNumber}:${key}`
      ? html`<div class="g-effect confirm" role="alertdialog" aria-label="Change the entered time?" data-adopt-confirm>
          <span>Change ${job.jobNumber} from ${t.minPerPart} to ${effect.suggestMinPerPart} min a part (setup stays as it is)? Queued work: ${queued || changes(1)}.</span>
          <span class="menu-confirm-btns"><button class="btn small primary" data-adopt-yes @click=${() => { ctx.ui.adopt = null; run(app.updateJob(job.jobNumber, { [key]: { minPerPart: effect.suggestMinPerPart } })); }}>Change</button>
            <button class="btn small" data-adopt-no data-confirm-cancel @click=${() => { ctx.ui.adopt = null; ctx.draw(); }}>Cancel</button></span></div>`
      : html`<div class="g-effect status-note"><button class="link-btn" data-adopt-history title=${`Changes the entered time from ${t.minPerPart} to ${effect.suggestMinPerPart} min per part (setup stays as it is)`}
      @click=${() => { ctx.ui.adopt = `${job.jobNumber}:${key}`; ctx.draw(); }}>Update entered time to ${effect.suggestMinPerPart} min/part…</button></div>`,
  };
}

function groupRow(ctx, job, key, label) {
  const { app, run } = ctx;
  const times = job[key];
  const stats = statsFor(app.state, job.jobNumber, key);
  const ok = Boolean(times) && stats.n >= HISTORY_MIN;
  const mode = ok && job.estimateFrom && job.estimateFrom[key] === 'history' ? 'history' : 'entered';
  const effect = ok ? historySwitchEffect(app.state, job.jobNumber, key) : null;
  const fx = ok ? switchEffect(ctx, job, key, mode, effect) : null;
  return html`<div class="job-group" data-group=${key}>
    <span class="g-name">${label}</span>
    <span class="g-times">${times ? `${times.minPerPart} min a part · ${times.setupMin ? `${times.setupMin} min setup` : 'no setup'}` : html`<span class="not-set">not set yet</span>`}</span>
    <span class="g-hist-cell"><span class="g-hist ${ok ? '' : 'muted'}" data-hist title=${ok ? HIST_TITLE : ''}>${times ? histText(stats, effect) : '—'}</span>${fx ? fx.tip : nothing}</span>
    <span class="seg two small" role="group" aria-label="${label} estimate from">
      <button type="button" data-from="entered" aria-pressed=${mode === 'entered' ? 'true' : 'false'} ?disabled=${!times}
        @click=${() => run(app.setEstimateFrom(job.jobNumber, key, 'entered'))}>Entered</button>
      <button type="button" data-from="history" aria-pressed=${mode === 'history' ? 'true' : 'false'} ?disabled=${!ok}
        @click=${() => run(app.setEstimateFrom(job.jobNumber, key, 'history'))}>History</button>
    </span>
    ${fx ? fx.offer : nothing}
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
  const builtin = !f.isNew && f.original.jobNumber === GENERAL_JOB;
  const jn = f.isNew ? normalizeJobNumber(f.jobNumber || '') : f.original.jobNumber;
  if (f.isNew) {
    if (!jn) errors.push('Enter the job number.');
    else if (jn === GENERAL_JOB) errors.push(`${GENERAL_JOB} is the built-in job for odd jobs. Use another number.`);
    else if (app.state.jobs.has(jn)) errors.push(`Job ${jn} is already in the Job library.`);
  }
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
    try {
      if (f.isNew) await app.saveJob({ jobNumber: jn, ...patch, estimateFrom: {} });
      else await app.updateJob(f.original.jobNumber, patch);
      ui.jobEdit = null;
    } catch (e) { f.error = `Couldn't save — ${e.code || e.message}.`; }
    draw();
  }
  const pair = (g, label) => html`<label class="field">${label} min per part<input name="${g}Tpp" inputmode="decimal" .value=${f[`${g}Tpp`]} @input=${set(`${g}Tpp`)}></label>
    <label class="field">${label} setup min (optional)<input name="${g}Setup" inputmode="decimal" placeholder="blank = 0" .value=${f[`${g}Setup`]} @input=${set(`${g}Setup`)}></label>`;
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="job-title" data-dialog="job">
      <div class="top"><h2 id="job-title">${f.isNew ? 'Add a job' : `Job ${f.original.jobNumber}`}</h2><button class="icon-btn" aria-label="Close" @click=${close}>${closeIcon}</button></div>
      ${builtin ? html`<div class="grid2"><label class="field">Name<input name="partName" .value=${f.partName} @input=${set('partName')}></label></div>
        <p class="status-note">Built-in job for Task List items and odd jobs: it has no cavities or machine times.</p>` : html`
      <div class="grid2">
        ${f.isNew ? html`<label class="field">Job number<input name="newJobNumber" autocomplete="off" placeholder="Letters and numbers allowed" .value=${f.jobNumber} @input=${set('jobNumber')}></label><span></span>` : nothing}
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
        <button class="btn primary" type="button" data-save-job ?disabled=${errors.length > 0} @click=${save}>${f.isNew ? 'Add job' : 'Save job'}</button></div>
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

/** Add job: the same form as Edit, with a box for the job number. */
function openNew(ctx) {
  ctx.ui.jobEdit = {
    isNew: true, original: {}, jobNumber: '', partName: '', cavities: '', partsPerShot: '',
    atosTpp: '', atosSetup: '', atosCTpp: '', atosCSetup: '', cmmTpp: '', cmmSetup: '', ownAtosC: false, error: null,
  };
  ctx.draw();
}

/** Delete for a job nothing uses yet (a mistyped number), with an inline confirm. */
function deleteControl(ctx, job) {
  const { app, ui, draw, run } = ctx;
  if (!app.jobUnused(job.jobNumber)) return nothing;
  if (ui.confirmDeleteJob === job.jobNumber) {
    return html`<span class="confirm" role="alertdialog" aria-label=${`Delete job ${job.jobNumber}?`} data-confirm-id=${`delete-job-${job.jobNumber}`} data-return-to=${`[data-job="${job.jobNumber}"] [data-delete-job]`} data-delete-job-confirm>Delete job ${job.jobNumber} from the Job library?
      <button class="btn small danger" data-confirm-delete-job @click=${() => { ui.confirmDeleteJob = null; run(app.deleteJob(job.jobNumber)); }}>Delete job</button>
      <button class="btn small" data-confirm-cancel @click=${() => { ui.confirmDeleteJob = null; draw(); }}>Cancel</button></span>`;
  }
  return html`<button class="btn small quiet danger-text" data-delete-job aria-label=${`Delete job ${job.jobNumber}`} title="No tasks or history use this job yet" @click=${() => { ui.confirmDeleteJob = job.jobNumber; draw(); }}>Delete</button>`;
}

/** Job library tab. */
export function jobsView(ctx) {
  const { app, ui, draw } = ctx;
  const all = [...app.state.jobs.values()].sort((a, b) => a.jobNumber.localeCompare(b.jobNumber, undefined, { numeric: true }));
  const builtin = all.find((j) => j.jobNumber === GENERAL_JOB);
  const filter = (ui.jobFilter || '').trim().toLowerCase();
  const matches = (j) => !filter || filter.split(/\s+/).every((w) => j.jobNumber.toLowerCase().includes(w) || String(j.partName || '').toLowerCase().includes(w));
  const allJobs = all.filter((j) => j.jobNumber !== GENERAL_JOB);
  const jobs = allJobs.filter(matches);
  return html`<section class="panel jobs-page">
    <div class="screen-head"><div><div class="cal-title"><h2>Job library</h2>
        <span class="q" tabindex="0" role="note" aria-label="About the Job library">?<span class="tip" role="tooltip">Atos Q and Atos C share one time and history unless a job has its own Atos C time. A blank setup counts as 0.
          History = median of the last 10 counted tasks, used once there are 3. <span data-jobs-how>Jobs are also added from Add task: typing a new job number there asks to add it to the library.</span></span></span></div>
      <p class="screen-sub">${allJobs.length} job${allJobs.length === 1 ? '' : 's'}${filter ? ` · ${jobs.length} shown` : ''}</p></div>
      <div class="screen-acts">
        <label class="fb-field fb-search">${ico('search', 14)}<input name="jobFilter" type="search" autocomplete="off" aria-label="Find a job" placeholder="Find a job: number or part name" .value=${ui.jobFilter || ''}
          @input=${(e) => { ui.jobFilter = e.target.value; draw(); }}></label>
        <button class="btn primary" data-add-job @click=${() => openNew(ctx)}>${ico('plus')} Add job</button></div>
    </div>
    ${allJobs.length ? nothing : html`<p class="empty" data-no-jobs>No jobs yet. Use Add job, or they're added the first time you add a task for a new job number.</p>`}
    ${allJobs.length && !jobs.length ? html`<p class="empty" data-no-job-match>No job matches “${ui.jobFilter.trim()}”.</p>` : nothing}
    <div class="job-list">
    ${builtin && matches(builtin) ? html`<article class="job builtin" data-job=${builtin.jobNumber} data-builtin>
      <div class="job-head"><strong>${builtin.jobNumber} · ${builtin.partName}</strong>
        <span class="status-note">Built-in: for Task List items and odd jobs · no machine times needed</span>
        <button class="btn small quiet" data-edit-job @click=${() => openEditor(ctx, builtin)}>Rename</button></div>
    </article>` : nothing}
    ${jobs.map((job) => html`<article class="job" data-job=${job.jobNumber}>
      <div class="job-head"><strong>${job.jobNumber} · ${job.partName}</strong>
        <span class="status-note ${cavitiesText(job) === 'cavities not set' ? 'not-set' : ''}" data-cavities>${cavitiesText(job)}</span>
        <button class="btn small quiet" data-edit-job aria-label=${`Edit job ${job.jobNumber}`} @click=${() => openEditor(ctx, job)}>${ico('edit', 14)} Edit</button>
        ${deleteControl(ctx, job)}</div>
      ${GROUPS.filter(([k]) => k !== 'atosC' || job.atosC).map(([k, label]) => groupRow(ctx, job, k, label))}
    </article>`)}</div>
    ${ui.jobEdit ? editDialog(ctx) : nothing}
  </section>`;
}
