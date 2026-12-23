import { html, nothing } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { TASK_LIST, GENERAL_JOB, GENERAL_JOB_NAME, OPEN_LABEL, OTHER_REASON } from '../core/constants.js';
import { itemJobInfo } from '../core/jobs.js';
import { orderQueue, isDone, canMove } from '../core/tasks.js';
import { dueState, validDueDate, DUE_MIN, DUE_MAX } from '../core/cards.js';
import { repeatProblem, REPEAT_PROBLEM } from '../core/repeat.js';
import { titleView, reasonText, nameOf, todayIso, shortDate, jobLine, activePeople, statusLabel, doneByText, panelNotice, avatar, clipCount, outsideClick } from './shared.js';
import { linkedIds } from '../core/itemLinks.js';
import { repeatLabel } from '../core/repeat.js';
import { closeIcon, ico } from './icons.js';
import { menuTrigger, menuList, menuPage, menuGo, isOpen } from './menu.js';
import { linkPicker, linkedList, refOf, jobsOf, refLink, focusPicker } from './itemLinks.js';
import { mySpace, spaceDialogs, customizeButton } from './mySpace.js';
import { newFinishedFilter, finishedItems, finishedFilters, finishedTable, periodLabel } from './finished.js';
import { oneFlag, completeWithUndo, undoNote } from './board.js';

