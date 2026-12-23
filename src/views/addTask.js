import { html, nothing } from 'lit-html';
import { MACHINES, OTHER_REASON, HISTORY_MIN, GENERAL_JOB, OPEN_LABEL, UNASSIGNED } from '../core/constants.js';
import { fmtMinutes } from '../core/format.js';
import { normalizeJobNumber, parseQuantity, groupFor, jobNeeds, timesFor, partsPerShotOf, cavitiesText, KIND_MACHINES, KIND_LABEL, jobHasSetups } from '../core/jobs.js';
import { validDueDate, DUE_MIN, DUE_MAX } from '../core/cards.js';
import { enteredMinutes, estimateFor, historyStats, setupsMinutes } from '../core/estimate.js';
import { tagNumber } from '../core/mrTags.js';
import { mscId, nextMsc } from '../core/other.js';
import { closeIcon, ico } from './icons.js';
import { activePeople, DUE_HINT, NEEDED_HINT, panelNotice, saveErrorWords, outsideClick } from './shared.js';
import { historyRecords, estimateFn } from '../app/app.js';
import { forecast } from '../core/calendar.js';
import { risksIn } from '../core/risk.js';
import { fmtIsoDate, fmtDay } from '../core/format.js';
import { riskWords } from './cardDetail.js';

/**
 * With a Needed by date: where the new task would finish at the end of its machine's line (the same forecast as the
 * Calendar View), so At risk shows before it is added, not only on the board afterwards (C2A5). Null without a date.
 * @returns {{risk: object|null, end: Date|null, unknown: boolean}|null}
 */
export function neededPreview(state, f, d, now = new Date()) {
  if (f.machine === UNASSIGNED) return null; // no machine line to finish on yet
  if (!f.neededBy || !validDueDate(f.neededBy) || !d.parts || d.est.minutes == null || d.general || d.errors.some(([k]) => k === 'neededBy')) return null;
  const draft = { id: '__new', machine: f.machine, jobNumber: d.jobNumber, parts: d.parts, status: 'waiting', urgent: false, rank: Number.MAX_SAFE_INTEGER, neededBy: f.neededBy, statusLog: [] };
  const base = estimateFn(state);
  const fc = forecast({ tasks: [...state.tasks, draft], completions: state.completions, hours: state.hours, now, estimateOf: (t) => (t.id === draft.id ? d.est.minutes : base(t)), downtime: state.downtime || [] });
  const block = fc.machines[f.machine].blocks.find((b) => b.id === draft.id);
  return { risk: risksIn(fc, fmtIsoDate(now)).get(draft.id) || null, end: block && block.end ? block.end : null, unknown: Boolean(block && block.unknown) };
}

const GROUP_LABEL = { atos: 'Atos', atosC: 'Atos C', cmm: 'CMM' };

/** Machines & setups (1.6.0): per machine, the setups to measure (all ticked to start; untick to measure only some). */
function setupsPicker(pick, d, draw, cardMinutes) {
  const parts = d.parts || 0;
  const group = (g, label) => {
    const p = pick[g];
    if (!p) return nothing;
    // Its machine, or Decide later (1.8.0): the card waits in Unassigned and can only go to this kind of machine.
    const where = html`<select name=${`${g}Machine`} aria-label=${`${label} card on`} .value=${p.machine} @change=${(e) => { p.machine = e.target.value; draw(); }}>
          ${[...KIND_MACHINES[g].map((m) => [m, m]), [UNASSIGNED, 'Decide later']].map(([m, text]) => html`<option value=${m} ?selected=${p.machine === m}>${text}</option>`)}</select>`;
    if (!p.list) {
      return html`<div class="pick-group" data-pick-group=${g}><label class="check pick-head"><input type="checkbox" data-pick-plain=${g} .checked=${p.checked} @change=${(e) => { p.checked = e.target.checked; draw(); }}>
        Also on the ${label} (one setup${parts ? `, ${fmtMinutes(cardMinutes(g) ?? kindMinutes(d.existing, g, p.machine, parts))}` : ''})</label>${p.checked ? html`<span class="status-note">on ${where}</span>` : nothing}</div>`;
    }
    const all = p.on.size === p.list.length;
    return html`<div class="pick-group" data-pick-group=${g}>
      <div class="pick-head"><span>${label} on</span>${where}
        <button class="link-btn" type="button" data-pick-all=${g} @click=${() => { p.on = all ? new Set() : new Set(p.list.map((x) => x.id)); draw(); }}>${all ? 'None' : 'All'}</button></div>
      ${p.list.map((x, i) => html`<label class="check"><input type="checkbox" data-pick-setup=${x.id} .checked=${p.on.has(x.id)}
          @change=${(e) => { if (e.target.checked) p.on.add(x.id); else p.on.delete(x.id); draw(); }}>
        Setup ${i + 1}: ${x.name}<span class="status-note">${parts ? ` · ${fmtMinutes(setupsMinutes([x], parts))}` : ` · ${x.minPerPart} min a part`}</span></label>`)}
    </div>`;
  };
  const groups = ['atos', 'cmm'].filter((g) => pick[g]);
  const later = groups.every((g) => pick[g].machine === UNASSIGNED);
  const now = groups.every((g) => pick[g].machine !== UNASSIGNED);
  const all = (toLater) => { for (const g of groups) pick[g].machine = toLater ? UNASSIGNED : pick[g].machine === UNASSIGNED ? KIND_MACHINES[g][0] : pick[g].machine; draw(); };
  return html`<div class="big-field">Machines &amp; setups
    <div class="setups-pick" data-setups-pick>
      <div class="seg two" role="group" aria-label="Where it goes">
        <button type="button" data-pick-now aria-pressed=${now ? 'true' : 'false'} @click=${() => all(false)}>To the machines</button>
        <button type="button" data-pick-later aria-pressed=${later ? 'true' : 'false'} title="Put it in Unassigned: choose its machines later" @click=${() => all(true)}>Decide later</button></div>
      <span class="status-note">This job has setups. Untick the ones not needed this time; each machine with any ticked gets its own card.</span>
      ${group('atos', 'Atos')}${group('cmm', 'CMM')}
    </div></div>`;
}

