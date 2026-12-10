import { html, nothing } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { TASK_LIST, GENERAL_JOB, GENERAL_JOB_NAME, OPEN_LABEL } from '../core/constants.js';
import { itemJobInfo } from '../core/jobs.js';
import { orderQueue, isDone, canMove } from '../core/tasks.js';
import { dueState, validDueDate, DUE_MIN, DUE_MAX } from '../core/cards.js';
import { repeatProblem, REPEAT_PROBLEM } from '../core/repeat.js';
import { nameOf, cardTags, todayIso, shortDate, jobLine, activePeople, statusLabel, doneByText, panelNotice } from './shared.js';
import { upIcon, downIcon, closeIcon, checkIcon, openIcon, gripIcon } from './icons.js';

export function newItemForm(state, assignee = '') {
  // The job number starts blank (blank = 0000, odd jobs), so typing never makes "00002238".
  return { title: '', jobNumber: '', newJobPart: '', description: '', dueDate: '', assignee, repeatOn: false, every: '90', unit: 'days', from: 'completion', tried: false };
}

/**
 * The hint under a Task List job number box: the job's name, or for a number not in the library
 * "Did you mean 2238 · Gear?" (with a button to use it) and/or "New job — not in the Job library yet".
 * j: itemJobInfo(); onUse(jobNumber) switches to a suggested job; onNotSame() says the typed one is really new.
 */
export function jobHint(state, j, { notSame, onUse, onNotSame }) {
  const name = (job) => `${job.jobNumber} · ${job.partName}`;
  if (!j.isNew) return html`<span class="status-note" data-job-hint>${j.known ? j.known.partName : GENERAL_JOB_NAME}</span>`;
  if (j.zeros && !notSame) {
    return html`<div class="job-suggest" data-job-hint data-did-you-mean><span>Did you mean <strong>${name(j.zeros)}</strong>?</span>
      <span class="job-suggest-actions"><button class="btn small primary" type="button" data-use-job=${j.zeros.jobNumber} @click=${() => onUse(j.zeros.jobNumber)}>Use ${j.zeros.jobNumber}</button>
      <button class="link-btn" type="button" data-not-same @click=${onNotSame}>No, ${j.jn} is a different job</button></span></div>`;
  }
  const others = j.similar.filter((x) => !(notSame && x.why === 'zeros'));
  return html`<span class="status-note" data-job-hint>New job — not in the Job library yet</span>
    ${others.length ? html`<div class="job-suggest" data-did-you-mean><span>Did you mean ${others.slice(0, 2).map((x, i) => html`${i ? ' or ' : ''}<button class="link-btn inline" type="button" data-use-job=${x.job.jobNumber} @click=${() => onUse(x.job.jobNumber)}>${name(x.job)}</button>`)}?</span></div>` : nothing}`;
}

/** "Add job 2283 · Cover to the Job library for everyone?" before a Task List item adds a new job. */
export function newJobConfirm(j, part, { onYes, onNo, yesLabel }) {
  return html`<div class="note missing" role="alert" data-new-job-confirm>
    <strong>Add job ${j.jn}${part ? ` · ${part}` : ''} to the Job library for everyone?</strong>
    <span>Job ${j.jn} isn't in the library yet. Check the number: once added, every PC sees it.</span>
    <div class="controls"><button class="btn small primary" type="button" data-confirm-new-job @click=${onYes}>${yesLabel}</button>
      <button class="btn small" type="button" data-cancel-new-job @click=${onNo}>Go back and check</button></div></div>`;
}

/**
 * Every / Unit / Counted from fields of a repeat rule, used by the Add item dialog and the card panel.
 * f holds {every, unit, from} as typed; set(key) returns the input handler for that field.
 */
export function repeatFields(f, set) {
  return html`<div class="controls" data-repeat-fields>
    <label class="field">Every<input name="every" inputmode="numeric" style="width:80px" .value=${f.every} @input=${set('every')}></label>
    <label class="field">Unit<select name="unit" .value=${f.unit} @change=${set('unit')}>${['days', 'weeks', 'months'].map((u) => html`<option value=${u} ?selected=${u === f.unit}>${u}</option>`)}</select></label>
    <label class="field">Counted from<select name="from" .value=${f.from} @change=${set('from')}>
      <option value="completion" ?selected=${f.from === 'completion'}>when it's completed</option>
      <option value="due" ?selected=${f.from === 'due'}>the due date (fixed schedule)</option></select></label>
  </div>`;
}

