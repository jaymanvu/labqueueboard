import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { TASK_LIST, GENERAL_JOB, OPEN_LABEL } from '../core/constants.js';
import { itemJobInfo } from '../core/jobs.js';
import { canEditField, canSetProgress, validDueDate, DUE_MIN, DUE_MAX } from '../core/cards.js';
import { isDone } from '../core/tasks.js';
import { fmtClock } from '../core/format.js';
import { repeatLabel, sameRepeat } from '../core/repeat.js';
import { nameOf, cardTitle, shortDate, dateLabel, cardTags, jobLine, activePeople, plural, statusLabel, doneByText, forecastFor, riskChip, progressControls, DUE_HINT, NEEDED_HINT } from './shared.js';
import { repeatFields, repeatFromFields, jobHint, newJobConfirm } from './taskList.js';
import { closeIcon, checkIcon, editIcon } from './icons.js';
import { canEditLinks } from '../core/links.js';
import { filesSection } from './links.js';
import { savedSelect } from './select.js';
import { panelNotice } from './shared.js';

const stamp = (iso) => (iso ? `${shortDate(iso)} ${fmtClock(new Date(iso))}` : '');

/** Card detail: dates, description (with clash notice), repeat, due-date history and comments. */
export function cardDetail(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const c = ui.card;
  const t = state.tasks.find((x) => x.id === c.id);
  const close = () => { ui.card = null; draw(); };
  if (!t) { ui.card = null; return nothing; }
  // Comment drafts belong to a person and a card: closing the panel keeps them, and another person on a shared
  // PC never sees (or sends) them. They come back when the same person opens the same card.
  const drafts = (ui.drafts ||= {});
  const dkey = `${state.me.userId || ''}|${t.id}`;
  const draft = drafts[dkey] || '';
  const setDraft = (v) => { if (v) drafts[dkey] = v; else delete drafts[dkey]; };
  if (!c.seen) { c.seen = true; app.markSeen(t.id).catch(() => {}); }
  const who = { role: app.role, me: state.me.userId };
  const can = (f) => canEditField(f, t, who);
  const done = isDone(t, state.completions);
  const comments = state.comments.filter((x) => x.taskId === t.id);
  const isItem = t.machine === TASK_LIST;
  // The admin changes a Task List item's assignee and status with the controls below, so they aren't repeated as text.
  const adminItem = app.role === 'admin' && isItem;
  // If the description changes on another PC while this person is editing, say so before they save.
  const changedUnderneath = c.editing && c.base !== (t.descriptionRev ?? null);
  const saveDesc = () => {
    const text = c.draft; const merging = c.merging; c.editing = false; c.merging = false;
    // Saving a merge settles the clash: it replaces the text and clears the other versions.
    run(merging ? app.resolveDescription(t.id, text) : app.updateCard(t.id, { description: text }, { descBase: c.base }));
  };
  const conflicts = t.descriptionConflicts || [];
  // On a touch screen, tapping the middle of the date box would type into the wrong part of it
  // (month/day/year): open the calendar instead.
  const openPickerOnTouch = (e) => {
    if (e.pointerType !== 'touch' || typeof e.target.showPicker !== 'function') return;
    try { e.preventDefault(); e.target.focus(); e.target.showPicker(); } catch { /* not allowed here: typing still works */ }
  };
  const people = activePeople(state);
  // A date or text box that saves on leaving it: if the save fails (the data folder is away), it goes back to what is
  // saved, as the drop-downs do, so an unsaved value never looks saved. Not if the person has typed again since.
  const saveBox = (input, sent, saved, change) => run(app.updateCard(t.id, change).catch((e) => {
    if (input.value === sent) input.value = saved;
    throw e;
  }));
  const risk = isItem || done.done ? null : forecastFor(state).risks.get(t.id);
  // Needed by and Requested by (machine tasks, admin): saved on leaving the box or Enter, like the due date.
  const saveNeeded = (input) => {
    const v = input.value || null;
    if ((input.validity && input.validity.badInput) || !validDueDate(v)) {
      input.value = t.neededBy || '';
      c.neededError = true; draw();
      return;
    }
    if (c.neededError) { c.neededError = false; draw(); }
    if (v === (t.neededBy || null)) return;
    saveBox(input, input.value, t.neededBy || '', { neededBy: v });
  };
  const saveRequested = (input) => {
    const v = input.value.trim();
    if (v === (t.requestedBy || '')) return;
    saveBox(input, input.value, t.requestedBy || '', { requestedBy: v });
  };
  // Due date: saved when the person leaves the field or presses Enter, not on every keystroke, so a
  // half-typed year (0002, 0020, 0202…) is never saved. Unchanged or impossible dates are not saved.
  const saveDue = (input) => {
    const v = input.value || null;
    if ((input.validity && input.validity.badInput) || !validDueDate(v)) {
      input.value = t.dueDate || '';
      c.dueError = true; draw();
      return;
    }
    if (c.dueError) { c.dueError = false; draw(); }
    if (v === (t.dueDate || null) || (c.dueSent !== undefined && v === c.dueSent)) return;
    c.dueSent = v;
    const sent = input.value;
    const saved = t.dueDate || '';
    run(app.updateCard(t.id, { dueDate: v }).finally(() => { c.dueSent = undefined; })
      .catch((e) => { if (input.value === sent) input.value = saved; throw e; }));
  };
  // Repeat: the admin (any item) or the person who added the item can change it here.
  const startRepeatEdit = () => {
    const r = t.repeat || { every: 90, unit: 'days', from: 'completion' };
    c.repeatEdit = { on: true, every: String(r.every), unit: r.unit, from: r.from, tried: false };
    draw();
  };
  const repeatEditor = () => {
    const r = c.repeatEdit;
    const set = (k) => (e) => { r[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; draw(); };
    const typed = r.on ? repeatFromFields(r, t.dueDate || null) : { repeat: null, error: null };
    const save = () => {
      r.tried = true;
      if (typed.error) { draw(); return; }
      c.repeatEdit = null;
      if (sameRepeat(typed.repeat, t.repeat)) { draw(); return; }
      run(app.updateCard(t.id, { repeat: typed.repeat }));
    };
    return html`<div class="repeat-edit" data-repeat-edit>
      <label class="check"><input type="checkbox" name="repeatOn" .checked=${r.on} @change=${set('on')}> Repeat</label>
      ${r.on ? repeatFields(r, set) : html`<p class="status-note">Off: no new item is made when this one is completed.</p>`}
      ${r.tried && typed.error ? html`<p class="form-error" role="alert" data-repeat-error>${typed.error}</p>` : nothing}
      <div class="controls"><button class="btn small primary" data-save-repeat @click=${save}>Save</button>
        <button class="btn small" data-cancel-repeat @click=${() => { c.repeatEdit = null; draw(); }}>Cancel</button></div>
    </div>`;
  };
  // Job > Change on a Task List item: the same hints and new-job confirm as the Add item dialog.
  const jobEditor = () => {
    const e = c.jobEdit;
    const j = itemJobInfo(state.jobs, e.jn, e.part);
    const notSame = e.notSameFor === j.jn;
    const askZeros = j.isNew && j.zeros && !notSame;
    const isNew = j.isNew && !askZeros;
    const save = (confirmed = false) => {
      if (askZeros || (isNew && !e.part.trim())) return;
      if (isNew && !confirmed) { e.confirm = true; draw(); return; }
      const p = isNew ? e.part.trim() : null;
      c.jobEdit = null;
      if (j.jn === (t.jobNumber || GENERAL_JOB)) { draw(); return; }
      run(app.updateCard(t.id, { jobNumber: j.jn }, { newJobPart: p }));
    };
    return html`<div class="job-edit" data-job-edit><div class="controls">
        <input name="jobNumber" aria-label="Job number" inputmode="numeric" placeholder="${GENERAL_JOB} = odd jobs" style="width:150px" .value=${e.jn}
          @input=${(ev) => { e.jn = ev.target.value; e.confirm = false; draw(); }}>
        ${isNew ? html`<input name="newJobPart" aria-label="Part name (new job)" placeholder="Part name (new job)" .value=${e.part} @input=${(ev) => { e.part = ev.target.value; e.confirm = false; draw(); }}>` : nothing}
        <button class="btn small primary" data-save-job ?disabled=${askZeros || (isNew && !e.part.trim()) || e.confirm} @click=${() => save()}>Save</button>
        <button class="btn small" @click=${() => { c.jobEdit = null; draw(); }}>Cancel</button></div>
      ${jobHint(state, j, { notSame, onUse: (n) => { e.jn = n; e.confirm = false; draw(); }, onNotSame: () => { e.notSameFor = j.jn; draw(); } })}
      ${e.confirm && isNew ? newJobConfirm(j, e.part.trim(), { yesLabel: 'Add the job', onYes: () => save(true), onNo: () => { e.confirm = false; draw(); } }) : nothing}
    </div>`;
  };
  const addComment = () => {
    const text = (drafts[dkey] || '').trim();
    if (!text || c.posting) return;
    c.posting = true; draw();
    // The box is emptied once the comment is saved; if saving needs a name first, the text stays.
    run(app.addComment(t.id, text).finally(() => { c.posting = false; })
      .then(() => { if ((drafts[dkey] || '').trim() === text) delete drafts[dkey]; draw(); }));
  };
  // Typed but not saved: the comment box, a description or comment being edited, a new title, a link being added. A tap beside the
  // panel then doesn't close it (Close or Esc still do, and a comment is kept as a draft).
  const isUnsaved = () => Boolean((drafts[dkey] || '').trim()) || (c.editing && (c.draft || '') !== (t.description || ''))
    || (c.editComment && c.editComment.text !== (comments.find((x) => x.id === c.editComment.id) || {}).text) || (c.renaming && (c.titleDraft || '') !== (t.title || ''))
    || Boolean(c.linkAdd && ((c.linkAdd.path || '').trim() || (c.linkAdd.label || '').trim()));
  const backdrop = (e) => {
    if (e.target !== e.currentTarget) return;
    if (isUnsaved()) { c.keepOpenNote = true; draw(); return; }
    close();
  };
  // Who is using this PC, said where it matters on a shared PC: what is saved here is saved under this name.
  const teamWho = app.role === 'team' && state.me.userId;
  const switchWho = () => { ui.switchFromCard = t.id; ctx.whoSwitch(); };
  const asWho = (what) => (teamWho ? html`<span class="as-who" data-as-who>${what} as <strong>${nameOf(state, state.me.userId)}</strong> ·
    <button class="link-btn" data-not-you @click=${switchWho}>Not you? Switch</button></span>` : nothing);
  const saveTitle = () => {
    const title = (c.titleDraft || '').trim();
    if (!title) return;
    c.renaming = false;
    run(app.updateCard(t.id, { title }));
  };
  // Finish or reopen from the panel: the admin for any card; a team member for their own.
  const mine = t.assignee && t.assignee === state.me.userId;
  const completeAction = () => {
    if (done.done) {
      if (app.role === 'admin') return html`<div class="detail-actions"><span class="status-note" data-detail-done-by>Completed ${stamp(done.at)} · ${doneByText(state, t, done.by)}</span><button class="btn small" data-detail-reopen @click=${() => run(app.reopen(t.id))}>Reopen</button></div>`;
      if (mine && done.by === state.me.userId) return html`<div class="detail-actions"><span class="status-note">Completed ${stamp(done.at)}</span><button class="btn small" data-detail-undo @click=${() => run(app.undoOwn(t.id))}>Undo</button></div>`;
      return nothing;
    }
    if (app.role === 'admin') return html`<div class="detail-actions"><button class="btn complete" data-detail-complete @click=${() => run(app.setStatus(t.id, 'done'))}>${checkIcon} Mark complete</button></div>`;
    if (app.role === 'team' && mine) return html`<div class="detail-actions"><button class="btn complete" data-detail-complete @click=${() => run(app.completeOwn(t.id))}>${checkIcon} Mark complete</button></div>`;
    return nothing;
  };
  return html`<div class="overlay" @click=${backdrop}>
    <div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="card-title" data-dialog="card">
      ${teamWho ? html`<div class="panel-who" data-panel-who>Using this PC: <strong>${nameOf(state, state.me.userId)}</strong> ·
        <button class="link-btn" data-panel-switch @click=${switchWho}>Not you? Switch</button></div>` : nothing}
      ${panelNotice(ctx)}
      ${c.keepOpenNote && isUnsaved() ? html`<p class="form-error" role="alert" data-keep-open>You have typed something that isn't saved yet, so the panel stayed open. Save it, or use Close (a comment is kept for you as a draft).</p>` : nothing}
      <div class="top">${c.renaming
        ? html`<div class="rename"><input name="title" aria-label="Title" .value=${live(c.titleDraft)} @input=${(e) => { c.titleDraft = e.target.value; }}
              @keydown=${(e) => { if (e.key === 'Enter') saveTitle(); }}>
            <button class="btn small primary" data-save-title @click=${saveTitle}>Save</button>
            <button class="btn small" @click=${() => { c.renaming = false; draw(); }}>Cancel</button></div>`
        : html`<h2 id="card-title" tabindex="-1" data-autofocus>${cardTitle(state, t)}</h2>
          ${can('title') ? html`<button class="btn small" data-rename @click=${() => { c.renaming = true; c.titleDraft = t.title || ''; draw(); }}>${editIcon} Rename</button>` : nothing}`}
        <button class="icon-btn" aria-label="Close" data-close-card @click=${close}>${closeIcon}</button></div>
      <div class="tags">${cardTags(state, t)}</div>
      ${risk ? html`<div class="risk-line" data-risk-line>${riskChip(risk, { long: true })}</div>` : nothing}
      ${completeAction()}
      <dl class="facts">
        <dt>Queue</dt><dd>${t.machine}${isItem ? '' : ` · ${t.parts} parts`}</dd>
        ${isItem ? html`<dt>Job</dt><dd>${c.jobEdit
          ? jobEditor()
          : html`<span data-job>${jobLine(state, t)}</span>${can('jobNumber') ? html` <button class="link-btn" data-change-job @click=${() => {
            // Blank means 0000, so the box starts empty for odd jobs (typing never makes "00002238").
            c.jobEdit = { jn: (t.jobNumber || GENERAL_JOB) === GENERAL_JOB ? '' : t.jobNumber, part: '', confirm: false, notSameFor: null }; draw();
          }}>Change</button>` : nothing}`}</dd>` : nothing}
        ${adminItem ? nothing : html`<dt>Status</dt><dd data-status-text>${done.done ? 'Done' : statusLabel(t)}</dd>
        <dt>Assigned to</dt><dd data-assignee-text>${nameOf(state, t.assignee)}</dd>`}
        <dt>Assigned</dt><dd data-assigned-date>${shortDate(t.createdAt)} by ${nameOf(state, t.createdBy)}</dd>
        <dt>Due</dt><dd>${can('dueDate')
          ? html`<input type="date" class="due-input" name="dueDate" min=${DUE_MIN} max=${DUE_MAX} .value=${t.dueDate || ''}
              @pointerdown=${openPickerOnTouch}
              @blur=${(e) => saveDue(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveDue(e.target); }}>
            ${c.dueError ? html`<span class="form-error" role="alert" data-due-error>Couldn't read that date, so the due date was not changed. Pick it from the calendar.</span>` : nothing}
            ${isItem ? nothing : html`<span class="field-hint" data-due-hint>${DUE_HINT}</span>`}
            ${t.scheduledDue && t.scheduledDue !== t.dueDate ? html`<span class="field-hint" data-due-moved>Moved from ${dateLabel(t.scheduledDue)}: the lab is closed that day.</span>` : nothing}`
          : html`<span data-due-readonly>${t.dueDate ? dateLabel(t.dueDate) : 'No due date'}</span>${t.scheduledDue && t.scheduledDue !== t.dueDate ? html` <span class="status-note" data-due-moved>(moved from ${dateLabel(t.scheduledDue)}: the lab is closed that day)</span>` : nothing}${isItem && t.assignee && t.assignee === state.me.userId ? html` <span class="status-note">(set by ${nameOf(state, t.createdBy)} — comment to ask for a change)</span>` : nothing}`}</dd>
        ${isItem ? nothing : html`<dt>Needed by</dt><dd>${can('neededBy')
          ? html`<input type="date" class="due-input" name="neededBy" min=${DUE_MIN} max=${DUE_MAX} .value=${t.neededBy || ''}
              @pointerdown=${openPickerOnTouch} @blur=${(e) => saveNeeded(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveNeeded(e.target); }}>
            ${c.neededError ? html`<span class="form-error" role="alert" data-needed-error>Couldn't read that date, so it was not changed. Pick it from the calendar.</span>` : nothing}
            <span class="field-hint" data-needed-hint>${NEEDED_HINT}</span>`
          : html`<span data-needed-readonly>${t.neededBy ? dateLabel(t.neededBy) : '—'}</span>`}</dd>
        <dt>Requested by</dt><dd>${can('requestedBy')
          ? html`<input name="requestedBy" class="requested-input" placeholder="e.g. engineer, customer, production" .value=${t.requestedBy || ''}
              @blur=${(e) => saveRequested(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveRequested(e.target); }}>`
          : html`<span data-requested-readonly>${t.requestedBy || '—'}</span>`}</dd>
        ${t.status === 'in_progress' && !done.done ? html`<dt>Parts done</dt><dd data-panel-progress>${progressControls(ctx, t)}${canSetProgress(t, who) ? asWho('Recorded') : nothing}${t.partsDone === undefined || t.partsDone === null ? html`<span class="status-note"> Not recorded yet: time left comes from the time worked.</span>` : nothing}</dd>` : nothing}`}
        <dt>Completed</dt><dd data-completed-date>${done.done ? stamp(done.at) : '—'}</dd>
        ${isItem ? html`<dt>Repeat</dt><dd data-repeat-row>${c.repeatEdit ? repeatEditor() : html`<span data-repeat-value>${t.repeat ? repeatLabel(t.repeat) : 'Off'}</span>
          ${can('repeat') ? html` <button class="link-btn" data-change-repeat @click=${startRepeatEdit}>${t.repeat ? 'Change…' : 'Make it repeat…'}</button>
            ${t.repeat ? html`<button class="link-btn" data-stop-repeat @click=${() => run(app.stopRepeat(t.id))}>Stop repeating</button>` : nothing}` : nothing}`}</dd>` : nothing}
      </dl>

      <section class="detail-block">
        <div class="panel-head"><h3>Description</h3>
          ${can('description') && !c.editing ? html`<button class="btn small" data-edit-desc @click=${() => { c.editing = true; c.draft = t.description || ''; c.base = t.descriptionRev ?? null; draw(); }}>Edit</button>` : nothing}</div>
        ${conflicts.length ? html`<div class="note missing" data-desc-conflict>
          <strong>${nameOf(state, conflicts.at(-1).by)} and ${nameOf(state, t.descriptionBy)} edited this at the same time (${stamp(t.descriptionAt)}) — choose what to keep</strong>
          <div class="versions">
            <div><span class="label">Current</span><pre>${t.description}</pre></div>
            ${conflicts.map((v) => html`<div><span class="label">${nameOf(state, v.by)}'s version</span><pre>${v.text}</pre>
              ${can('description') ? html`<button class="btn small" data-keep-other @click=${() => run(app.resolveDescription(t.id, v.text))}>Keep this one</button>` : nothing}</div>`)}
          </div>
          ${can('description') ? html`<div class="controls"><button class="btn small" data-keep-current @click=${() => run(app.resolveDescription(t.id, t.description))}>Keep current</button>
            <button class="btn small" data-merge @click=${() => { c.editing = true; c.merging = true; c.base = t.descriptionRev ?? null; c.draft = [t.description, ...conflicts.map((v) => v.text)].join('\n\n'); draw(); }}>Merge…</button></div>` : nothing}
        </div>` : nothing}
        ${c.editing ? html`
          ${changedUnderneath ? html`<p class="form-error" data-changed-underneath>Someone else just changed this description. Saving keeps both versions so you can choose.</p>` : nothing}
          <textarea name="description" rows="6" .value=${live(c.draft)} @input=${(e) => { c.draft = e.target.value; }}></textarea>
          <div class="actions"><button class="btn" @click=${() => { c.editing = false; c.merging = false; draw(); }}>Cancel</button><button class="btn primary" data-save-desc @click=${saveDesc}>Save</button></div>`
        : html`<p class="desc" data-desc>${t.description || html`<span class="muted">No description.</span>`}</p>`}
      </section>

      ${filesSection(ctx, {
        holder: t, panel: c, canEdit: canEditLinks(t, who),
        onAdd: (link) => app.addLink(t.id, link), onRemove: (linkId) => app.removeLink(t.id, linkId),
      })}

      ${app.role === 'admin' && isItem ? html`<section class="detail-block"><div class="controls">
        <label class="field">Assigned to${savedSelect({ key: `item-assign:${t.id}`, stored: t.assignee || '', attrs: 'data-item-assign', label: 'Assigned to',
          onSave: (v) => run(app.setAssignee(t.id, v || null)), options: [['', OPEN_LABEL], ...people.map((p) => [p.id, p.label])] })}</label>
        <label class="field">Status${savedSelect({ key: `item-status:${t.id}`, stored: done.done ? 'done' : t.status, attrs: 'data-item-status', label: 'Status',
          onSave: (v) => run(app.setStatus(t.id, v)), options: ['waiting', 'in_progress', 'paused', 'done'].map((s) => [s, statusLabel(t, s)]) })}</label>
        <button class="btn small urgent-btn" aria-pressed=${t.urgent ? 'true' : 'false'} @click=${() => run(app.toggleUrgent(t.id))}>Urgent</button>
        ${c.confirmDelete
          ? html`<span class="confirm push-right" role="alertdialog" aria-label="Delete this item?" data-confirm-id=${`delete-item-${t.id}`} data-return-to="data-delete-item" data-delete-confirm>Delete this item${comments.length ? ` and its ${plural(comments.length, 'comment')}` : ''}?
              <button class="btn small danger" data-confirm-delete-item @click=${() => { ui.card = null; run(app.deleteTask(t.id)); }}>Delete item</button>
              <button class="btn small" data-cancel-delete-item data-confirm-cancel @click=${() => { c.confirmDelete = false; draw(); }}>Cancel</button></span>`
          : html`<button class="btn small push-right" data-delete-item @click=${() => { c.confirmDelete = true; draw(); }}>Delete</button>`}
      </div></section>` : nothing}

      ${(t.dueLog || []).length ? html`<section class="detail-block"><h3>Activity</h3>
        <ul class="activity">${t.dueLog.map((e) => html`<li>${stamp(e.at)} · ${nameOf(state, e.by)} changed the due date from ${e.from ? dateLabel(e.from) : 'none'} to ${e.to ? dateLabel(e.to) : 'none'}</li>`)}</ul></section>` : nothing}

      <section class="detail-block">
        <h3>Comments</h3>
        <div class="comments">${comments.map((x) => html`<div class="comment" data-comment=${x.id}>
          <div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}${x.editedAt ? ' · edited' : ''}</span>
            ${x.by === state.me.userId ? html`<button class="link-btn" data-edit-comment @click=${() => { c.editComment = { id: x.id, text: x.text }; draw(); }}>Edit</button>` : nothing}
            ${x.by === state.me.userId || app.role === 'admin'
              ? (c.confirmDeleteComment === x.id
                ? html`<span class="confirm" role="alertdialog" aria-label="Delete this comment?" data-confirm-id=${`delete-comment-${x.id}`} data-return-to="data-delete-comment" data-delete-comment-confirm>Delete this comment?
                    <button class="btn small danger" data-confirm-delete-comment @click=${() => { c.confirmDeleteComment = null; run(app.deleteComment(x.id)); }}>Delete</button>
                    <button class="btn small" data-cancel-delete-comment data-confirm-cancel @click=${() => { c.confirmDeleteComment = null; draw(); }}>Cancel</button></span>`
                : html`<button class="link-btn" data-delete-comment @click=${() => { c.confirmDeleteComment = x.id; draw(); }}>Delete</button>`)
              : nothing}</div>
          ${c.editComment && c.editComment.id === x.id
            ? html`<textarea rows="3" name="editComment" .value=${live(c.editComment.text)} @input=${(e) => { c.editComment.text = e.target.value; }}></textarea>
              <div class="actions"><button class="btn small" @click=${() => { c.editComment = null; draw(); }}>Cancel</button>
                <button class="btn small primary" data-save-comment @click=${() => { const { id, text } = c.editComment; c.editComment = null; run(app.editComment(id, text)); }}>Save</button></div>`
            : html`<p>${x.text}</p>`}
        </div>`)}
        ${comments.length ? nothing : html`<p class="empty">No comments yet.</p>`}</div>
        ${state.me.userId ? html`<textarea name="comment" rows="3" placeholder="Write a comment…" .value=${live(draft)} @input=${(e) => { const had = Boolean(draft.trim()); setDraft(e.target.value); if (had !== Boolean(e.target.value.trim()) || c.keepOpenNote) { c.keepOpenNote = false; draw(); } }}></textarea>
          <div class="actions">${asWho('Commenting')}<button class="btn primary small" data-add-comment ?disabled=${c.posting} @click=${addComment}>Add comment</button></div>`
          : html`<div class="controls" data-need-who><span class="status-note">To comment, first choose who you are.${draft ? ' What you typed is kept.' : ''}</span>
              <button class="btn small primary" data-choose-who @click=${() => ctx.whoSwitch()}>Choose who you are</button></div>`}
      </section>
    </div></div>`;
}

/** Read-only panel for a finished card in History (description, dates, comments kept with the record). */
export function historyDetail(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const r = ui.histCard;
  const close = () => { ui.histCard = null; draw(); };
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog wide" role="dialog" aria-modal="true" data-dialog="history-card">
      <div class="top"><h2>${r.title || `${r.jobNumber} · ${state.jobs.get(r.jobNumber)?.partName ?? ''}`}</h2><button class="icon-btn" aria-label="Close" @click=${close}>${closeIcon}</button></div>
      <dl class="facts"><dt>Queue</dt><dd>${r.machine}</dd><dt>Assigned</dt><dd>${shortDate(r.createdAt)}</dd><dt>Due</dt><dd>${r.dueDate ? shortDate(r.dueDate) : '—'}</dd>
        <dt>Completed</dt><dd data-history-done-by>${stamp(r.finishedAt)} · ${r.assignee ? doneByText(state, r, r.doneBy) : `done by ${nameOf(state, r.doneBy)}`}</dd></dl>
      <section class="detail-block"><h3>Description</h3><p class="desc">${r.description || html`<span class="muted">No description.</span>`}</p></section>
      ${(r.descriptionConflicts || []).length ? html`<section class="detail-block" data-history-conflicts><h3>Other versions of the description</h3>
        ${r.descriptionConflicts.map((v) => html`<div class="comment"><div class="comment-head"><strong>${nameOf(state, v.by)}</strong><span class="status-note">${stamp(v.at)}</span></div><p>${v.text}</p></div>`)}</section>` : nothing}
      ${(r.dueLog || []).length ? html`<section class="detail-block" data-history-duelog><h3>Due date changes</h3>
        ${r.dueLog.map((d) => html`<p class="status-note">${stamp(d.at)} · ${nameOf(state, d.by)}: ${d.from ? dateLabel(d.from) : 'none'} → ${d.to ? dateLabel(d.to) : 'none'}</p>`)}</section>` : nothing}
      ${(r.links || []).length ? filesSection(ctx, { holder: r, panel: (ui.histPanel && ui.histPanel.r === r ? ui.histPanel : (ui.histPanel = { r })) }) : nothing}
      <section class="detail-block"><h3>Comments</h3>${(r.comments || []).map((x) => html`<div class="comment"><div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}</span></div><p>${x.text}</p></div>`)}
        ${(r.comments || []).length ? nothing : html`<p class="empty">No comments.</p>`}</section>
    </div></div>`;
}