/** Entered minutes on a machine; to decide later, the longest of its kind's machines (as the board counts it). */
function kindMinutes(job, g, machine, parts) {
  const all = (machine === UNASSIGNED ? KIND_MACHINES[g] : [machine]).map((m) => enteredMinutes(job, m, parts)).filter((x) => x != null);
  return all.length ? Math.max(...all) : null;
}

/** The Machines & setups picker for a job with setups: every listed setup ticked; a machine with plain times is offered off. */
function initPick(job, machine) {
  const pick = { job: job.jobNumber };
  for (const g of ['atos', 'cmm']) {
    const list = job.setups && Array.isArray(job.setups[g]) ? job.setups[g] : [];
    const where = machine === UNASSIGNED ? UNASSIGNED : g === 'cmm' ? 'CMM' : machine === 'Atos C' ? 'Atos C' : 'Atos Q';
    if (list.length) pick[g] = { machine: where, list, on: new Set(list.map((x) => x.id)) };
    else if (job[g] && Number(job[g].minPerPart) > 0) pick[g] = { machine: where, plain: true, checked: false };
  }
  return pick;
}

/** A "?" that shows its text on hover or keyboard focus, and is read out. */
const hint = (text, attr) => html`<span class="q" tabindex="0" role="note" aria-label=${text} ?data-due-hint=${attr === 'due'} ?data-needed-hint=${attr === 'needed'}><span aria-hidden="true">?</span><span class="tip" role="tooltip">${text}</span></span>`;

/**
 * "More details": Due date, Needed by, Requested by and Description, folded away until wanted (open on its own when
 * any of them has something in it). The card panel shows the same fields once the task is added.
 */
function moreDetails(f, set, draw, preview = null) {
  const filled = [f.dueDate && 'due date', f.neededBy && 'needed by', f.requestedBy && 'requested by', f.description && 'description'].filter(Boolean);
  const open = f.more === undefined ? filled.length > 0 : f.more;
  return html`<div class="more-box">
    <button type="button" class="disclose" data-more-details aria-expanded=${open ? 'true' : 'false'} aria-controls="add-more" @click=${() => { f.more = !open; draw(); }}>
      <span class="chev" aria-hidden="true">${ico('chev', 14)}</span>More details<span class="disclose-sub">${!open && filled.length ? `${filled.join(', ')} filled in` : 'due date, needed by, requested by, description'}</span></button>
    <div class="more-fields" id="add-more" ?hidden=${!open}>
      <div class="grid2">
        <label class="big-field"><span class="lbl-row">Due date ${hint(DUE_HINT, 'due')}</span><input name="dueDate" type="date" min=${DUE_MIN} max=${DUE_MAX} .value=${f.dueDate} @input=${set('dueDate')}></label>
        <label class="big-field"><span class="lbl-row">Needed by ${hint(NEEDED_HINT, 'needed')}</span><input name="neededBy" type="date" min=${DUE_MIN} max=${DUE_MAX} .value=${f.neededBy} @input=${set('neededBy')}></label>
      </div>
      ${preview ? html`<p class="needed-preview ${preview.risk ? (preview.risk.state === 'late' ? 't-late' : 't-risk') : 'status-note'}" data-needed-preview=${preview.risk ? preview.risk.state : 'ok'} role="status">${preview.risk
        ? `${riskWords(preview.risk)} at the end of the ${f.machine} line. Once it is added, mark it urgent or move it up if it must be in time.`
        : `On track: at the end of the ${f.machine} line it is expected ${preview.end ? fmtDay(preview.end, { weekday: true }) : 'in time'}.`}</p>` : nothing}
      <label class="big-field">Requested by<input name="requestedBy" autocomplete="off" placeholder="e.g. engineer, customer, production" .value=${f.requestedBy} @input=${set('requestedBy')}></label>
      <label class="big-field">Description<textarea name="description" rows="3" .value=${f.description} @input=${set('description')}></textarea></label>
    </div></div>`;
}

/** Something typed in Add task that would be lost (1.7.1). */
export function addTyped(f) {
  return Boolean(f) && ['job', 'qty', 'partName', 'cavities', 'tpp', 'setup', 'override', 'dueDate', 'description', 'neededBy', 'requestedBy', 'reasonOther', 'tagNo', 'title', 'time'].some((k) => String(f[k] || '').trim());
}