export function newItemForm(state, assignee = '') {
  // The job number starts blank (blank = 0000, odd jobs), so typing never makes "00002238".
  return { title: '', jobNumber: '', newJobPart: '', description: '', dueDate: '', assignee, reason: '', reasonOther: '', linked: [], linkPick: null, repeatOn: false, every: '90', unit: 'days', from: 'completion', tried: false };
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

const itemTyped = (f) => Boolean(f && ((f.linked || []).length || (f.title || '').trim() || (f.description || '').trim()));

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
    : f.reason === OTHER_REASON && !f.reasonOther.trim() ? 'Describe the reason.'
    : rep.error;
  // Close (×, Esc) keeps what was typed for this person; Cancel throws it away; a tap beside the form does
  // nothing while something is typed (it is too easy to do by accident on a tablet).
  const close = () => { putItemAway(ui, state.me.userId); draw(); };
  const cancel = () => { ui.addItem = null; draw(); };
  const backdrop = (e) => {
    if (!outsideClick(e)) return;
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
      repeat: rep.repeat, reason: f.reason || null, reasonOther: f.reason === OTHER_REASON ? f.reasonOther : null, linkedJobs: f.linked,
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
      <div class="big-field" data-item-reasons>Reason (optional)<div class="pills" role="group" aria-label="Reason">${[...state.itemReasons, OTHER_REASON].map((r) => html`<button type="button" class="pill" data-pick-reason=${r}
          aria-pressed=${f.reason === r ? 'true' : 'false'} @click=${() => { f.reason = f.reason === r ? '' : r; draw(); if (f.reason === OTHER_REASON) setTimeout(() => { const el = document.querySelector('input[name="itemReasonOther"]'); if (el) el.focus(); }, 0); }}>${r === OTHER_REASON ? 'Other…' : r}</button>`)}</div>
        ${f.reason === OTHER_REASON ? html`<input name="itemReasonOther" aria-label="Describe the reason" placeholder="Describe the reason" .value=${f.reasonOther} @input=${set('reasonOther')}>` : nothing}</div>
      <div class="big-field" data-item-links>Machine jobs (optional)<div class="links-row">${linkedList(ctx, f.linked.map((id) => refOf(state, id)).filter(Boolean), { onRemove: (id) => { f.linked = f.linked.filter((x) => x !== id); draw(); } })}
          ${f.linkPick ? nothing : html`<button type="button" class="btn small" data-link-job @click=${() => { f.linkPick = { q: '' }; draw(); focusPicker(); }}>${ico('link', 14)} ${f.linked.length ? 'Link another…' : 'Link a machine job…'}</button>`}</div>
        ${f.linkPick ? linkPicker(ctx, { want: 'jobs', jobNumber: jn, taken: f.linked, pick: f.linkPick, onClose: () => { f.linkPick = null; draw(); },
          onPick: (id) => {
            f.linked = [...f.linked, id]; f.linkPick = null;
            // No job number typed yet: the item takes the linked job's.
            const ref = refOf(state, id);
            if (!f.jobNumber.trim() && ref) f.jobNumber = ref.x.jobNumber;
            draw();
          } }) : nothing}</div>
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

/** Alt+↑ / Alt+↓ on a Task List row moves it (as Move up / Move down in its "⋯" menu do). */
const altMove = (ctx, t, movable) => (e) => {
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  if (e.target.closest && e.target.closest('[data-menu]')) return;
  e.preventDefault();
  if (movable) ctx.run(ctx.app.move(t.id, e.key === 'ArrowUp' ? -1 : 1));
};

/** A Task List item's "⋯" menu: Open details, Start / Pause / Resume, Assign to…, Move up / down, Delete…. */
function itemMenu(ctx, t, { movable, list }) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const id = `item:${t.id}`;
  const page = menuPage(ui, id);
  if (!page) return nothing;
  const name = t.title;
  if (page === 'assign') {
    const people = activePeople(state, t.assignee);
    return menuList(ctx, id, [
      { label: '← Back', attr: 'data-menu-back', page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'main') },
      'sep',
      { heading: `Assign ${name} to` },
      { label: OPEN_LABEL, attr: 'data-assign-to', value: '', checked: !t.assignee, icon: avatar(state, null, { label: false }), onSelect: () => run(app.setAssignee(t.id, null)) },
      ...people.map((p) => ({ label: p.label, attr: 'data-assign-to', value: p.id, checked: t.assignee === p.id, icon: avatar(state, p.id), onSelect: () => run(app.setAssignee(t.id, p.id)) })),
    ], { cls: 'card-menu', label: `Assign ${name} to` });
  }
  const statusItems = t.status === 'in_progress'
    ? [{ label: 'Pause', icon: ico('pause'), attr: 'data-menu-status', value: 'paused', onSelect: () => run(app.setStatus(t.id, 'paused')) }]
    : t.status === 'paused'
      ? [{ label: 'Resume', icon: ico('play'), attr: 'data-menu-status', value: 'in_progress', onSelect: () => run(app.setStatus(t.id, 'in_progress')) }]
      : [{ label: 'Start', icon: ico('play'), attr: 'data-menu-status', value: 'in_progress', sub: 'In progress', onSelect: () => run(app.setStatus(t.id, 'in_progress')) }];
  const confirming = ui.confirmDelete === t.id;
  const extra = confirming ? html`<div class="menu-confirm confirm" role="alertdialog" aria-label=${`Delete ${name}?`} data-confirm-id=${`delete-item-${t.id}`} data-return-to="data-delete">
      <span>Delete this item?</span>
      <span class="menu-confirm-btns"><button class="btn small danger" data-confirm-delete @click=${(e) => { e.stopPropagation(); ui.confirmDelete = null; ui.menu = null; run(app.deleteTask(t.id)); }}>Delete item</button>
      <button class="btn small" data-confirm-cancel @click=${(e) => { e.stopPropagation(); ui.confirmDelete = null; draw(); }}>Cancel</button></span></div>` : nothing;
  const sortNote = movable ? null : 'Off while sorted by due date';
  return menuList(ctx, id, [
    { label: 'Open details', icon: ico('open'), attr: 'data-open-details', aria: `Details of ${name}`, onSelect: () => { ui.card = { id: t.id }; draw(); } },
    'sep',
    ...statusItems,
    { label: 'Assign to…', icon: ico('user'), attr: 'data-assign-menu', sub: t.assignee ? nameOf(state, t.assignee) : OPEN_LABEL, page: true, keepOpen: true, onSelect: () => menuGo(ctx, 'assign') },
    'sep',
    { label: 'Move up', icon: ico('arrow'), attr: 'data-up', aria: `Move ${name} up`, sub: sortNote || 'Alt ↑', keepOpen: true, disabled: !movable || !canMove(list, TASK_LIST, t.id, -1), onSelect: () => run(app.move(t.id, -1)) },
    { label: 'Move down', icon: ico('down'), attr: 'data-down', aria: `Move ${name} down`, sub: sortNote ? '' : 'Alt ↓', keepOpen: true, disabled: !movable || !canMove(list, TASK_LIST, t.id, 1), onSelect: () => run(app.move(t.id, 1)) },
    'sep',
    { label: 'Delete…', icon: ico('trash'), attr: 'data-delete', aria: `Delete ${name}`, danger: true, keepOpen: true, onSelect: () => { ui.confirmDelete = t.id; draw(); } },
  ], { cls: 'card-menu', label: `${name}: actions`, extra });
}

/**
 * A Task List item: one quiet row like the board's waiting rows — a round Mark complete button, the title, one meta line
 * (job, due date, repeat, files, comments), at most one flag (Urgent, then Overdue / Due today) and a "⋯" menu.
 */
