import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { unsafeStatic, html as staticHtml } from 'lit-html/static.js';
import { TASK_LIST, GENERAL_JOB, OPEN_LABEL, STATUSES, STATUS_LABEL, OTHER_REASON, UNASSIGNED } from '../core/constants.js';
import { itemJobInfo, kindOf, machinesFor, KIND_LABEL, setupChoices } from '../core/jobs.js';
import { canEditField, canSetProgress, canRunQueue, canDeleteTask, validDueDate, dueState, DUE_MIN, DUE_MAX } from '../core/cards.js';
import { isDone, orderQueue } from '../core/tasks.js';
import { fmtClock, fmtDay, fmtMinutes } from '../core/format.js';
import { timeLeft, progressOf, hasSetups, setupsMinutes } from '../core/estimate.js';
import { estimateFn } from '../app/app.js';
import { repeatLabel, sameRepeat } from '../core/repeat.js';
import { titleView, nameOf, cardTitle, shortDate, dateLabel, jobLine, activePeople, plural, statusLabel, doneByText, forecastFor, riskChip, progressControls, DUE_HINT, NEEDED_HINT, liveTasks, ordinal, since, leftText, leftWords, STOPPED_WORDS, leftTitle, reasonText, todayIso, avatar, startWarning, outsideClick } from './shared.js';
import { repeatFields, repeatFromFields, jobHint, newJobConfirm } from './taskList.js';
import { jobsOf, itemsOf, linkedList, linkPicker, focusPicker } from './itemLinks.js';
import { ico } from './icons.js';
import { canEditLinks } from '../core/links.js';
import { filesSection } from './links.js';
import { savedSelect } from './select.js';
import { workWords } from './shared.js';
import { folderReasonOf } from '../app/jobFolders.js';
import { folderRow } from './jobFolders.js';
import { isOther } from '../core/other.js';
import { panelNotice, requestSiblings, cardPlace } from './shared.js';
import { menuTrigger, menuList } from './menu.js';
import { pickMachine } from './board.js';
import { openTagPhotos } from './tagPhotos.js';
import { riskLabel, riskText } from '../core/risk.js';

/** "At risk: expected Tue 15 Dec" / "Late: expected Thu 3 Dec" (the Needed by date itself is on the line above). */
export function riskWords(r) {
  const rest = r.unknown ? 'finish unknown while the machine is down' : riskText(r).replace(/,? ?needed [^,]*$/, '');
  return `${riskLabel(r)}${rest ? `: ${rest}` : ''}`;
}

const stamp = (iso) => (iso ? `${shortDate(iso)} ${fmtClock(new Date(iso))}` : '');

/** "Atos Q · running now", "Atos Q · 2nd in line", "Task List · due 1 Dec": where the card is, above its title. */
function whereText(state, t, done) {
  if (done.done) return `${t.machine} · finished`;
  if (t.status === 'in_progress') return `${t.machine} · running now`;
  if (t.status === 'paused') return `${t.machine} · paused`;
  if (t.machine === TASK_LIST) return t.dueDate ? `${TASK_LIST} · due ${dateLabel(t.dueDate)}` : TASK_LIST;
  const pos = orderQueue(liveTasks(state), t.machine).filter((x) => x.status === 'waiting').findIndex((x) => x.id === t.id);
  return pos >= 0 ? `${t.machine} · ${ordinal(pos + 1)} in line` : t.machine;
}

/** A small "?" that shows a hint on hover or keyboard focus (instead of a line of text that is always there). */
function hint(text, attr) {
  const a = unsafeStatic(attr);
  return staticHtml`<span class="q" tabindex="0" role="note" aria-label=${text} ${a}><span aria-hidden="true">?</span><span class="tip" role="tooltip">${text}</span></span>`;
}

/**
 * Card panel: a drawer on the right with the status (time left, parts done, Mark complete), the fields (click one to
 * change it), the description, files and comments. ⋯ holds Rename and Delete.
 */