/**
 * × or Esc (1.7.1): keep what this person typed for next time; Cancel throws it away. A form filled in from a tag photo
 * isn't kept: the tag is still in To check and fills it in again, and it must not replace the person's own draft.
 */
export function putAddAway(ui, who) {
  const f = ui.add;
  if (f && who && !f.fromMr && addTyped(f)) { f.keepOpenNote = false; f.busy = false; (ui.addDrafts ||= {})[who] = f; }
  ui.add = null;
}

/** Add task: this person's unfinished one if there is one, else a new one. */
export function openAddForm(ui, state) {
  const me = state.me.userId;
  const kept = me && ui.addDrafts && ui.addDrafts[me];
  if (kept) { delete ui.addDrafts[me]; kept.restored = true; return kept; }
  return newAddForm(state);
}

export function newAddForm(state) {
  return {
    machine: 'Atos Q', job: '', qty: '', unit: 'parts', reason: state.reasons[0] || OTHER_REASON, reasonOther: '',
    assignee: '', override: '', partName: '', cavities: '', tpp: '', setup: '', dueDate: '', description: '', more: undefined,
    neededBy: '', requestedBy: '',
    tagNo: '', // the MR or PRD number on a tag, typed (1.17.0)
    kind: 'parts', title: '', time: '', timeUnit: 'min', // Other tasks (1.16.0)
    touched: {}, tried: false, busy: false,
  };
}

const positive = (s) => s.trim() !== '' && Number.isFinite(Number(s)) && Number(s) > 0;
const wholePositive = (s) => /^\d+$/.test(s.trim()) && Number(s) > 0;

/**
 * Parts typed as parts, in shots, without ever saying "0.5 shots": "= 2 shots at 16 per shot", "8 of 16 cavities
 * (1 shot)", or "= 2 shots and 4 parts at 16 per shot".
 */
export function shotsWords(parts, perShot) {
  const n = Math.floor(parts / perShot);
  const r = parts % perShot;
  const shots = (k) => `${k} shot${k === 1 ? '' : 's'}`;
  if (!r) return `= ${shots(n)} at ${perShot} per shot`;
  if (!n) return `${parts} of ${perShot} cavities (1 shot)`;
  return `= ${shots(n)} and ${r} part${r === 1 ? '' : 's'} at ${perShot} per shot`;
}