function itemCard(ctx, t, { canMove: movable, list = [] }) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const done = isDone(t, state.completions).done;
  const ds = dueState(t, todayIso(), state.completions);
  const n = (state.comments || []).filter((c) => c.taskId === t.id).length;
  const status = done ? 'Done' : statusLabel(t);
  const working = !done && (t.status === 'in_progress' || t.status === 'paused');
  const open = isOpen(ui, `item:${t.id}`);
  const dot = (x) => [html`<span class="dotsep" aria-hidden="true"> · </span>`, x];
  // The job is the colored tag in the title (its name on hover); screen readers get it in full.
  const bits = [
    t.dueDate && !ds ? html`<span data-due>Due ${shortDate(t.dueDate)}</span>` : null,
    t.repeat ? html`<span data-repeat title=${repeatLabel(t.repeat)}>↻ ${repeatLabel(t.repeat)}</span>` : null,
    clipCount(t) !== nothing ? clipCount(t, ctx) : null,
    n ? html`<span data-comment-count title=${`${n} comment${n === 1 ? '' : 's'}`}>${ico('comment', 13)}${n}<span class="sr-only"> comment${n === 1 ? '' : 's'}</span></span>` : null,
  ].filter(Boolean);
  return html`<article class="row item draggable ${ds || ''} ${open ? 'menu-open' : ''}" data-item=${t.id} data-status=${done ? 'done' : t.status}
      data-urgent=${t.urgent ? 'true' : 'false'} data-drag=${t.id} data-drag-kind="item" data-flip=${t.id} aria-label=${`${t.title}, ${status}`} @keydown=${altMove(ctx, t, movable)}>
    <span class="grip" title="Drag to move or reassign" aria-hidden="true">${ico('grip')}</span>
    <button class="tick" data-item-complete aria-label=${`Mark ${t.title} complete`} title="Mark complete" @click=${() => completeWithUndo(ctx, t)}>${ico('check', 14)}</button>
    <div class="rmain"><div class="r1"><button class="card-open title" data-open-card @click=${() => { ui.card = { id: t.id }; draw(); }}>${titleView(state, t)}</button>${app.isUnread(t.id) && !done ? html`<span class="new-label" data-unread title="A new comment, or given to you, in the last two days">New</span>` : nothing}</div>
      <div class="meta tags"><span class="sr-only" data-item-job>${jobLine(state, t)}${bits.length ? ' · ' : ''}</span>${reasonText(t) ? html`<span class="reason-chip" data-item-reason-chip>${reasonText(t)}</span>` : nothing}${jobsOf(state, t).map((r) => html`${refLink(ctx, r)} `)}${bits.map((b, i) => (i ? dot(b) : b))}${bits.length || reasonText(t) || linkedIds(t).length ? nothing : t.description ? html`<span class="desc-preview">${t.description.split('\n')[0]}</span>` : t.dueDate ? nothing : html`<span>No due date</span>`}</div></div>
    <div class="rside">${working ? html`<span class="state-word ${t.status === 'in_progress' ? 'run' : ''}"><span class="dot ${t.status === 'in_progress' ? 'run' : 'hollow'}" aria-hidden="true"></span>${status}</span>` : nothing}
      <span class="chip ${done ? 'done' : t.status} sr-only">${status}</span>${oneFlag(state, t, null)}
      ${menuTrigger(ctx, `item:${t.id}`, { attr: 'data-item-menu', value: t.id, label: `${t.title}: actions`, content: ico('kebab') })}</div>
    ${itemMenu(ctx, t, { movable, list })}
  </article>`;
}

