import { html, nothing } from 'lit-html';
import { STATUS_LABEL, TASK_LIST } from '../core/constants.js';
import { canEditField } from '../core/cards.js';
import { isDone } from '../core/tasks.js';
import { fmtClock } from '../core/format.js';
import { repeatLabel } from '../core/repeat.js';
import { nameOf, cardTitle, shortDate, cardTags, jobLine } from './shared.js';
import { closeIcon, checkIcon, editIcon } from './icons.js';

const stamp = (iso) => (iso ? `${shortDate(iso)} ${fmtClock(new Date(iso))}` : '');

/** Card detail: dates, description (with clash notice), repeat, due-date history and comments. */
export function cardDetail(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const c = ui.card;
  const t = state.tasks.find((x) => x.id === c.id);
  const close = () => { ui.card = null; draw(); };
  if (!t) { ui.card = null; return nothing; }
  if (!c.seen) { c.seen = true; app.markSeen(t.id).catch(() => {}); }
  const who = { role: app.role, me: state.me.userId };
  const can = (f) => canEditField(f, t, who);
  const done = isDone(t, state.completions);
  const comments = state.comments.filter((x) => x.taskId === t.id);
  const isItem = t.machine === TASK_LIST;
  // If the description changes on another PC while this person is editing, say so before they save.
  const changedUnderneath = c.editing && c.base !== (t.descriptionRev ?? null);
  const saveDesc = () => {
    const text = c.draft; const merging = c.merging; c.editing = false; c.merging = false;
    // Saving a merge settles the clash: it replaces the text and clears the other versions.
    run(merging ? app.resolveDescription(t.id, text) : app.updateCard(t.id, { description: text }, { descBase: c.base }));
  };
  const conflicts = t.descriptionConflicts || [];
  const people = state.people.filter((p) => p.active !== false);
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
      if (app.role === 'admin') return html`<div class="detail-actions"><span class="status-note">Completed ${stamp(done.at)}</span><button class="btn small" data-detail-reopen @click=${() => run(app.reopen(t.id))}>Reopen</button></div>`;
      if (mine && done.by === state.me.userId) return html`<div class="detail-actions"><span class="status-note">Completed ${stamp(done.at)}</span><button class="btn small" data-detail-undo @click=${() => run(app.undoOwn(t.id))}>Undo</button></div>`;
      return nothing;
    }
    if (app.role === 'admin') return html`<div class="detail-actions"><button class="btn complete" data-detail-complete @click=${() => run(app.setStatus(t.id, 'done'))}>${checkIcon} Mark complete</button></div>`;
    if (app.role === 'team' && mine) return html`<div class="detail-actions"><button class="btn complete" data-detail-complete @click=${() => run(app.completeOwn(t.id))}>${checkIcon} Mark complete</button></div>`;
    return nothing;
  };
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="card-title" data-dialog="card">
      <div class="top">${c.renaming
        ? html`<div class="rename"><input name="title" aria-label="Title" .value=${c.titleDraft} @input=${(e) => { c.titleDraft = e.target.value; }}
              @keydown=${(e) => { if (e.key === 'Enter') saveTitle(); if (e.key === 'Escape') { c.renaming = false; draw(); } }}>
            <button class="btn small primary" data-save-title @click=${saveTitle}>Save</button>
            <button class="btn small" @click=${() => { c.renaming = false; draw(); }}>Cancel</button></div>`
        : html`<h2 id="card-title">${cardTitle(state, t)}</h2>
          ${can('title') ? html`<button class="btn small" data-rename @click=${() => { c.renaming = true; c.titleDraft = t.title || ''; draw(); }}>${editIcon} Rename</button>` : nothing}`}
        <button class="icon-btn" aria-label="Close" data-close-card @click=${close}>${closeIcon}</button></div>
      <div class="tags">${cardTags(state, t)}</div>
      ${completeAction()}
      <dl class="facts">
        <dt>Queue</dt><dd>${t.machine}${isItem ? '' : ` · ${t.parts} parts`}</dd>
        ${isItem ? html`<dt>Job</dt><dd>${c.jobEdit
          ? html`<div class="controls" data-job-edit><input name="jobNumber" aria-label="Job number" inputmode="numeric" style="width:110px" .value=${c.jobEdit.jn} @input=${(e) => { c.jobEdit.jn = e.target.value; draw(); }}>
              ${(() => { const jn = c.jobEdit.jn.trim(); const known = jn && state.jobs.get(jn); const isNew = jn && jn !== '0000' && !known;
                return html`${isNew ? html`<input name="newJobPart" aria-label="Part name (new job)" placeholder="Part name (new job)" .value=${c.jobEdit.part} @input=${(e) => { c.jobEdit.part = e.target.value; draw(); }}>` : html`<span class="status-note">${known ? known.partName : jn === '0000' ? 'General / odd jobs' : ''}</span>`}
                <button class="btn small primary" data-save-job ?disabled=${!jn || (isNew && !c.jobEdit.part.trim())} @click=${() => { const p = isNew ? c.jobEdit.part.trim() : null; c.jobEdit = null; run(app.updateCard(t.id, { jobNumber: jn }, { newJobPart: p })); }}>Save</button>`; })()}
              <button class="btn small" @click=${() => { c.jobEdit = null; draw(); }}>Cancel</button></div>`
          : html`<span data-job>${jobLine(state, t)}</span>${can('jobNumber') ? html` <button class="link-btn" data-change-job @click=${() => { c.jobEdit = { jn: t.jobNumber || '0000', part: '' }; draw(); }}>Change</button>` : nothing}`}</dd>` : nothing}
        <dt>Status</dt><dd>${done.done ? 'Done' : STATUS_LABEL[t.status]}</dd>
        <dt>Assigned to</dt><dd>${nameOf(state, t.assignee)}</dd>
        <dt>Assigned</dt><dd data-assigned-date>${shortDate(t.createdAt)} by ${nameOf(state, t.createdBy)}</dd>
        <dt>Due</dt><dd>${can('dueDate')
          ? html`<input type="date" name="dueDate" .value=${t.dueDate || ''} @change=${(e) => run(app.updateCard(t.id, { dueDate: e.target.value || null }))}>`
          : html`<span data-due-readonly>${t.dueDate ? shortDate(t.dueDate) : 'No due date'}</span>${isItem && t.assignee === state.me.userId ? html` <span class="status-note">(set by ${nameOf(state, t.createdBy)} — comment to ask for a change)</span>` : nothing}`}</dd>
        <dt>Completed</dt><dd data-completed-date>${done.done ? stamp(done.at) : '—'}</dd>
        ${isItem ? html`<dt>Repeat</dt><dd>${t.repeat ? html`${repeatLabel(t.repeat)} ${can('repeat') ? html`<button class="link-btn" data-stop-repeat @click=${() => run(app.stopRepeat(t.id))}>Stop repeating</button>` : nothing}` : 'Off'}</dd>` : nothing}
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
          <textarea name="description" rows="6" .value=${c.draft} @input=${(e) => { c.draft = e.target.value; }}></textarea>
          <div class="actions"><button class="btn" @click=${() => { c.editing = false; c.merging = false; draw(); }}>Cancel</button><button class="btn primary" data-save-desc @click=${saveDesc}>Save</button></div>`
        : html`<p class="desc" data-desc>${t.description || html`<span class="muted">No description.</span>`}</p>`}
      </section>

      ${app.role === 'admin' && isItem ? html`<section class="detail-block"><div class="controls">
        <label class="field">Assigned to<select data-item-assign .value=${t.assignee || ''} @change=${(e) => run(app.setAssignee(t.id, e.target.value || null))}>
          <option value="" ?selected=${!t.assignee}>Open</option>${people.map((p) => html`<option value=${p.id} ?selected=${p.id === t.assignee}>${p.label}</option>`)}</select></label>
        <label class="field">Status<select data-item-status .value=${done.done ? 'done' : t.status} @change=${(e) => run(app.setStatus(t.id, e.target.value))}>
          ${['waiting', 'in_progress', 'paused', 'done'].map((s) => html`<option value=${s} ?selected=${s === (done.done ? 'done' : t.status)}>${STATUS_LABEL[s]}</option>`)}</select></label>
        <button class="btn small urgent-btn" aria-pressed=${t.urgent ? 'true' : 'false'} @click=${() => run(app.toggleUrgent(t.id))}>Urgent</button>
        <button class="btn small" data-delete-item @click=${() => { ui.card = null; run(app.deleteTask(t.id)); }}>Delete</button>
      </div></section>` : nothing}

      ${(t.dueLog || []).length ? html`<section class="detail-block"><h3>Activity</h3>
        <ul class="activity">${t.dueLog.map((e) => html`<li>${stamp(e.at)} · ${nameOf(state, e.by)} changed the due date from ${e.from ? shortDate(e.from) : 'none'} to ${e.to ? shortDate(e.to) : 'none'}</li>`)}</ul></section>` : nothing}

      <section class="detail-block">
        <h3>Comments</h3>
        <div class="comments">${comments.map((x) => html`<div class="comment" data-comment=${x.id}>
          <div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}${x.editedAt ? ' · edited' : ''}</span>
            ${x.by === state.me.userId ? html`<button class="link-btn" data-edit-comment @click=${() => { c.editComment = { id: x.id, text: x.text }; draw(); }}>Edit</button>` : nothing}
            ${x.by === state.me.userId || app.role === 'admin' ? html`<button class="link-btn" data-delete-comment @click=${() => run(app.deleteComment(x.id))}>Delete</button>` : nothing}</div>
          ${c.editComment && c.editComment.id === x.id
            ? html`<textarea rows="3" .value=${c.editComment.text} @input=${(e) => { c.editComment.text = e.target.value; }}></textarea>
              <div class="actions"><button class="btn small" @click=${() => { c.editComment = null; draw(); }}>Cancel</button>
                <button class="btn small primary" data-save-comment @click=${() => { const { id, text } = c.editComment; c.editComment = null; run(app.editComment(id, text)); }}>Save</button></div>`
            : html`<p>${x.text}</p>`}
        </div>`)}
        ${comments.length ? nothing : html`<p class="empty">No comments yet.</p>`}</div>
        ${state.me.userId ? html`<textarea name="comment" rows="3" placeholder="Write a comment…" .value=${c.comment || ''} @input=${(e) => { c.comment = e.target.value; }}></textarea>
          <div class="actions"><button class="btn primary small" data-add-comment @click=${() => { const text = (c.comment || '').trim(); if (!text) return; c.comment = ''; run(app.addComment(t.id, text)); }}>Add comment</button></div>`
          : html`<p class="status-note">Choose who you are to comment.</p>`}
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
        <dt>Completed</dt><dd>${stamp(r.finishedAt)} by ${nameOf(state, r.doneBy)}</dd></dl>
      <section class="detail-block"><h3>Description</h3><p class="desc">${r.description || html`<span class="muted">No description.</span>`}</p></section>
      ${(r.descriptionConflicts || []).length ? html`<section class="detail-block" data-history-conflicts><h3>Other versions of the description</h3>
        ${r.descriptionConflicts.map((v) => html`<div class="comment"><div class="comment-head"><strong>${nameOf(state, v.by)}</strong><span class="status-note">${stamp(v.at)}</span></div><p>${v.text}</p></div>`)}</section>` : nothing}
      ${(r.dueLog || []).length ? html`<section class="detail-block" data-history-duelog><h3>Due date changes</h3>
        ${r.dueLog.map((d) => html`<p class="status-note">${stamp(d.at)} · ${nameOf(state, d.by)}: ${d.from ? shortDate(d.from) : 'none'} → ${d.to ? shortDate(d.to) : 'none'}</p>`)}</section>` : nothing}
      <section class="detail-block"><h3>Comments</h3>${(r.comments || []).map((x) => html`<div class="comment"><div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}</span></div><p>${x.text}</p></div>`)}
        ${(r.comments || []).length ? nothing : html`<p class="empty">No comments.</p>`}</section>
    </div></div>`;
}