/** Everything the dialog shows, worked out from the form and the board state. */
export function deriveAddForm(state, f) {
  const jobNumber = normalizeJobNumber(f.job);
  // 0000 (General / odd jobs) is for Task List items only: it is never put on a machine.
  const general = jobNumber === GENERAL_JOB;
  const existing = jobNumber ? state.jobs.get(jobNumber) : undefined;
  // Decide later (Unassigned, 1.5.0): no machine, so no machine time is needed yet; it is asked for when it goes to one.
  const un = f.machine === UNASSIGNED;
  // A job with setups (1.6.0) is added per machine and setup (the picker), not on one machine: its times are the setups'.
  const sj = jobHasSetups(existing);
  const needs = jobNumber && !general ? (un || sj ? (existing ? 'ok' : 'new') : jobNeeds(existing, f.machine)) : null;
  const group = groupFor(f.machine, existing || {});
  const enteredTimes = { minPerPart: Number(f.tpp), ...(f.setup.trim() !== '' ? { setupMin: Number(f.setup) } : {}) };
  const cav = wholePositive(f.cavities) ? Number(f.cavities) : null;
  // A job first added from the Task List has no cavities yet: ask for them now, as for a new job.
  const needsCavities = needs === 'new' || (Boolean(existing) && !general && !partsPerShotOf(existing));
  let job = existing;
  if (needs === 'new') {
    job = { jobNumber, partName: f.partName.trim(), cavities: cav, partsPerShot: cav, estimateFrom: {}, ...(un ? {} : { [group]: enteredTimes }) };
  } else if (needs === 'missing-time') {
    job = { ...existing, [group]: enteredTimes };
  }
  if (existing && needsCavities) job = { ...job, cavities: cav, partsPerShot: cav };
  const errors = [];
  if (!jobNumber) errors.push(['job', 'Enter a job number.']);
  if (general) errors.push(['job', 'Use a real job number for machine work (0000 is for Task List items).']);
  if (needs === 'new' && !f.partName.trim()) errors.push(['partName', 'Enter the part name.']);
  if (needsCavities && !wholePositive(f.cavities)) errors.push(['cavities', 'Enter the number of cavities (a whole number).']);
  if (!un && (needs === 'new' || needs === 'missing-time')) {
    if (!positive(f.tpp)) errors.push(['tpp', 'Enter the minutes per part.']);
    if (f.setup.trim() !== '' && !(Number(f.setup) >= 0)) errors.push(['setup', 'Setup must be a number of minutes, or blank.']);
  }
  const q = parseQuantity(f.qty, f.unit, job ? job.partsPerShot : null);
  if (q.error) errors.push(['qty', q.error]);
  if (f.override.trim() !== '' && !wholePositive(f.override)) errors.push(['override', 'The override must be whole minutes.']);
  if (f.reason === OTHER_REASON && !f.reasonOther.trim()) errors.push(['reasonOther', 'Describe the reason.']);
  if ((f.tagNo || '').trim() && !tagNumber(f.tagNo)) errors.push(['tagNo', 'That is not a tag number: write it as on the tag, e.g. MR-000123, or leave it blank.']);
  if (!validDueDate(f.dueDate || null)) errors.push(['dueDate', 'That due date is not a real date: pick it again, or leave it blank.']);
  if (!validDueDate(f.neededBy || null)) errors.push(['neededBy', 'That Needed by date is not a real date: pick it again, or leave it blank.']);

  const parts = q.parts || 0;
  const stats = job && jobNumber ? historyStats(historyRecords(state), jobNumber, group, job) : { n: 0, ratio: null };
  const okTimes = job && timesFor(job, f.machine);
  const entered = okTimes && parts ? enteredMinutes(job, f.machine, parts) : null;
  const override = wholePositive(f.override) ? Number(f.override) : null;
  const est = okTimes && parts
    ? estimateFor({ machine: f.machine, parts, jobNumber, estimateOverrideMin: override }, job, stats)
    : { minutes: override, source: override ? 'override' : 'entered' };
  if (sj) return { jobNumber, existing, needs, needsCavities, general, group, job, errors, parts, est: { minutes: null, source: 'entered' }, math: '', histLine: null, setupsJob: true };
  if (un) {
    // The longest of its machine times, as the board and Calendar count it.
    const all = job && parts ? MACHINES.filter((m) => timesFor(job, m)).map((m) => estimateFor({ machine: m, parts, jobNumber, estimateOverrideMin: null }, job, historyStats(historyRecords(state), jobNumber, groupFor(m, job), job)).minutes) : [];
    const unEst = override ? { minutes: override, source: 'override' } : { minutes: all.length ? Math.max(...all) : null, source: 'entered' };
    const unMath = override ? 'Set by hand for this task only.'
      : all.length ? 'No machine yet: the longest of its machine times, so the Unassigned total errs on the side of more.'
        : job ? 'No machine times for this job yet: they are asked for when it goes to a machine.' : 'Enter a job and a quantity.';
    return { jobNumber, existing, needs, needsCavities, general, group, job, errors, parts, est: unEst, math: unMath, histLine: null };
  }
  let math = 'Enter a job, its time per part and a quantity.';
  if (est.source === 'override' && est.minutes) math = 'Set by hand for this task only.';
  else if (est.source === 'history') math = `${fmtMinutes(entered)} from the job's times × ${stats.ratio.toFixed(2)}, the median of its last ${stats.n} runs on ${GROUP_LABEL[group]}`;
  else if (entered != null) {
    const t = timesFor(job, f.machine);
    math = `${t.setupMin ? `${t.setupMin} min setup + ` : ''}${parts} parts × ${t.minPerPart} min`;
  }
  // Past runs are only mentioned when they differ a lot from the job's times and aren't already used (A5).
  const histMin = stats.n >= HISTORY_MIN && stats.ratio ? Math.round((entered || 0) * stats.ratio) : null;
  const far = histMin != null && (stats.ratio >= 1.5 || stats.ratio <= 2 / 3);
  const histLine = needs === 'ok' && entered != null && far && est.source === 'entered'
    ? { min: histMin, words: `Past runs took about ${stats.ratio >= 1.5 ? `${stats.ratio >= 2 ? `${Math.round(stats.ratio)}×` : `${Math.round((stats.ratio - 1) * 100)}%`} longer` : `${Math.round((1 - stats.ratio) * 100)}% less`} (${stats.n} runs)` }
    : null;
  return { jobNumber, existing, needs, needsCavities, general, group, job, errors, parts, est, math, histLine };
}

/** Closing Add task, whichever kind it is filled in as. */
function addClosing(ctx, f) {
  const { app, ui, draw } = ctx;
  const { state } = app;
  // × and Esc keep what was typed for this person (Add task brings it back); Cancel throws it away; a click beside the
  // window does nothing while something is typed (1.7.1: it used to close it and lose everything).
  const close = () => { putAddAway(ui, state.me.userId); draw(); };
  const cancel = () => { ui.add = null; draw(); };
  const backdrop = (e) => {
    if (!outsideClick(e)) return;
    if (addTyped(f)) { f.keepOpenNote = true; draw(); return; }
    close();
  };
  return { close, cancel, backdrop };
}