/** The repeat rule typed into repeatFields, and what is wrong with it (null when fine). */
export function repeatFromFields(f, dueDate) {
  const every = /^\d+$/.test(String(f.every).trim()) ? Number(f.every) : NaN;
  const repeat = { every, unit: f.unit, from: f.from };
  const problem = repeatProblem(repeat, dueDate);
  return { repeat, error: problem ? REPEAT_PROBLEM[problem] : null };
}

const itemTyped = (f) => Boolean(f && ((f.title || '').trim() || (f.description || '').trim()));

/**
 * Close the Add item form without losing what was typed: it is kept for the person using the PC and comes back
 * the next time they open Add item (another person on a shared PC gets an empty form).
 */
export function putItemAway(ui, who) {
  const f = ui.addItem;
  if (f && who && itemTyped(f)) { f.keepOpenNote = false; (ui.itemDrafts ||= {})[who] = f; }
  ui.addItem = null;
}

/** The Add item form: this person's unsaved one if there is one, else a new one. */
export function openItemForm(ui, state, assignee = '') {
  const me = state.me.userId;
  const kept = me && ui.itemDrafts && ui.itemDrafts[me];
  if (kept) { delete ui.itemDrafts[me]; kept.restored = true; return kept; }
  return newItemForm(state, assignee);
}