/** Admin Task List tab: grouped by person (Unassigned first), manual order or "Sort by due date". */
export function taskListView(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const v = (ui.tl ||= { person: '', byDue: false });
  const doneOpen = (v.doneOpen ||= {});
  const items = state.tasks.filter((t) => t.machine === TASK_LIST && !isDone(t, state.completions).done);
  // Finished but not yet moved to History (that happens overnight): listed under each person, with Reopen.
  const finished = state.tasks.filter((t) => t.machine === TASK_LIST && isDone(t, state.completions).done);
  const people = activePeople(state);
  const groups = [{ id: null, label: OPEN_LABEL }, ...people.map((p) => ({ id: p.id, label: p.label }))]
    .filter((g) => !v.person || g.id === v.person || (v.person === 'open' && g.id === null));
  const order = (list) => (v.byDue
    ? [...list].sort((a, b) => (a.dueDate || '9999') .localeCompare(b.dueDate || '9999'))
    : orderQueue(list, TASK_LIST));
  const sw = html`<div class="seg two tl-switch" role="group" aria-label="Show">${[['todo', 'To do'], ...(state.me.userId ? [['mine', 'My list']] : []), ['finished', 'Finished']].map(([k, label]) => html`<button data-tl-view=${k} aria-pressed=${(v.view || 'todo') === k ? 'true' : 'false'}
      @click=${() => { v.view = k; draw(); }}>${label}</button>`)}</div>`;
  // The lead's own space (1.14.0): their buckets and layout. The shared Task List below stays standard for everyone.
  if (v.view === 'mine' && state.me.userId) {
    const space = mySpace(ctx, { me: state.me.userId, finishedButton: false });
    return html`${undoNote(ctx)}<section class="screen tl-page my-list" data-task-list="mine">
      <div class="screen-head"><div><h2>My list</h2><p class="screen-sub">${space.nOpen} to do · machine jobs and Task List items given to you</p></div>${sw}
        <div class="filter-bar">${customizeButton(ctx)}</div></div>
      ${space.view}${spaceDialogs(ctx)}</section>`;
  }
  if (v.view === 'finished') {
    const f = (v.fin ||= newFinishedFilter());
    const rows = finishedItems(state, f);
    return html`${undoNote(ctx)}<section class="screen tl-page" data-task-list="finished">
      <div class="screen-head"><div><h2>Task List</h2><p class="screen-sub" data-finished-sub>${rows.length} finished · ${periodLabel(f)}</p></div>${sw}
        <div class="filter-bar" role="group" aria-label="Filter finished items">${finishedFilters(ctx, f)}</div></div>
      ${finishedTable(ctx, rows)}</section>`;
  }
  const overdueAll = items.filter((t) => dueState(t, todayIso(), state.completions) === 'overdue').length;
  return html`${undoNote(ctx)}<section class="screen tl-page" data-task-list>
    <div class="screen-head"><div><h2>Task List</h2>
      <p class="screen-sub">${items.length} to do${overdueAll ? html` · <span class="t-late">${overdueAll} overdue</span>` : nothing}${finished.length ? ` · ${finished.length} done, moving to History overnight` : ''}</p></div>${sw}
      <div class="filter-bar" role="group" aria-label="Show">
        <label class="fb-field"><span>Person</span><select name="tlPerson" .value=${v.person} @change=${(e) => { v.person = e.target.value; draw(); }}>
          <option value="">Everyone</option><option value="open">${OPEN_LABEL}</option>${people.map((p) => html`<option value=${p.id}>${p.label}</option>`)}</select></label>
        <label class="fb-check"><input type="checkbox" data-sort-due .checked=${v.byDue} @change=${(e) => { v.byDue = e.target.checked; draw(); }}> Sort by due date</label>
      </div></div>
    <div class="tl-grid">${groups.map((g) => {
      const key = g.id || 'open';
      const mine = order(items.filter((t) => (t.assignee || null) === g.id));
      const doneHere = finished.filter((t) => (t.assignee || null) === g.id);
      const late = mine.filter((t) => dueState(t, todayIso(), state.completions) === 'overdue').length;
      const showDone = Boolean(doneOpen[key]);
      return html`<section class="col bcol tl-col" data-tl-group=${key} data-drop=${key} data-drop-kind="item" aria-label=${`${g.label}: Task List`}>
        <div class="col-head"><div class="col-title"><h2>${g.label}</h2>${g.id ? avatar(state, g.id) : nothing}</div>
          <div class="col-sub col-meta">${mine.length} to do${late ? html` · <span class="t-late">${late} overdue</span>` : nothing}</div></div>
        ${repeat(mine, (t) => t.id, (t) => itemCard(ctx, t, { canMove: !v.byDue, list: mine }))}
        ${mine.length ? nothing : html`<div class="empty">Nothing here.</div>`}
        ${doneHere.length ? html`<div class="done-list" data-done>
          <button class="done-toggle" data-done-toggle=${key} aria-expanded=${showDone ? 'true' : 'false'} @click=${() => { doneOpen[key] = !showDone; draw(); }}>
            <span class="chev ${showDone ? 'open' : ''}" aria-hidden="true">${ico('chev', 12)}</span>Done <span class="count">${doneHere.length}</span></button>
          ${showDone ? doneHere.map((t) => html`<div class="done-row" data-done-item=${t.id}><span>${titleView(state, t)} · ${doneByText(state, t, isDone(t, state.completions).by)}</span>
            <button class="link-btn" data-reopen aria-label=${`Reopen ${t.title}`} @click=${() => ctx.run(app.reopen(t.id))}>Reopen</button></div>`) : nothing}</div>` : nothing}
      </section>`;
    })}</div>
  </section>`;
}

export { itemCard };