export function cardDetail(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const c = ui.card;
  const t = state.tasks.find((x) => x.id === c.id);
  const close = () => { ui.card = null; if (ui.menu && ui.menu.id === 'panel') ui.menu = null; draw(); };
  if (!t) { ui.card = null; return nothing; }
  // Comment drafts belong to a person and a card: closing the panel keeps them, and another person on a shared
  // PC never sees (or sends) them. They come back when the same person opens the same card.
  const drafts = (ui.drafts ||= {});
  const dkey = `${state.me.userId || ''}|${t.id}`;
  const draft = drafts[dkey] || '';
  const setDraft = (v) => { if (v) drafts[dkey] = v; else delete drafts[dkey]; };
  if (!c.seen) { c.seen = true; app.markSeen(t.id).catch(() => {}); }
  // Opened from a card's paperclip: go straight to its Files.
  if (c.scrollTo === 'files') {
    c.scrollTo = null;
    setTimeout(() => { const el = document.querySelector('[data-dialog="card"] [data-files]'); if (el) el.scrollIntoView({ block: 'start' }); }, 0);
  }
  const who = { role: app.role, me: state.me.userId };
  const can = (f) => canEditField(f, t, who);
  const done = isDone(t, state.completions);
  const comments = state.comments.filter((x) => x.taskId === t.id);
  const isItem = t.machine === TASK_LIST;
  const isLead = app.role === 'admin';
  // Runs the queue (status, assignee, machine, urgent): the lead, and since 1.4.0 a team member under their name.
  const admin = canRunQueue(who);
  const mayDelete = canDeleteTask(t, who);
  const name = cardTitle(state, t);
  const est = estimateFn(state);
  const now = new Date();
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
  const people = activePeople(state, t.assignee);
  // A date or text box that saves on leaving it: if the save fails (the data folder is away), it goes back to what is
  // saved, as the drop-downs do, so an unsaved value never looks saved. Not if the person has typed again since.
  const saveBox = (input, sent, saved, change) => run(app.updateCard(t.id, change).catch((e) => {
    if (input.value === sent) input.value = saved;
    throw e;
  }));
  const { f, risks } = forecastFor(state, now);
  const risk = isItem || done.done ? null : risks.get(t.id);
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
    || Boolean(c.reasonEdit && c.reasonEdit.text.trim() && c.reasonEdit.text.trim() !== (t.reasonOther || ''))
    || Boolean(c.folderEdit && c.folderEdit.text.trim() !== (t.folderReason ?? folderReasonOf(t)))
    || Boolean(c.linkAdd && ((c.linkAdd.path || '').trim() || (c.linkAdd.label || '').trim()));
  const backdrop = (e) => {
    if (!outsideClick(e)) return;
    if (isUnsaved()) { c.keepOpenNote = true; draw(); return; }
    close();
  };
  // Who is using this PC, said where it matters on a shared PC: what is saved here is saved under this name.
  const teamWho = app.role === 'team' && state.me.userId;
  const switchWho = () => { ui.switchFromCard = t.id; ctx.whoSwitch(); };
  const saveTitle = () => {
    const title = (c.titleDraft || '').trim();
    if (!title) return;
    c.renaming = false;
    run(app.updateCard(t.id, { title }));
  };

  // ---- the status block: where it stands, time left, parts done, and Mark complete ----
  const statusBlock = () => {
    const left = isItem ? null : timeLeft(t, est(t), now, state.downtime, state.hours);
    const words = left ? leftText(left) : null;
    const running = t.status === 'in_progress' && !done.done;
    const stopped = running && left && left.stopped;
    const at = since(t);
    const ds = dueState(t, todayIso(), state.completions);
    let line;
    if (done.done) {
      line = html`<div class="status-line"><span class="dot done" aria-hidden="true"></span><span data-detail-done-by>Completed ${stamp(done.at)} · ${doneByText(state, t, done.by)}</span></div>`;
    } else if (running && !isItem) {
      line = html`<div class="status-line ${stopped ? 'stopped' : ''}"><span class="dot ${stopped ? 'late' : 'run'}" aria-hidden="true"></span>
          <span class=${stopped ? 't-late' : ''}>${stopped ? STOPPED_WORDS : `Running${at ? ` since ${clockOrDay(at, now)}` : ''}`}</span>
          <span class="right">${words ? html`<span class="run-left" data-panel-left title=${leftTitle(est(t))}>${stopped ? words.replace(`${STOPPED_WORDS} · `, '').replace(STOPPED_WORDS, '') : words}</span>` : nothing}</span></div>
        <div class="status-sub" data-left-how>Estimate ${fmtMinutes(est(t))}${left && left.basis === 'rate' ? ` · ${fmtMinutes(Math.round(left.worked / left.progress.done))} a part so far` : ''}</div>`;
    } else if (t.status === 'paused') {
      line = html`<div class="status-line"><span class="dot hollow" aria-hidden="true"></span><span>Paused${at ? ` since ${clockOrDay(at, now)}` : ''}</span>
        ${isItem || !left || left.minutes === null ? nothing : html`<span class="right"><span data-panel-left title=${leftTitle(est(t))}>${leftWords(left)}</span></span>`}</div>`;
    } else if (isItem) {
      line = html`<div class="status-line"><span class="dot ${ds === 'overdue' ? 'late' : ds === 'today' ? 'risk' : 'hollow'}" aria-hidden="true"></span>
        <span>${statusLabel(t)}${ds === 'overdue' ? html` · <span class="t-late">Overdue</span>` : ds === 'today' ? html` · <span class="t-risk">Due today</span>` : ''}</span></div>`;
    } else {
      line = html`<div class="status-line"><span class="dot hollow" aria-hidden="true"></span><span>${t.machine === UNASSIGNED ? 'Waiting for a machine' : `Waiting · ${whereText(state, t, done).split(' · ').slice(1).join(' · ') || 'in line'}`}</span>
        <span class="right">${t.machine === UNASSIGNED ? (est(t) == null ? '' : `${hasSetups(t) || isOther(t) ? '' : '~'}${fmtMinutes(est(t))}`) : fmtMinutes(est(t))}</span></div>`;
    }
    // (How time left is worked out is in the time's tooltip; the sentence that was here pushed Comments down, C2B6.)
    const progress = running && !isItem ? html`<div class="panel-progress" data-panel-progress>${progressControls(ctx, t)}</div>` : nothing;
    // Finish or reopen: whoever runs the queue (the lead, or a team member under their name), on any card. A technician
    // finishing their own card records it as theirs (with Undo, as in My tasks); anyone else's is completed as the lead would.
    const mine = !isLead && t.assignee && t.assignee === state.me.userId;
    const completeIt = () => run(mine ? app.completeOwn(t.id) : app.setStatus(t.id, 'done'));
    // A technician starting work nobody has takes it too, so it shows in their My tasks (pass 2, #1).
    const takes = !isLead && !t.assignee && state.me.userId;
    const startIt = () => run(takes ? app.setAssignee(t.id, state.me.userId).then(() => app.setStatus(t.id, 'in_progress')) : app.setStatus(t.id, 'in_progress'));
    let actions = nothing;
    if (done.done) {
      if (mine && done.by === state.me.userId && t.status !== 'done') actions = html`<button class="btn ghost" data-detail-undo @click=${() => run(app.undoOwn(t.id))}>${ico('undo')} Undo</button>`;
      else if (admin) actions = html`<button class="btn ghost" data-detail-reopen @click=${() => run(app.reopen(t.id))}>${ico('undo')} Reopen</button>`;
    } else if (admin && t.machine === UNASSIGNED) {
      // No machine yet (1.5.0): routing it is the next step, one tap per machine (a missing time is asked for on the board).
      actions = html`<span class="status-note route-note" data-route-note>${kindOf(t) ? `No machine yet. ${hasSetups(t) ? 'Its setups are' : 'It is'} for the ${KIND_LABEL[kindOf(t)]}:` : 'No machine yet. Choose one to start it:'}</span>
        ${machinesFor(t).map((m) => html`<button class="btn small" data-route-to=${m} @click=${() => pickMachine(ctx, t, { target: { value: m } })}>${m}</button>`)}`;
    } else if (admin && !isLead && !t.assignee && state.me.userId && ui.card && !c.skipTake && !c.confirmStart) {
      // Unassigned work on a technician's tablet: taking it is the first step (pass 1, #2); Start and the rest follow.
      actions = html`<button class="btn primary" data-take @click=${() => run(app.setAssignee(t.id, state.me.userId))}>${ico('user')} ${isItem ? 'Take this item' : 'Take this job'}</button>
        <button class="btn ghost" data-take-skip @click=${() => { c.skipTake = true; draw(); }}>Other actions…</button>`;
    } else if (admin) {
      const next = t.status === 'in_progress' ? ['paused', 'Pause', 'pause'] : t.status === 'paused' ? ['in_progress', 'Resume', 'play'] : ['in_progress', 'Start', 'play'];
      // Waiting work: Start is what comes next, so it is the primary button; on running or paused work it is Mark complete (A4).
      // But when the machine is already running a job, or this one isn't first in line, Start is the quiet button and asks
      // first, naming the running job and this job's place (C2A2).
      const startFirst = t.status === 'waiting';
      const warn = startFirst ? startWarning(state, t) : null;
      const asksFirst = !isLead && startFirst && !isItem;
      const completeBtn = asksFirst
        ? html`<button class="btn small ghost" data-detail-complete data-complete data-complete-waiting aria-label=${`Mark ${name} complete…`} @click=${() => { ui.confirmComplete = t.id; draw(); }}>${ico('check')} Mark complete…</button>`
        : html`<button class="btn ${startFirst ? 'ghost' : 'primary'}" data-detail-complete @click=${() => completeIt()}>${ico('check')} Mark complete</button>`;
      const statusBtn = html`<button class="btn ${startFirst && !warn ? 'primary' : 'ghost'}" data-detail-status=${next[0]} ?data-start-asks=${Boolean(warn)}
        @click=${() => { if (warn) { c.confirmStart = true; draw(); } else if (next[0] === 'in_progress') startIt(); else run(app.setStatus(t.id, next[0])); }}>${ico(next[2])} ${next[1]}${warn ? '…' : ''}</button>`;
      // On a technician's tablet (C2B1, T10): paused work has Resume as the big button, and finishing a job nobody has started
      // asks first, naming it, so a mis-tap on a shared tablet doesn't finish the wrong job.
      if (!isLead && t.status === 'paused' && !isItem) {
        actions = html`<button class="btn primary" data-detail-status="in_progress" @click=${() => run(app.setStatus(t.id, 'in_progress'))}>${ico('play')} Resume</button>
          <button class="btn ghost" data-detail-complete @click=${() => completeIt()}>${ico('check')} Mark complete</button>`;
      } else if (!isLead && startFirst && !isItem && ui.confirmComplete === t.id) {
        actions = html`<div class="confirm complete-confirm" role="alertdialog" aria-label=${`Mark ${name} complete?`} data-confirm-id=${`complete-${t.id}`} data-return-to="data-complete-waiting" data-complete-confirm>
            <span>Mark <strong>${name}</strong> (${whereText(state, t, done)}) complete? It hasn't been started.</span>
            <span class="my-actions"><button class="btn small complete-sm" data-complete-yes @click=${() => { ui.confirmComplete = null; completeIt(); }}>${ico('check')} Yes, mark complete</button>
              <button class="btn small" data-complete-no data-confirm-cancel @click=${() => { ui.confirmComplete = null; draw(); }}>Cancel</button></span></div>`;
      } else if (warn && c.confirmStart) {
        actions = html`<div class="confirm start-confirm" role="alertdialog" aria-label=${`Start ${name}?`} data-confirm-id=${`start-${t.id}`} data-return-to="data-detail-status" data-start-confirm>
          <span>Start <strong>${name}</strong> now? ${warn}</span>
          <span class="my-actions"><button class="btn small primary" data-start-yes @click=${() => { c.confirmStart = false; startIt(); }}>${ico('play')} ${takes ? 'Start and take it' : 'Start anyway'}</button>
            <button class="btn small" data-start-no data-confirm-cancel @click=${() => { c.confirmStart = false; draw(); }}>Cancel</button></span></div>`;
      } else actions = startFirst ? html`${statusBtn}${completeBtn}` : html`${completeBtn}${statusBtn}`;
    }
    return html`<div class="block status-block" data-status-block>${line}${progress}
      ${actions === nothing ? nothing : html`<div class="detail-actions actions-row">${actions}</div>`}</div>`;
  };

  // ---- the fields: click one to change it ----
  const caret = html`<span class="caret" aria-hidden="true">${ico('chev', 14)}</span>`;
  /** A drop-down drawn as the value (with a caret); the real <select> lies over it and shows when it has the focus. */
  const selectField = (display, sel) => html`<div class="dd edit pick">${display}${caret}${sel}</div>`;
  // When the task was added and by whom (the card used to say "Assigned 2 Dec").
  // Who gave it to them (pass 2, #4: technicians reassign each other's work now, so this was naming the wrong person).
  const assignNote = t.assignee
    ? html`<span class="dnote" data-assigned-date>since ${shortDate(t.assignedAt || t.createdAt)} by ${nameOf(state, t.assignedBy || t.createdBy)}</span>`
    : html`<span class="dnote" data-assigned-date>added ${shortDate(t.createdAt)} by ${nameOf(state, t.createdBy)}</span>`;
  // The Status drop-down asks the same questions as the buttons on a technician's tablet (pass 2, #9): finishing a job
  // nobody started, or starting one while the machine is busy or it isn't first in line.
  const statusPicked = (v) => {
    if (!isLead && !isItem && v === 'done' && t.status === 'waiting') { ui.confirmComplete = t.id; draw(); return; }
    if (!isLead && !isItem && v === 'in_progress' && t.status === 'waiting' && startWarning(state, t)) { c.confirmStart = true; c.skipTake = true; draw(); return; }
    run(app.setStatus(t.id, v));
  };
  const statusOptions = t.machine === UNASSIGNED ? ['waiting'] : isItem ? ['waiting', 'in_progress', 'paused', 'done'] : STATUSES;
  const statusRow = admin
    ? html`<dt>Status</dt><dd>${selectField(html`<span class="val" ?data-status-text=${!isItem}>${done.done ? 'Done' : statusLabel(t)}</span>`,
      isItem
        ? savedSelect({ key: `item-status:${t.id}`, stored: done.done ? 'done' : t.status, attrs: 'data-item-status', label: 'Status', onSave: (v) => run(app.setStatus(t.id, v)), options: statusOptions.map((s) => [s, statusLabel(t, s)]) })
        : savedSelect({ key: `status:${t.id}`, stored: done.done ? 'done' : t.status, attrs: 'data-status', label: `${name}: status`, onSave: (v) => statusPicked(v), options: statusOptions.map((s) => [s, STATUS_LABEL[s]]) }))}</dd>`
    : html`<dt>Status</dt><dd><div class="dd"><span class="val" data-status-text>${done.done ? 'Done' : statusLabel(t)}</span></div></dd>`;
  const assignRow = admin
    ? html`<dt>Assigned to</dt><dd>${selectField(html`${avatar(state, t.assignee)}<span class="val" ?data-assignee-text=${!isItem}>${nameOf(state, t.assignee)}</span> ${assignNote}`,
      isItem
        ? savedSelect({ key: `item-assign:${t.id}`, stored: t.assignee || '', attrs: 'data-item-assign', label: 'Assigned to', onSave: (v) => run(app.setAssignee(t.id, v || null)), options: [['', OPEN_LABEL], ...people.map((p) => [p.id, p.label])] })
        : savedSelect({ key: `assign:${t.id}`, stored: t.assignee || '', attrs: 'data-assign', label: `${name}: assigned to`, onSave: (v) => run(app.setAssignee(t.id, v || null)), options: [['', OPEN_LABEL], ...people.map((p) => [p.id, p.label])] }))}</dd>`
    : html`<dt>Assigned to</dt><dd><div class="dd">${avatar(state, t.assignee)}<span class="val" data-assignee-text>${nameOf(state, t.assignee)}</span> ${assignNote}</div></dd>`;
  const machineRow = isItem ? nothing : admin
    ? html`<dt>Machine</dt><dd>${selectField(html`<span class="val">${t.machine}</span>${isOther(t) ? nothing : html`<span class="dnote">${t.parts} parts</span>`}`,
      savedSelect({ key: `machine:${t.id}`, stored: t.machine, attrs: 'data-machine', label: `${name}: machine`, onSave: (v, el) => (v === UNASSIGNED ? run(app.setMachine(t.id, UNASSIGNED)) : pickMachine(ctx, t, { target: el })),
        options: [...machinesFor(t).map((m) => [m, m]), ...(t.status === 'waiting' && !done.done ? [[UNASSIGNED, 'Unassigned (decide later)']] : [])] }))}</dd>`
    : html`<dt>Machine</dt><dd><div class="dd"><span class="val">${t.machine}</span>${isOther(t) ? nothing : html`<span class="dnote">${t.parts} parts</span>`}</div></dd>`;
  // Reason (1.13.0): its own drop-down, on machine jobs and Task List items (which have their own list, and may have none).
  const OTHER_TEXT = '__other-words';
  const editOther = () => {
    c.reasonEdit = { text: t.reason === OTHER_REASON ? t.reasonOther || '' : '' }; draw();
    setTimeout(() => { const el = document.querySelector('input[name="cardReasonOther"]'); if (el) el.focus(); }, 0);
  };
  const saveOther = () => {
    const text = c.reasonEdit.text.trim();
    if (!text) return;
    c.reasonEdit = null;
    run(app.updateCard(t.id, { reason: OTHER_REASON, reasonOther: text }));
  };
  const reasonOptions = [...(isItem ? [['', 'No reason']] : []), ...[...new Set([...(isItem ? state.itemReasons : state.reasons), ...(t.reason && t.reason !== OTHER_REASON ? [t.reason] : [])])].map((r) => [r, r]),
    ...(t.reason === OTHER_REASON ? [[OTHER_REASON, reasonText(t)]] : []), [OTHER_TEXT, t.reason === OTHER_REASON ? 'Other: change the words…' : 'Other…']];
  const reasonRow = isOther(t) ? nothing : html`<dt>Reason</dt><dd>${c.reasonEdit
    ? html`<div class="controls reason-edit" data-reason-edit><input name="cardReasonOther" aria-label="Describe the reason" placeholder="Describe the reason" .value=${live(c.reasonEdit.text)}
          @input=${(e) => { c.reasonEdit.text = e.target.value; draw(); }} @keydown=${(e) => { if (e.key === 'Enter') saveOther(); }}>
        <button class="btn small primary" data-save-reason ?disabled=${!c.reasonEdit.text.trim()} @click=${saveOther}>Save</button>
        <button class="btn small" data-cancel-reason @click=${() => { c.reasonEdit = null; draw(); }}>Cancel</button></div>`
    : can('reason')
      ? selectField(html`<span class=${reasonText(t) ? 'val' : 'ph'} data-reason-text>${reasonText(t) || 'Add a reason'}</span>`,
        savedSelect({ key: `reason:${t.id}`, stored: t.reason || '', attrs: 'data-card-reason', label: `${name}: reason`, options: reasonOptions,
          onSave: (v) => { if (v === OTHER_TEXT) editOther(); else run(app.updateCard(t.id, { reason: v })); } }))
      : html`<div class="dd"><span data-reason-text>${reasonText(t) || '—'}</span></div>`}</dd>`;
  // Links between Task List items and machine jobs (1.13.0), shown and changed from either side.
  const refs = isItem ? jobsOf(state, t) : itemsOf(state, t.id);
  const link = (id) => (isItem ? app.linkJob(t.id, id) : app.linkJob(id, t.id));
  const unlink = (id) => (isItem ? app.unlinkJob(t.id, id) : app.unlinkJob(id, t.id));
  const linkRow = !admin && !refs.length ? nothing : html`<dt>${isItem ? 'Machine jobs' : 'Task List'}</dt><dd data-links-row><div class="links-row">
      ${refs.map((ref) => linkedList(ctx, [ref], { onRemove: admin && (isItem || !ref.record) ? (id) => run(unlink(id)) : null }))}
      ${admin && !c.linkPick ? html`<button class="link-btn" data-link-card @click=${() => { c.linkPick = { q: '' }; draw(); focusPicker(); }}>${refs.length ? 'Link…' : isItem ? 'Link a machine job…' : 'Link an item…'}</button>` : nothing}</div>
      ${admin && c.linkPick ? linkPicker(ctx, { want: isItem ? 'jobs' : 'items', jobNumber: t.jobNumber, taken: refs.map((x) => x.id), pick: c.linkPick,
        onClose: () => { c.linkPick = null; draw(); }, onPick: (id) => { c.linkPick = null; run(link(id)); } }) : nothing}</dd>`;
  // Parts and estimate of a machine task: shown, with Change… to correct a typo from Add task (pass 1, #6).
  const workRow = isItem ? nothing : html`<dt>${isOther(t) ? 'Time' : 'Parts, time'}</dt><dd>${c.workEdit ? workEditor() : html`<div class="dd wrap"><span data-work-text>${isOther(t) ? '' : `${t.parts} parts · `}${est(t) == null ? 'no estimate yet' : `est. ${t.machine === UNASSIGNED && !hasSetups(t) && !isOther(t) ? '~' : ''}${fmtMinutes(est(t))}`}${t.estimateOverrideMin != null && !isOther(t) ? ' (set by hand)' : ''}</span>
      ${can('parts') || (isOther(t) && can('title')) ? html` <button class="link-btn" data-change-work @click=${() => { c.workEdit = { parts: String(t.parts), est: t.estimateOverrideMin == null ? '' : String(t.estimateOverrideMin), error: null }; draw(); }}>Change…</button>` : nothing}</div>`}</dd>`;
  function workEditor() {
    const w = c.workEdit;
    const set = (k) => (e) => { w[k] = e.target.value; w.error = null; draw(); };
    const save = async () => {
      const parts = Number(w.parts);
      if (!Number.isInteger(parts) || parts <= 0) { w.error = 'Enter how many parts, a whole number above 0.'; draw(); return; }
      const estMin = w.est.trim() === '' ? null : Number(w.est);
      if (isOther(t) && estMin === null) { w.error = 'Enter how long it takes, in minutes.'; draw(); return; }
      if (estMin !== null && (!Number.isFinite(estMin) || estMin <= 0)) { w.error = 'The estimate is in minutes, above 0 (or blank to work it out from the job).'; draw(); return; }
      c.workEdit = null;
      run((isOther(t) ? Promise.resolve() : app.updateCard(t.id, { parts })).then(() => (estMin === (t.estimateOverrideMin ?? null) ? null : app.setOverride(t.id, estMin))));
    };
    return html`<div class="work-edit" data-work-edit>
      <div class="controls">
        ${isOther(t) ? nothing : html`<label class="field">Parts<input name="workParts" type="number" min="1" step="1" inputmode="numeric" .value=${w.parts} @input=${set('parts')}></label>`}
        <label class="field">${isOther(t) ? 'Time, min' : 'Estimate, min (blank = from the job)'}<input name="workEst" type="number" min="1" inputmode="numeric" placeholder=${String(est({ ...t, estimateOverrideMin: null }))} .value=${w.est} @input=${set('est')}></label>
      </div>
      ${w.error ? html`<p class="form-error" role="alert" data-work-error>${w.error}</p>` : nothing}
      <div class="controls"><button class="btn small primary" data-save-work @click=${save}>Save</button>
        <button class="btn small" data-cancel-work @click=${() => { c.workEdit = null; draw(); }}>Cancel</button></div></div>`;
  }
  const block = f.machines[t.machine] && f.machines[t.machine].blocks ? f.machines[t.machine].blocks.find((b) => b.id === t.id) : null;
  const expected = block && block.end ? block.end : null;
  // Late / At risk gets its own line under the date, so it is never cut short beside it (A3).
  const riskLine = risk ? html`<div class="risk-line ${risk.state === 'late' ? 't-late' : 't-risk'}" data-risk-line data-risk=${risk.state}>${riskWords(risk)}</div>` : nothing;
  const neededNote = risk
    ? nothing
    : t.neededBy && expected ? html`<span class="dnote">· on track, expected ${sameDay(expected, now) ? 'today' : fmtDay(expected, { weekday: true })}</span>` : nothing;
  const dateShown = (v) => (v ? fmtDay(new Date(`${v}T12:00:00`), { weekday: true, year: new Date(`${v}T12:00:00`).getFullYear() !== now.getFullYear() }) : null);
  // Read-only and empty: left out, so Comments aren't pushed below the fold by a column of dashes (C2B6).
  const neededRow = isItem || (!can('neededBy') && !t.neededBy) ? nothing : html`<dt>Needed by ${hint(NEEDED_HINT, 'data-needed-hint')}</dt><dd>${can('neededBy')
    ? html`<div class="dd edit date"><span class=${t.neededBy ? 'val' : 'ph'}>${dateShown(t.neededBy) || 'Add a date'}</span> ${neededNote}
        <input type="date" class="due-input dd-input" name="neededBy" aria-label="Needed by" min=${DUE_MIN} max=${DUE_MAX} .value=${t.neededBy || ''}
          @pointerdown=${openPickerOnTouch} @blur=${(e) => saveNeeded(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveNeeded(e.target); }}></div>
      ${riskLine}
      ${c.neededError ? html`<span class="form-error" role="alert" data-needed-error>Couldn't read that date, so it was not changed. Pick it from the calendar.</span>` : nothing}`
    : html`<div class="dd"><span data-needed-readonly>${t.neededBy ? dateLabel(t.neededBy) : '—'}</span> ${neededNote}</div>${riskLine}`}</dd>`;
  // From a tag photo: the MR number, and the photo in the Tag photos window.
  const mrReq = t.mr ? (state.mrRequests || []).find((r) => r.mr === t.mr) : null;
  const mrRow = !t.mr ? nothing : html`<dt>${t.mr.startsWith('MSC-') ? 'Number' : t.mr.startsWith('PRD-') ? 'Production tag' : 'MR tag'}</dt><dd data-card-mr><strong>${t.mr}</strong>${mrReq ? html` <button class="link-btn" data-card-mr-photo
    @click=${() => { ui.card = null; openTagPhotos(ui, mrReq.id); ui.tagPhotos.list = mrReq.status === 'check' ? 'check' : mrReq.status; draw(); }}>View tag photo</button>` : nothing}</dd>`;
  const requestedRow = isItem || (!can('requestedBy') && !t.requestedBy) ? nothing : html`<dt>Requested by</dt><dd>${can('requestedBy')
    ? html`<div class="dd edit text"><input name="requestedBy" class="requested-input dd-input" aria-label="Requested by" placeholder="Add who asked (engineer, customer, production)" .value=${t.requestedBy || ''}
        @blur=${(e) => saveRequested(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveRequested(e.target); }}></div>`
    : html`<div class="dd"><span data-requested-readonly>${t.requestedBy || '—'}</span></div>`}</dd>`;
  const dueRow = html`<dt>Due ${isItem ? nothing : hint(DUE_HINT, 'data-due-hint')}</dt><dd>${can('dueDate')
    ? html`<div class="dd edit date"><span class=${t.dueDate ? 'val' : 'ph'}>${dateShown(t.dueDate) || 'Add a date'}</span>
        <input type="date" class="due-input dd-input" name="dueDate" aria-label="Due" min=${DUE_MIN} max=${DUE_MAX} .value=${t.dueDate || ''}
          @pointerdown=${openPickerOnTouch} @blur=${(e) => saveDue(e.target)} @keydown=${(e) => { if (e.key === 'Enter') saveDue(e.target); }}></div>
      ${c.dueError ? html`<span class="form-error" role="alert" data-due-error>Couldn't read that date, so the due date was not changed. Pick it from the calendar.</span>` : nothing}
      ${t.scheduledDue && t.scheduledDue !== t.dueDate ? html`<span class="field-hint" data-due-moved>Moved from ${dateLabel(t.scheduledDue)}: the lab is closed that day.</span>` : nothing}`
    : html`<div class="dd wrap"><span data-due-readonly>${t.dueDate ? dateLabel(t.dueDate) : 'No due date'}</span>${t.scheduledDue && t.scheduledDue !== t.dueDate ? html` <span class="status-note" data-due-moved>(moved from ${dateLabel(t.scheduledDue)}: the lab is closed that day)</span>` : nothing}${isItem && t.assignee && t.assignee === state.me.userId ? html` <span class="status-note">(set by ${nameOf(state, t.createdBy)} — comment to ask for a change)</span>` : nothing}</div>`}</dd>`;
  // On a technician's tablet, empty optional dates sit behind one "Add Needed by, Requested by or Due" line, so Comments
  // (what they use most) still start on screen now that they can change every field (C2B6, 1.4.0).
  const hideEmpty = !isLead && !c.moreFields;
  const hidden = hideEmpty ? [
    !isItem && can('neededBy') && !t.neededBy ? 'Needed by' : null,
    !isItem && can('requestedBy') && !t.requestedBy ? 'Requested by' : null,
    can('dueDate') && !t.dueDate ? 'Due' : null,
    !isItem && admin && !t.urgent ? 'Urgent' : null, // also in the "⋯" menu
    !isItem && (can('parts') || (isOther(t) && can('title'))) && !c.workEdit ? isOther(t) ? 'time' : 'parts & time' : null,
    !refs.length && !c.linkPick ? (isItem ? 'machine jobs' : 'Task List link') : null,
  ].filter(Boolean) : [];
  const urgentRow = admin ? html`<dt>Urgent</dt><dd><div class="dd"><button class="toggle urgent-btn" role="switch" aria-checked=${t.urgent ? 'true' : 'false'} aria-pressed=${t.urgent ? 'true' : 'false'}
      aria-label=${`Urgent: ${name}`} data-panel-urgent @click=${() => run(app.toggleUrgent(t.id))}></button><span class="dnote">${t.urgent ? 'Goes before the rest of the line' : ''}</span></div></dd>` : nothing;
  const jobRow = isItem || isOther(t) ? html`<dt>Job</dt><dd>${c.jobEdit
    ? jobEditor()
    : html`<div class="dd"><span data-job>${isOther(t) && (t.jobNumber || GENERAL_JOB) === GENERAL_JOB ? 'None' : jobLine(state, t)}</span>${can('jobNumber') ? html` <button class="link-btn" data-change-job @click=${() => {
      // Blank means 0000, so the box starts empty for odd jobs (typing never makes "00002238").
      c.jobEdit = { jn: (t.jobNumber || GENERAL_JOB) === GENERAL_JOB ? '' : t.jobNumber, part: '', confirm: false, notSameFor: null }; draw();
    }}>Change</button>` : nothing}</div>`}</dd>` : nothing;
  const repeatRow = isItem ? html`<dt>Repeat</dt><dd data-repeat-row>${c.repeatEdit ? repeatEditor() : html`<div class="dd"><span data-repeat-value>${t.repeat ? repeatLabel(t.repeat) : 'Off'}</span>
    ${can('repeat') ? html` <button class="link-btn" data-change-repeat @click=${startRepeatEdit}>${t.repeat ? 'Change…' : 'Make it repeat…'}</button>
      ${t.repeat ? html`<button class="link-btn" data-stop-repeat @click=${() => run(app.stopRepeat(t.id))}>Stop repeating</button>` : nothing}` : nothing}</div>`}</dd>` : nothing;
  const completedRow = done.done ? html`<dt>Completed</dt><dd><div class="dd" data-completed-date>${stamp(done.at)}</div></dd>` : nothing;

  // ---- ⋯: Rename and Delete ----
  const menuItems = [
    can('title') ? { label: 'Rename…', icon: ico('edit'), attr: 'data-rename', onSelect: () => { c.renaming = true; c.titleDraft = t.title || ''; } } : null,
    admin && !isItem ? { label: t.urgent ? 'Remove urgent' : 'Mark urgent', icon: ico('flag'), attr: 'data-panel-menu-urgent', checked: Boolean(t.urgent), onSelect: () => run(app.toggleUrgent(t.id)) } : null,
    'sep',
    mayDelete ? null : { info: 'Delete: the lab lead, or whoever added it' },
    mayDelete ? { label: 'Delete…', icon: ico('trash'), attr: isItem ? 'data-delete-item' : 'data-panel-delete', danger: true, onSelect: () => { c.confirmDelete = true; } } : null,
  ].filter(Boolean);
  if (menuItems[0] === 'sep') menuItems.shift();
  const deleteConfirm = c.confirmDelete && mayDelete ? html`<div class="confirm panel-confirm" role="alertdialog" aria-label=${isItem ? 'Delete this item?' : `Delete ${name}?`}
      data-confirm-id=${`delete-${isItem ? 'item-' : ''}${t.id}`} data-return-to="data-panel-menu" data-delete-confirm>
      <span>${isItem ? 'Delete this item' : 'Delete this task'}${comments.length ? ` and its ${plural(comments.length, 'comment')}` : ''}?</span>
      <span class="menu-confirm-btns">${isItem
        ? html`<button class="btn small danger" data-confirm-delete-item @click=${() => { ui.card = null; run(app.deleteTask(t.id)); }}>Delete item</button>
          <button class="btn small" data-cancel-delete-item data-confirm-cancel @click=${() => { c.confirmDelete = false; draw(); }}>Cancel</button>`
        : html`<button class="btn small danger" data-confirm-delete @click=${() => { ui.card = null; run(app.deleteTask(t.id)); }}>Delete task</button>
          <button class="btn small" data-confirm-cancel @click=${() => { c.confirmDelete = false; draw(); }}>Cancel</button>`}</span></div>` : nothing;

  // ---- the sections under the fields. For a team member Comments come first (what they use most on a shared tablet), and
  // an empty description they can't change is left out, so Comments aren't pushed below the fold (C2B6). ----
  const teamOrder = !isLead;
  // Setups and the other cards of the same request (1.6.0).
  // Which setups a waiting card has (1.9.0): a tag photo adds them all, so the ones not needed are unticked here.
  const setupsEditor = (choices) => {
    const on = c.setupsEdit;
    const ids = choices.filter((x) => on.has(x.id)).map((x) => x.id);
    return html`<div class="setups-pick" data-setups-edit>
      <span class="status-note">Untick the ones not needed this time.</span>
      <div class="pick-group">${choices.map((x) => html`<label class="check"><input type="checkbox" data-edit-setup=${x.id} .checked=${on.has(x.id)}
        @change=${(e) => { if (e.target.checked) on.add(x.id); else on.delete(x.id); draw(); }}>
        ${x.name}<span class="status-note"> · ${fmtMinutes(setupsMinutes([x], Number(t.parts) || 0))}</span></label>`)}</div>
      ${ids.length ? nothing : html`<p class="form-error" data-setups-none>Keep at least one. If none are needed, delete this card instead.</p>`}
      <div class="controls"><button class="btn small primary" data-save-setups ?disabled=${!ids.length} @click=${() => { c.setupsEdit = null; run(app.setSetups(t.id, ids)); }}>Save</button>
        <button class="btn small" data-cancel-setups @click=${() => { c.setupsEdit = null; draw(); }}>Cancel</button></div></div>`;
  };
  const setupsBlock = () => {
    if (!hasSetups(t) && !t.requestId) return nothing;
    const doneN = hasSetups(t) ? Math.min(Number(t.setupsDone) || 0, t.setups.length) : 0;
    const sib = requestSiblings(state, t);
    const choices = hasSetups(t) ? setupChoices(t, state.jobs.get(t.jobNumber)) : [];
    const mayPick = choices.length > 1 && t.status === 'waiting' && !doneN && !done.done && can('parts');
    const machinesDone = [t, ...sib].filter((x) => isDone(x, state.completions).done).length;
    return html`<section class="block detail-block" data-setups-block>
      ${hasSetups(t) ? html`<div class="bh panel-head"><h3>Setups · ${doneN} of ${t.setups.length} done</h3>
          ${mayPick && !c.setupsEdit ? html`<button class="link small-link" data-change-setups @click=${() => { c.setupsEdit = new Set(t.setups.map((x) => x.id)); draw(); }}>${ico('edit', 14)} Change</button>` : nothing}</div>
        ${mayPick && c.setupsEdit ? setupsEditor(choices) : html`<ol class="setup-list" data-setup-list>${t.setups.map((x, i) => html`<li class=${i < doneN || done.done ? 'done' : i === doneN ? 'next' : ''} data-setup=${x.id}>
          ${i + 1}. ${x.name}<span class="status-note"> · ${fmtMinutes(setupsMinutes([x], Number(t.parts) || 0))}${i === doneN && !done.done ? ' · next' : ''}</span></li>`)}</ol>`}` : nothing}
      ${sib.length ? html`<div class="request-line" data-request>Same request on ${sib.length + 1} machines · ${machinesDone} of ${sib.length + 1} done:
        ${sib.map((x) => html` <button class="link-btn" data-open-sibling=${x.id} @click=${() => { ui.card = { id: x.id }; draw(); }}>${x.machine === UNASSIGNED ? cardPlace(x) : `${x.machine} (${isDone(x, state.completions).done ? 'done' : statusLabel(x)})`}</button>`)}</div>` : nothing}
    </section>`;
  };
  const descBlock = () => (!t.description && !can('description') && !conflicts.length ? nothing : html`
        <section class="block detail-block">
          <div class="bh panel-head"><h3>Description</h3>
            ${can('description') && !c.editing && t.description ? html`<button class="link small-link" data-edit-desc @click=${() => { c.editing = true; c.draft = t.description || ''; c.base = t.descriptionRev ?? null; draw(); }}>${ico('edit', 14)} Edit</button>` : nothing}</div>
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
            <textarea name="description" rows="5" aria-label="Description" .value=${live(c.draft)} @input=${(e) => { c.draft = e.target.value; }}></textarea>
            <div class="actions"><button class="btn ghost" @click=${() => { c.editing = false; c.merging = false; draw(); }}>Cancel</button><button class="btn primary" data-save-desc @click=${saveDesc}>Save</button></div>`
          : t.description ? html`<p class="desc" data-desc>${t.description}</p>`
            : can('description') ? html`<button class="desc-add ph" data-edit-desc data-desc @click=${() => { c.editing = true; c.draft = ''; c.base = t.descriptionRev ?? null; draw(); }}>Add a description…</button>`
              : html`<p class="desc" data-desc><span class="muted">No description.</span></p>`}
        </section>

`);
  const filesBlock = () => html`${filesSection(ctx, {
          holder: t, panel: c, canEdit: canEditLinks(t, who),
          onAdd: (link) => app.addLink(t.id, link), onRemove: (linkId) => app.removeLink(t.id, linkId),
        })}`;
  const activityBlock = () => html`${(t.dueLog || []).length ? html`<section class="block detail-block"><div class="bh"><h3>Activity</h3></div>
          <ul class="activity">${t.dueLog.map((e) => html`<li>${stamp(e.at)} · ${nameOf(state, e.by)} changed the due date from ${e.from ? dateLabel(e.from) : 'none'} to ${e.to ? dateLabel(e.to) : 'none'}</li>`)}</ul></section>` : nothing}`;
  const commentsBlock = () => html`
        <section class="block detail-block">
          <div class="bh"><h3>Comments${comments.length ? html` · <span data-panel-comment-count>${comments.length}</span>` : nothing}</h3></div>
          <div class="comments">${comments.map((x) => html`<div class="comment cm" data-comment=${x.id}>${avatar(state, x.by)}
            <div class="cm-body"><div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}${x.editedAt ? ' · edited' : ''}</span>
              ${x.by === state.me.userId ? html`<button class="link-btn" data-edit-comment @click=${() => { c.editComment = { id: x.id, text: x.text }; draw(); }}>Edit</button>` : nothing}
              ${x.by === state.me.userId || isLead
                ? (c.confirmDeleteComment === x.id
                  ? html`<span class="confirm" role="alertdialog" aria-label="Delete this comment?" data-confirm-id=${`delete-comment-${x.id}`} data-return-to="data-delete-comment" data-delete-comment-confirm>Delete this comment?
                      <button class="btn small danger" data-confirm-delete-comment @click=${() => { c.confirmDeleteComment = null; run(app.deleteComment(x.id)); }}>Delete</button>
                      <button class="btn small" data-cancel-delete-comment data-confirm-cancel @click=${() => { c.confirmDeleteComment = null; draw(); }}>Cancel</button></span>`
                  : html`<button class="link-btn" data-delete-comment @click=${() => { c.confirmDeleteComment = x.id; draw(); }}>Delete</button>`)
                : nothing}</div>
            ${c.editComment && c.editComment.id === x.id
              ? html`<textarea rows="3" name="editComment" aria-label="Edit comment" .value=${live(c.editComment.text)} @input=${(e) => { c.editComment.text = e.target.value; }}></textarea>
                <div class="actions"><button class="btn small" @click=${() => { c.editComment = null; draw(); }}>Cancel</button>
                  <button class="btn small primary" data-save-comment @click=${() => { const { id, text } = c.editComment; c.editComment = null; run(app.editComment(id, text)); }}>Save</button></div>`
              : html`<p>${x.text}</p>`}</div>
          </div>`)}
          ${comments.length ? nothing : html`<p class="empty">No comments yet.</p>`}</div>
          ${state.me.userId ? html`<textarea class="compose" name="comment" rows="2" aria-label="Add a comment" placeholder="Add a comment…" .value=${live(draft)} @input=${(e) => { const had = Boolean(draft.trim()); setDraft(e.target.value); if (had !== Boolean(e.target.value.trim()) || c.keepOpenNote) { c.keepOpenNote = false; draw(); } }}></textarea>
            <div class="actions"><button class="btn primary small" data-add-comment ?disabled=${c.posting} @click=${addComment}>Add comment</button></div>`
            : html`<div class="controls" data-need-who><span class="status-note">To comment, first choose who you are.${draft ? ' What you typed is kept.' : ''}</span>
                <button class="btn small primary" data-choose-who @click=${() => ctx.whoSwitch()}>Choose who you are</button></div>`}
        </section>
`;

  return html`<div class="overlay drawer-overlay" @click=${backdrop}>
    <div class="dialog drawer" role="dialog" aria-modal="true" aria-labelledby="card-title" data-dialog="card">
      <div class="dh">
        ${teamWho ? html`<div class="panel-who" data-panel-who>Using this PC: <strong>${nameOf(state, state.me.userId)}</strong> ·
          <button class="link-btn" data-panel-switch @click=${switchWho}>Not you? Switch</button></div>` : nothing}
        <div class="dh-top"><span data-panel-where>${whereText(state, t, done)}</span>
          <div class="acts">${menuItems.length ? html`<span class="menu-host">${menuTrigger(ctx, 'panel', { cls: 'ib', attr: 'data-panel-menu', label: `${name}: more`, content: ico('kebab', 18) })}
            ${menuList(ctx, 'panel', menuItems, { cls: 'panel-menu', label: `${name}: more` })}</span>` : nothing}
            <button class="ib" aria-label="Close" title="Close (Esc)" data-close-card @click=${close}>${ico('x', 18)}</button></div></div>
        ${c.renaming
          ? html`<div class="rename"><input name="title" aria-label="Title" .value=${live(c.titleDraft)} @input=${(e) => { c.titleDraft = e.target.value; }}
                @keydown=${(e) => { if (e.key === 'Enter') saveTitle(); }}>
              <button class="btn small primary" data-save-title @click=${saveTitle}>Save</button>
              <button class="btn small" @click=${() => { c.renaming = false; draw(); }}>Cancel</button></div>`
          : html`<h2 id="card-title" tabindex="-1" data-autofocus>${titleView(state, t)}</h2>`}
        <div class="dh-sub">${isItem ? `${jobLine(state, t)}${reasonText(t) ? ` · ${reasonText(t)}` : ''}` : workWords(t)}</div>
      </div>
      <div class="dbody">
        ${panelNotice(ctx)}
        ${c.keepOpenNote && isUnsaved() ? html`<p class="form-error" role="alert" data-keep-open>You have typed something that isn't saved yet, so the panel stayed open. Save it, or use Close (a comment is kept for you as a draft).</p>` : nothing}
        ${deleteConfirm}
        ${statusBlock()}
        <div class="block"><dl class="facts dl">
          ${statusRow}${assignRow}${machineRow}${jobRow}${reasonRow}${isItem ? nothing : folderRow(ctx, t, c, { can, done: done.done })}${hideEmpty && !c.workEdit ? nothing : workRow}${hideEmpty && !refs.length && !c.linkPick ? nothing : linkRow}${hideEmpty && !t.neededBy ? nothing : neededRow}${hideEmpty && !t.requestedBy ? nothing : requestedRow}${mrRow}${hideEmpty && !t.dueDate ? nothing : dueRow}${hideEmpty && !isItem && !t.urgent ? nothing : urgentRow}${repeatRow}${completedRow}
          ${hidden.length ? html`<dt></dt><dd><button class="link-btn more-fields" data-more-fields @click=${() => { c.moreFields = true; draw(); }}>${ico('plus', 14)} More: ${hidden.join(', ')}</button></dd>` : nothing}
        </dl></div>

        ${setupsBlock()}
        ${teamOrder ? html`${commentsBlock()}${descBlock()}${filesBlock()}${activityBlock()}` : html`${descBlock()}${filesBlock()}${activityBlock()}${commentsBlock()}`}
      </div>
    </div></div>`;
}

const sameDay = (a, b) => a.toDateString() === b.toDateString();
/** "8:30 am", or "Mon 7 Dec, 8:30 am" before today. */
function clockOrDay(iso, now) {
  const d = new Date(iso);
  return sameDay(d, now) ? fmtClock(d) : `${fmtDay(d, { weekday: true })}, ${fmtClock(d)}`;
}


/** Read-only panel for a finished card in History (description, dates, comments kept with the record). */
export function historyDetail(ctx) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const r = ui.histCard;
  const close = () => { ui.histCard = null; draw(); };
  const refs = r.machine === TASK_LIST ? jobsOf(state, r) : itemsOf(state, r.taskId);
  return html`<div class="overlay drawer-overlay" @click=${(e) => { if (outsideClick(e)) close(); }}>
    <div class="dialog drawer" role="dialog" aria-modal="true" aria-labelledby="history-title" data-dialog="history-card">
      <div class="dh"><div class="dh-top"><span>History · finished ${shortDate(r.finishedAt)}</span>
          <div class="acts"><button class="ib" aria-label="Close" title="Close (Esc)" @click=${close}>${ico('x', 18)}</button></div></div>
        <h2 id="history-title" tabindex="-1" data-autofocus>${titleView(state, r)}</h2></div>
      <div class="dbody">
      <div class="block"><dl class="facts dl"><dt>Queue</dt><dd><div class="dd">${r.machine}</div></dd>${r.mr ? html`<dt>${r.mr.startsWith('MSC-') ? 'Number' : 'Tag'}</dt><dd><div class="dd" data-history-mr>${r.mr}</div></dd>` : nothing}${r.folder && ctx.jobFolders ? html`<dt>Folder</dt><dd><div class="dd wrap"><button class="link-btn" data-open-folder @click=${() => ctx.jobFolders.drive.open(r.folder)}>${r.folder.split('/').pop()}</button></div></dd>` : nothing}${reasonText(r) && !r.other ? html`<dt>Reason</dt><dd><div class="dd" data-history-reason>${reasonText(r)}</div></dd>` : nothing}
        ${refs.length ? html`<dt>${r.machine === TASK_LIST ? 'Machine jobs' : 'Task List'}</dt><dd data-links-row><div class="links-row">${linkedList(ctx, refs)}</div></dd>` : nothing}<dt>Assigned</dt><dd><div class="dd">${shortDate(r.createdAt)}</div></dd><dt>Due</dt><dd><div class="dd">${r.dueDate ? shortDate(r.dueDate) : '—'}</div></dd>
        <dt>Completed</dt><dd><div class="dd wrap" data-history-done-by>${stamp(r.finishedAt)} · ${r.assignee ? doneByText(state, r, r.doneBy) : `done by ${nameOf(state, r.doneBy)}`}</div></dd></dl></div>
      <section class="block detail-block"><div class="bh"><h3>Description</h3></div><p class="desc">${r.description || html`<span class="muted">No description.</span>`}</p></section>
      ${(r.descriptionConflicts || []).length ? html`<section class="block detail-block" data-history-conflicts><h3>Other versions of the description</h3>
        ${r.descriptionConflicts.map((v) => html`<div class="comment"><div class="comment-head"><strong>${nameOf(state, v.by)}</strong><span class="status-note">${stamp(v.at)}</span></div><p>${v.text}</p></div>`)}</section>` : nothing}
      ${(r.dueLog || []).length ? html`<section class="block detail-block" data-history-duelog><h3>Due date changes</h3>
        ${r.dueLog.map((d) => html`<p class="status-note">${stamp(d.at)} · ${nameOf(state, d.by)}: ${d.from ? dateLabel(d.from) : 'none'} → ${d.to ? dateLabel(d.to) : 'none'}</p>`)}</section>` : nothing}
      ${(r.links || []).length ? filesSection(ctx, { holder: r, panel: (ui.histPanel && ui.histPanel.r === r ? ui.histPanel : (ui.histPanel = { r })) }) : nothing}
      <section class="block detail-block"><div class="bh"><h3>Comments</h3></div>${(r.comments || []).map((x) => html`<div class="comment cm">${avatar(state, x.by)}<div class="cm-body"><div class="comment-head"><strong>${nameOf(state, x.by)}</strong><span class="status-note">${stamp(x.at)}</span></div><p>${x.text}</p></div></div>`)}
        ${(r.comments || []).length ? nothing : html`<p class="empty">No comments.</p>`}</section>
    </div></div></div>`;
}