/** The top of Add task: its title, the notes about kept text, and the Parts / Other switch (1.16.0; not for a tag photo, which is parts). */
function addHead(ctx, f, close) {
  const { draw } = ctx;
  const kinds = [['parts', 'Parts'], ['other', 'Other']];
  return html`
      <div class="top"><h2 id="add-title">Add task</h2><button class="icon-btn" aria-label=${f.fromMr ? 'Close' : 'Close (keeps what you typed)'} title=${f.fromMr ? 'Close (the tag stays in Tag photos)' : 'Close (keeps what you typed for next time)'} data-cancel data-close-add @click=${close}>${closeIcon}</button></div>
      ${f.restored ? html`<p class="status-note" data-add-restored>What you typed before is back. Cancel throws it away.</p>` : nothing}
      ${f.keepOpenNote && addTyped(f) ? html`<p class="form-error" role="alert" data-keep-open>What you typed isn't saved yet, so the form stayed open. ${f.fromMr ? 'Add it, or Cancel: the tag stays in Tag photos.' : 'Add it, or × to keep it for later, or Cancel to throw it away.'}</p>` : nothing}
      ${panelNotice(ctx, { toast: false })}
      ${f.fromMr ? nothing : html`<div class="seg two add-kind" role="group" aria-label="Kind of task">
        ${kinds.map(([k, label]) => html`<button type="button" data-add-kind=${k} aria-pressed=${(f.kind || 'parts') === k ? 'true' : 'false'} title=${k === 'other' ? 'Any other measurement: just what it is and how long it takes' : 'Parts of a job'} @click=${() => { f.kind = k; f.saveError = null; f.tried = false; draw(); }}>${label}</button>`)}</div>`}`;
}

/** Add task is filled in as an Other task (1.16.0). */
export const isOtherForm = (f) => f.kind === 'other' && !f.fromMr;

/** What the Other form shows, worked out from what is typed. */
export function deriveOtherForm(state, f) {
  const errors = [];
  if (!f.title.trim()) errors.push(['title', 'Enter what it is.']);
  const n = Number(f.time.trim().replace(',', '.'));
  const minutes = f.time.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n * (f.timeUnit === 'h' ? 60 : 1))) : null;
  if (minutes === null) errors.push(['time', 'Enter how long it takes, a number above 0.']);
  const typed = f.job.trim();
  const jobNumber = typed ? normalizeJobNumber(typed) : null;
  if (typed && !jobNumber) errors.push(['job', 'That is not a job number: correct it, or leave it blank.']);
  const existing = jobNumber ? state.jobs.get(jobNumber) : null;
  const isNew = Boolean(jobNumber) && jobNumber !== GENERAL_JOB && !existing;
  if (isNew && !f.partName.trim()) errors.push(['partName', 'Enter the part name.']);
  if (!validDueDate(f.dueDate || null)) errors.push(['dueDate', 'That due date is not a real date: pick it again, or leave it blank.']);
  if (!validDueDate(f.neededBy || null)) errors.push(['neededBy', 'That Needed by date is not a real date: pick it again, or leave it blank.']);
  return { errors, minutes, jobNumber, existing, isNew, mr: mscId(nextMsc(state)) };
}

/** Add task, Other (1.16.0): what it is, how long, where; no parts, shots or reason. */
function otherTaskDialog(ctx) {
  const { app, ui, draw } = ctx;
  const { state } = app;
  const f = ui.add;
  const d = deriveOtherForm(state, f);
  const { close, cancel, backdrop } = addClosing(ctx, f);
  const set = (key) => (e) => { f[key] = e.target.value; f.touched[key] = true; draw(); };
  const shown = d.errors.find(([k]) => f.tried || (f.touched[k] && k !== 'title' && k !== 'partName'));
  async function submit() {
    f.tried = true;
    if (d.errors.length) { draw(); return; }
    f.busy = true; f.saveError = null; draw();
    try {
      const id = await app.addOther({
        machine: f.machine, title: f.title, minutes: d.minutes, jobNumber: d.jobNumber, newJobPart: d.isNew ? f.partName : null,
        assignee: f.assignee || null, dueDate: f.dueDate || null, description: f.description, neededBy: f.neededBy || null, requestedBy: f.requestedBy,
      });
      ui.add = null;
      ui.added = { id, machine: f.machine, at: Date.now() };
    } catch (e) {
      f.busy = false;
      if (e && e.code === 'no-person') ui.who = 'to-save';
      else f.saveError = saveErrorWords(e);
    }
    draw();
  }
  const preview = neededPreview(state, f, { parts: 1, est: { minutes: d.minutes }, errors: d.errors, jobNumber: d.jobNumber || GENERAL_JOB, general: false });
  return html`<div class="overlay" @click=${backdrop}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="add-title" data-dialog="add" data-add-other>
      ${addHead(ctx, f, close)}
      <label class="big-field">What is it?<input name="title" autocomplete="off" data-autofocus placeholder="e.g. Check the thread gauges" .value=${f.title} @input=${set('title')}></label>
      <div class="big-field">How long will it take?
        <div class="time-pick"><input name="time" inputmode="decimal" aria-label="How long" .value=${f.time} @input=${set('time')}>
          <div class="seg two" role="group" aria-label="Minutes or hours">
            ${[['min', 'Minutes'], ['h', 'Hours']].map(([u, label]) => html`<button type="button" data-time-unit=${u} aria-pressed=${f.timeUnit === u ? 'true' : 'false'} @click=${() => { f.timeUnit = u; draw(); }}>${label}</button>`)}</div></div></div>
      <div class="big-field">Machine
        <div class="seg four" role="group" aria-label="Machine">
          ${[...MACHINES, UNASSIGNED].map((m) => html`<button type="button" data-pick-machine=${m} aria-pressed=${f.machine === m ? 'true' : 'false'} title=${m === UNASSIGNED ? 'Put it in Unassigned: choose its machine later' : nothing} @click=${() => { f.machine = m; draw(); }}>${m === UNASSIGNED ? 'Decide later' : m}</button>`)}
        </div></div>
      <div class="grid2">
        <label class="big-field">Job number (optional)<input name="job" autocomplete="off" placeholder="none" .value=${f.job} @input=${set('job')}></label>
        <label class="big-field">Assign to<select name="assignee" .value=${f.assignee} @change=${set('assignee')}>
          <option value="" ?selected=${!f.assignee}>${OPEN_LABEL}</option>
          ${activePeople(state).map((p) => html`<option value=${p.id} ?selected=${p.id === f.assignee}>${p.label}</option>`)}</select></label>
      </div>
      ${d.existing && d.jobNumber !== GENERAL_JOB ? html`<div class="note known" data-job-summary><strong>${d.jobNumber} · ${d.existing.partName}</strong></div>` : nothing}
      ${d.isNew ? html`<div class="note new" data-new-job><strong>New job ${d.jobNumber} is not in the library yet</strong><span>Enter its part name and it is saved as a new job.</span>
        <label class="field">Part name<input name="partName" placeholder="required" .value=${f.partName} @input=${set('partName')}></label></div>` : nothing}
      ${moreDetails(f, set, draw, preview)}
      <div class="est-box" data-est-box><div class="row"><span class="muted">Its number</span><span class="big" data-other-number>${d.mr}</span></div>
        <div class="muted">Given automatically; nothing is printed. ${d.minutes === null ? 'Its time' : fmtMinutes(d.minutes)} counts toward ${f.machine === UNASSIGNED ? 'the Unassigned total' : `the ${f.machine} line`}, not toward any job’s estimates.</div></div>
      <div class="form-error" role="alert" data-form-error>${f.saveError || (shown ? shown[1] : '')}</div>
      <div class="actions"><button class="btn" type="button" data-cancel-add @click=${cancel}>Cancel</button>
        <button class="btn primary" type="button" data-submit ?disabled=${f.busy} @click=${submit}>Add to ${f.machine}</button></div>
    </div></div>`;
}

/** The Add task dialog (admin). */
export function addTaskDialog(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const f = ui.add;
  if (isOtherForm(f)) return otherTaskDialog(ctx);
  const d = deriveAddForm(state, f);
  const set = (key) => (e) => { f[key] = e.target.value; f.touched[key] = true; draw(); };
  // Setups (1.6.0): which setups on which machine, one card per machine with any ticked.
  const pick = d.setupsJob ? (f.pick && f.pick.job === d.jobNumber ? f.pick : (f.pick = initPick(d.existing, f.machine))) : null;
  const cardMinutes = (g) => {
    const p = pick && pick[g];
    if (!p) return null;
    if (p.list) { const chosen = p.list.filter((x) => p.on.has(x.id)); return chosen.length ? setupsMinutes(chosen, d.parts || 0) : null; }
    return p.checked ? kindMinutes(d.existing, g, p.machine, d.parts || 0) : null;
  };
  const chosenGroups = pick ? ['atos', 'cmm'].filter((g) => pick[g] && (pick[g].list ? pick[g].on.size > 0 : pick[g].checked)) : [];
  if (pick && !chosenGroups.length) d.errors.push(['setups', 'Tick at least one setup.']);
  const shown = d.errors.find(([k]) => f.tried || f.touched[k] || k === 'setups');
  const { close, cancel, backdrop } = addClosing(ctx, f);
  const groupLabel = d.group === 'cmm' ? 'CMM' : d.group === 'atosC' ? 'Atos C' : 'Atos';
  const times = d.existing && timesFor(d.existing, f.machine);
  const cavField = html`<label class="field">Cavities<input name="cavities" inputmode="numeric" placeholder="required" .value=${f.cavities} @input=${set('cavities')}></label>`;
  async function submit() {
    f.tried = true;
    if (d.errors.length) { draw(); return; }
    f.busy = true; draw();
    try {
      if (d.needs === 'new') await app.saveJob(d.job);
      else {
        const patch = {
          ...(d.needs === 'missing-time' ? { [d.group]: d.job[d.group] } : {}),
          ...(d.needsCavities ? { cavities: d.job.cavities, partsPerShot: d.job.partsPerShot } : {}),
        };
        if (Object.keys(patch).length) await app.updateJob(d.jobNumber, patch);
      }
      if (pick) {
        const common = {
          jobNumber: d.jobNumber, parts: d.parts, reason: f.reason, reasonOther: f.reason === OTHER_REASON ? f.reasonOther.trim() : null,
          assignee: f.assignee || null, dueDate: f.dueDate || null, description: f.description, neededBy: f.neededBy || null, requestedBy: f.requestedBy,
          mr: f.mr || tagNumber(f.tagNo),
        };
        const cards = chosenGroups.map((g) => ({ machine: pick[g].machine, ...(pick[g].machine === UNASSIGNED ? { kind: g } : {}),
          ...(pick[g].list ? { setups: pick[g].list.filter((x) => pick[g].on.has(x.id)).map((x) => x.id) } : { plain: true }) }));
        const ids = await app.addRequest({ ...common, cards });
        if (f.fromMr) await app.markMrAdded(f.fromMr, ids);
        ui.add = null;
        ui.added = { id: ids[0], machine: cards[0].machine, more: ids.length - 1, at: Date.now() };
        draw();
        return;
      }
      const id = await app.addTask({
        machine: f.machine, jobNumber: d.jobNumber, parts: d.parts, reason: f.reason,
        reasonOther: f.reason === OTHER_REASON ? f.reasonOther.trim() : null, assignee: f.assignee || null,
        estimateOverrideMin: f.override.trim() ? Number(f.override) : null, job: d.job,
        dueDate: f.dueDate || null, description: f.description,
        neededBy: f.neededBy || null, requestedBy: f.requestedBy, mr: f.mr || tagNumber(f.tagNo),
      });
      if (f.fromMr) await app.markMrAdded(f.fromMr, [id]);
      ui.add = null;
      // Say where it went: on a long line it lands below the fold (C2A5). The note is drawn by the admin page.
      ui.added = { id, machine: f.machine, at: Date.now() };
    } catch (e) {
      f.busy = false;
      // No name on this PC (pass 2, #3): ask for it, keeping the form, instead of "(no-person)".
      if (e && e.code === 'no-person') ui.who = 'to-save';
      else f.saveError = saveErrorWords(e);
    }
    draw();
  }
  return html`<div class="overlay" @click=${backdrop}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="add-title" data-dialog="add">
      ${addHead(ctx, f, close)}
      ${f.fromMr ? html`<p class="status-note" data-add-from-mr>From tag photo <strong>${f.mr || 'with no number'}</strong>: check what was read, then add it.</p>` : nothing}
      ${pick ? nothing : html`<div class="big-field">Machine
        <div class="seg four" role="group" aria-label="Machine">
          ${MACHINES.map((m) => html`<button type="button" data-pick-machine=${m} aria-pressed=${f.machine === m ? 'true' : 'false'} @click=${() => { f.machine = m; draw(); }}>${m}</button>`)}
          <button type="button" data-pick-machine=${UNASSIGNED} aria-pressed=${f.machine === UNASSIGNED ? 'true' : 'false'} title="Put it in Unassigned: choose its machine later" @click=${() => { f.machine = UNASSIGNED; draw(); }}>Decide later</button>
        </div></div>`}
      ${f.fromMr ? html`<label class="big-field">Job number<input name="job" autocomplete="off" data-autofocus .value=${f.job} @input=${set('job')} placeholder="e.g. 2238"></label>` : html`<div class="grid2 job-tag">
        <label class="big-field">Job number<input name="job" autocomplete="off" data-autofocus .value=${f.job} @input=${set('job')} placeholder="e.g. 2238"></label>
        <label class="big-field">MR tag (optional)<input name="tagNo" autocomplete="off" .value=${f.tagNo} @input=${set('tagNo')} placeholder="e.g. MR-000123"></label></div>`}

      ${d.needs === 'ok' ? html`<div class="note known" data-job-summary>
        <strong>${d.jobNumber} · ${d.existing.partName} · ${cavitiesText(d.existing)}</strong>
        <span>${f.machine === UNASSIGNED
          ? (['atos', 'atosC', 'cmm'].filter((g) => d.existing[g] && Number(d.existing[g].minPerPart) > 0).map((g) => `${GROUP_LABEL[g]} ${d.existing[g].minPerPart} min a part`).join(' · ') || 'No machine times yet')
          : html`${d.group === 'cmm' ? 'CMM' : d.group === 'atosC' ? 'Atos C' : 'Atos (Q and C)'}: ${times.minPerPart} min a part · ${times.setupMin ? `${times.setupMin} min setup` : 'no setup'}`}</span></div>` : nothing}

      ${d.needs === 'missing-time' ? html`<div class="note missing" data-missing>
        <strong>Job ${d.jobNumber} (${d.existing.partName}) has no ${d.needsCavities ? `cavities or ${groupLabel} time` : `${groupLabel} time`} yet</strong>
        <span>Enter ${d.needsCavities ? 'them' : 'it'} once and ${d.needsCavities ? 'they are' : 'it is'} saved to the job for next time.</span>
        <div class="grid2">
          ${d.needsCavities ? cavField : nothing}
          ${d.needsCavities ? html`<span></span>` : nothing}
          ${f.machine === UNASSIGNED ? nothing : html`<label class="field">${groupLabel} min per part<input name="tpp" inputmode="decimal" placeholder="required" .value=${f.tpp} @input=${set('tpp')}></label>
          <label class="field">Setup min (optional)<input name="setup" inputmode="decimal" placeholder="none" .value=${f.setup} @input=${set('setup')}></label>`}
        </div></div>` : nothing}

      ${d.needs === 'ok' && d.needsCavities ? html`<div class="note missing" data-missing-cavities>
        <strong>Job ${d.jobNumber} (${d.existing.partName}) has no cavities set yet</strong>
        <span>Enter them once and they are saved to the job for next time.</span>
        <div class="grid2">${cavField}</div></div>` : nothing}

      ${d.needs === 'new' ? html`<div class="note new" data-new-job>
        <strong>New job ${d.jobNumber} is not in the library yet</strong>
        <span>Enter its details and it is saved as a new job.</span>
        <div class="grid2">
          <label class="field">Part name<input name="partName" placeholder="required" .value=${f.partName} @input=${set('partName')}></label>
          ${cavField}
          ${f.machine === UNASSIGNED ? nothing : html`<label class="field">${groupLabel} min per part<input name="tpp" inputmode="decimal" placeholder="required" .value=${f.tpp} @input=${set('tpp')}></label>
          <label class="field">Setup min (optional)<input name="setup" inputmode="decimal" placeholder="none" .value=${f.setup} @input=${set('setup')}></label>`}
        </div>
        ${f.machine === UNASSIGNED ? html`<span>Its machine times are asked for when it goes to a machine.</span>` : nothing}
        <span>Parts per shot starts equal to cavities; change it on the job later for a blocked cavity.</span></div>` : nothing}

      ${d.general ? html`<div class="note missing" data-general-job>
        <strong>0000 is for Task List items</strong>
        <span>Use a real job number for machine work, or add this as a Task List item instead.</span></div>` : nothing}

      <div class="big-field">Quantity
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <input name="qty" inputmode="numeric" aria-label="Quantity" style="flex:1;min-width:120px" .value=${f.qty} @input=${set('qty')}>
          <div class="seg two" role="group" aria-label="Quantity unit">
            ${['parts', 'shots'].map((u) => html`<button type="button" data-unit=${u} aria-pressed=${f.unit === u ? 'true' : 'false'} @click=${() => { f.unit = u; draw(); }}>${u === 'parts' ? 'Parts' : 'Shots'}</button>`)}
          </div></div>
        <span class="status-note" data-parts-line>${d.parts && f.unit === 'shots' ? `= ${d.parts} parts` : d.parts && d.job && d.job.partsPerShot ? shotsWords(d.parts, d.job.partsPerShot) : ''}</span>
      </div>
      <div class="grid2">
        <label class="big-field">Reason<select name="reason" .value=${f.reason} @change=${set('reason')}>
          ${[...state.reasons, OTHER_REASON].map((r) => html`<option value=${r} ?selected=${r === f.reason}>${r}</option>`)}</select></label>
        <label class="big-field">Assign to<select name="assignee" .value=${f.assignee} @change=${set('assignee')}>
          <option value="" ?selected=${!f.assignee}>${OPEN_LABEL}</option>
          ${activePeople(state).map((p) => html`<option value=${p.id} ?selected=${p.id === f.assignee}>${p.label}</option>`)}</select></label>
      </div>
      ${f.reason === OTHER_REASON ? html`<label class="big-field">Describe the reason<input name="reasonOther" .value=${f.reasonOther} @input=${set('reasonOther')}></label>` : nothing}
      ${moreDetails(f, set, draw, neededPreview(state, f, d))}
      ${pick ? setupsPicker(pick, d, draw, cardMinutes) : nothing}
      ${pick ? html`<div class="est-box" data-est-box>
        ${chosenGroups.map((g) => html`<div class="row" data-card-est=${g}><span class="muted">${pick[g].machine === UNASSIGNED ? `${KIND_LABEL[g]} card, decide later` : `${pick[g].machine} card`}${pick[g].list ? ` · ${pick[g].on.size} of ${pick[g].list.length} setups` : ''}</span><span class="big">${fmtMinutes(cardMinutes(g))}</span></div>`)}
        <div class="muted" data-est-math>${chosenGroups.length > 1 ? `One card per machine, linked: ${fmtMinutes(chosenGroups.reduce((sum, g) => sum + (cardMinutes(g) || 0), 0))} in all.` : 'Each setup: its setup time plus the parts at its pace.'}</div>
      </div>` : html`<div class="est-box" data-est-box>
        <div class="row"><span class="muted">Estimate${d.est.source === 'history' ? ' · from past runs' : d.est.source === 'override' ? ' · set by hand' : ''}</span><span class="big" data-est-text>${fmtMinutes(d.est.minutes)}</span></div>
        <div class="muted" data-est-math>${d.math}</div>
        ${d.histLine ? html`<div class="est-hist t-risk" data-est-history>${d.histLine.words} ·
          <button class="link-btn" data-use-history @click=${() => { f.override = String(d.histLine.min); draw(); }}>use ${fmtMinutes(d.histLine.min)}?</button></div>` : nothing}
        <label class="row muted est-override">Override for this task only<span class="unit-input"><input name="override" inputmode="numeric" placeholder="—" .value=${f.override} @input=${set('override')}><span aria-hidden="true">min</span></span></label>
      </div>`}
      <div class="form-error" role="alert" data-form-error>${f.saveError || (shown ? shown[1] : '')}</div>
      <div class="actions">
        <button class="btn" type="button" data-cancel-add @click=${cancel}>Cancel</button>
        <button class="btn primary" type="button" data-submit ?disabled=${f.busy} @click=${submit}>${pick ? (chosenGroups.length > 1 ? `Add ${chosenGroups.length} cards` : chosenGroups.length ? `Add to ${pick[chosenGroups[0]].machine}${pick[chosenGroups[0]].machine === UNASSIGNED ? '' : ' queue'}` : 'Add') : f.machine === UNASSIGNED ? 'Add to Unassigned' : `Add to ${f.machine} queue`}</button>
      </div>
    </div></div>`;
}