/** Add a Task List item (admin: for anyone; team: for themselves). */
export function addItemDialog(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const f = ui.addItem;
  const admin = app.role === 'admin';
  const set = (k) => (e) => {
    f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'jobNumber' || k === 'newJobPart') f.confirmNewJob = false;
    draw();
  };
  const j = itemJobInfo(state.jobs, f.jobNumber, f.newJobPart);
  const jn = j.jn;
  const notSame = f.notSameFor === jn;
  const askZeros = j.isNew && j.zeros && !notSame;
  const newJob = j.isNew && !askZeros;
  const rep = f.repeatOn ? repeatFromFields(f, f.dueDate || null) : { repeat: null, error: null };
  const error = !f.title.trim() ? 'Give it a title.'
    : askZeros ? `Job ${jn} isn't in the Job library. Use ${j.zeros.jobNumber}, or say ${jn} is a different job.`
    : newJob && !f.newJobPart.trim() ? `Job ${jn} is new: enter its part name.`
    : !validDueDate(f.dueDate || null) ? 'That due date is not a real date: pick it again, or leave it blank.'
    : rep.error;
  // Close (×, Esc) keeps what was typed for this person; Cancel throws it away; a tap beside the form does
  // nothing while something is typed (it is too easy to do by accident on a tablet).
  const close = () => { putItemAway(ui, state.me.userId); draw(); };
  const cancel = () => { ui.addItem = null; draw(); };
  const backdrop = (e) => {
    if (e.target !== e.currentTarget) return;
    if (itemTyped(f)) { f.keepOpenNote = true; draw(); return; }
    close();
  };
  const submit = (confirmed = false) => {
    f.tried = true;
    if (error || f.busy) { draw(); return; }
    // A new job number goes into the shared Job library: ask first, so a slip doesn't add a job for everyone.
    if (newJob && !confirmed) { f.confirmNewJob = true; draw(); return; }
    f.confirmNewJob = false;
    const assignee = admin ? (f.assignee || null) : state.me.userId;
    f.busy = true; draw();
    // The dialog closes only once the item is saved: if the save needs a name first ("Who are you?"),
    // or fails, what was typed is still here to try again.
    run(app.addTaskListItem({
      title: f.title, jobNumber: jn, newJobPart: newJob ? f.newJobPart.trim() : null, description: f.description, dueDate: f.dueDate || null, assignee,
      repeat: rep.repeat,
    }).then(() => { if (ui.addItem === f) ui.addItem = null; draw(); }).finally(() => { f.busy = false; }));
  };
  const people = activePeople(state);
  return html`<div class="overlay" @click=${backdrop}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="item-title" data-dialog="item">
      <div class="top"><h2 id="item-title">Add Task List item</h2><button class="icon-btn" aria-label="Close" @click=${close}>${closeIcon}</button></div>
      ${panelNotice(ctx)}
      ${f.restored ? html`<p class="status-note" data-item-restored>What you typed before is back.</p>` : nothing}
      ${f.keepOpenNote && itemTyped(f) ? html`<p class="form-error" role="alert" data-keep-open>What you typed isn't saved yet, so the form stayed open. Use Add item, or Close to keep it for later, or Cancel to throw it away.</p>` : nothing}
      <label class="big-field">Title<input name="title" data-autofocus .value=${f.title} @input=${set('title')} placeholder="e.g. Calibrate height gauge"></label>
      <div class="grid2">
        <div class="big-field"><label class="big-field">Job number<input name="jobNumber" inputmode="numeric" placeholder="${GENERAL_JOB} = odd jobs" .value=${f.jobNumber} @input=${set('jobNumber')}></label>
          ${jobHint(state, j, {
            notSame,
            onUse: (n) => { f.jobNumber = n; f.confirmNewJob = false; draw(); },
            onNotSame: () => { f.notSameFor = jn; draw(); },
          })}</div>
        ${newJob ? html`<label class="big-field">Part name (new job)<input name="newJobPart" .value=${f.newJobPart} @input=${set('newJobPart')} placeholder="e.g. Cover"></label>` : html`<div></div>`}
      </div>
      <label class="big-field">Description<textarea name="description" rows="4" .value=${f.description} @input=${set('description')}></textarea></label>
      <div class="grid2">
        <label class="big-field">Due date (optional)<input name="dueDate" type="date" min=${DUE_MIN} max=${DUE_MAX} .value=${f.dueDate} @input=${set('dueDate')}></label>
        ${admin ? html`<label class="big-field">Assign to<select name="assignee" .value=${f.assignee} @change=${set('assignee')}>
          <option value="" ?selected=${!f.assignee}>${OPEN_LABEL}</option>${people.map((p) => html`<option value=${p.id} ?selected=${p.id === f.assignee}>${p.label}</option>`)}</select></label>`
          : html`<div class="big-field">For<span class="status-note" data-item-for>${state.me.userId ? `${nameOf(state, state.me.userId)} (you)` : 'You: choose who you are to add it'}</span></div>`}
      </div>
      <label class="check"><input type="checkbox" name="repeatOn" .checked=${f.repeatOn} @change=${set('repeatOn')}> Repeat</label>
      ${f.repeatOn ? repeatFields(f, set) : nothing}
      <div class="form-error" role="alert" data-form-error>${f.tried && error ? error : ''}</div>
      ${f.confirmNewJob && newJob && !error ? newJobConfirm(j, f.newJobPart.trim(), {
        yesLabel: 'Add the job and the item', onYes: () => submit(true), onNo: () => { f.confirmNewJob = false; draw(); },
      }) : nothing}
      <div class="actions"><button class="btn" data-cancel-item @click=${cancel}>Cancel</button><button class="btn primary" data-submit-item ?disabled=${f.busy || (f.confirmNewJob && newJob && !error)} @click=${() => submit()}>Add item</button></div>
    </div></div>`;
}

function itemCard(ctx, t, { canMove: movable, list = [] }) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const done = isDone(t, state.completions).done;
  const open = () => { ui.card = { id: t.id }; draw(); };
  return html`<article class="card item draggable ${dueState(t, todayIso(), state.completions) || ''}" data-item=${t.id} data-status=${done ? 'done' : t.status}
      data-urgent=${t.urgent ? 'true' : 'false'} data-drag=${t.id} data-drag-kind="item" data-flip=${t.id} aria-label=${t.title}>
    <div class="mover">
      <span class="grip" title="Drag to move or reassign" aria-hidden="true">${gripIcon}</span>
      ${movable ? html`
      <button class="icon-btn" data-up aria-label=${`Move ${t.title} up`} ?disabled=${!canMove(list, TASK_LIST, t.id, -1)} @click=${() => run(app.move(t.id, -1))}>${upIcon}</button>
      <button class="icon-btn" data-down aria-label=${`Move ${t.title} down`} ?disabled=${!canMove(list, TASK_LIST, t.id, 1)} @click=${() => run(app.move(t.id, 1))}>${downIcon}</button>` : nothing}</div>
    <div class="card-main">
      <div class="card-top"><button class="card-open" data-open-card @click=${() => { ui.card = { id: t.id }; draw(); }}><strong>${t.title}</strong></button>
        <span class="chip ${done ? 'done' : t.status}">${done ? 'Done' : statusLabel(t)}</span>
        ${t.urgent ? html`<span class="chip urgent">Urgent</span>` : nothing}</div>
      <div class="card-job" data-item-job>${jobLine(state, t)}</div>
      ${t.description ? html`<div class="card-sub desc-preview">${t.description.split('\n')[0]}</div>` : nothing}
      <div class="tags">${cardTags(state, t, { unread: app.isUnread(t.id) })}<span class="tag">Assigned ${shortDate(t.createdAt)}</span></div>
      <div class="controls card-actions">
        <button class="btn small complete-sm" data-item-complete aria-label=${`Mark ${t.title} complete`} @click=${() => run(app.setStatus(t.id, 'done'))}>${checkIcon} Mark complete</button>
        <button class="btn small" data-open-details aria-label=${`Details of ${t.title}`} @click=${open}>${openIcon} Details</button>
      </div>
    </div></article>`;
}

/** Admin Task List tab: grouped by person (Unassigned first), manual order or "Sort by due date". */
export function taskListView(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const v = (ui.tl ||= { person: '', byDue: false });
  const items = state.tasks.filter((t) => t.machine === TASK_LIST && !isDone(t, state.completions).done);
  // Finished but not yet moved to History (that happens overnight): listed under each person, with Reopen.
  const finished = state.tasks.filter((t) => t.machine === TASK_LIST && isDone(t, state.completions).done);
  const people = activePeople(state);
  const groups = [{ id: null, label: OPEN_LABEL }, ...people.map((p) => ({ id: p.id, label: p.label }))]
    .filter((g) => !v.person || g.id === v.person || (v.person === 'open' && g.id === null));
  const order = (list) => (v.byDue
    ? [...list].sort((a, b) => (a.dueDate || '9999') .localeCompare(b.dueDate || '9999'))
    : orderQueue(list, TASK_LIST));
  return html`<section class="panel">
    <div class="panel-head"><h2>Task List</h2>
      <div class="controls">
        <label class="field">Person<select name="tlPerson" .value=${v.person} @change=${(e) => { v.person = e.target.value; draw(); }}>
          <option value="">Everyone</option><option value="open">${OPEN_LABEL}</option>${people.map((p) => html`<option value=${p.id}>${p.label}</option>`)}</select></label>
        <label class="check"><input type="checkbox" data-sort-due .checked=${v.byDue} @change=${(e) => { v.byDue = e.target.checked; draw(); }}> Sort by due date</label>
      </div></div>
    <div class="board">${groups.map((g) => {
      const mine = order(items.filter((t) => (t.assignee || null) === g.id));
      const doneHere = finished.filter((t) => (t.assignee || null) === g.id);
      return html`<section class="col" data-tl-group=${g.id || 'open'} data-drop=${g.id || 'open'} data-drop-kind="item">
        <div class="col-head"><h2>${g.label}</h2><span class="col-meta">${mine.length} to do · ${mine.filter((t) => dueState(t, todayIso(), state.completions) === 'overdue').length} overdue</span></div>
        ${repeat(mine, (t) => t.id, (t) => itemCard(ctx, t, { canMove: !v.byDue, list: mine }))}
        ${mine.length ? nothing : html`<div class="empty">Nothing here.</div>`}
        ${doneHere.length ? html`<div class="done-list" data-done><div class="label">Done</div>
          ${doneHere.map((t) => html`<div class="done-row" data-done-item=${t.id}><span>${t.title} · ${doneByText(state, t, isDone(t, state.completions).by)}</span>
            <button class="link-btn" data-reopen @click=${() => ctx.run(app.reopen(t.id))}>Reopen</button></div>`)}</div>` : nothing}
      </section>`;
    })}</div>
  </section>`;
}

export { itemCard };
