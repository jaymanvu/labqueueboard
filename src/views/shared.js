import { OPEN_LABEL, STATUS_LABEL, TASK_LIST, UNASSIGNED } from '../core/constants.js';
import { kindOf, KIND_LABEL } from '../core/jobs.js';
import { isDone } from '../core/tasks.js';
import { jobColor } from '../core/jobColors.js';
import { titleWithoutJob } from '../core/itemLinks.js';

/** Display name for a user id from the People list; "Unassigned" for no one. */
export function nameOf(state, userId) {
  if (!userId) return OPEN_LABEL;
  const p = state.people.find((x) => x.id === userId);
  return (p && p.label) || 'Someone';
}

/** Tasks still on the board (not admin-Done, not completed by their assignee). */
export function liveTasks(state) {
  return state.tasks.filter((t) => !isDone(t, state.completions).done);
}

/**
 * Hours of queued work in the same style as the cards ("2 h 35 min") up to 10 hours; longer queues in whole hours
 * ("32 h"), where "141 h 24 min" would be harder to read. Whole, not decimal ("31.9 h"), so no screen mixes "31.9 h"
 * with "1 h 48 min" (C2B9).
 */
export const hours = (min) => (min < 600 ? _fmtMinutes(min) : `${Math.round(min / 60)} h`);

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 23 -> "23rd": a place in line. */
export const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;

/** A queue's work left, the same words on the board, the team view, the TV and the Calendar View: "2 h 18 min left". */
export const hoursLeft = (min) => `${hours(min)} left`;

/**
 * For a running task (from timeLeft in core/estimate.js) one number, never two: "25 min left", or "over by 1 h 2 min"
 * once it has run past its estimate. Once enough parts done are recorded (core/estimate.js rateReady) the time left
 * comes from the real rate per part and is said with "~" on every screen ("~5 h 30 min left"; "over by …" once every
 * part is done). Null for a task that isn't running or has no time left to give. While its machine is down:
 * "Stopped — machine down · 25 min left" (the time worked leaves the down time out, so it doesn't run over while it
 * can't be worked on).
 */
export function leftText(info) {
  if (!info || !info.running) return null;
  // The machine is down: the job is not being worked on, so its time stands still. Say so first.
  if (info.stopped) return info.minutes === null ? STOPPED_WORDS : `${STOPPED_WORDS} · ${leftWords(info)}`;
  if (info.minutes === null) return null;
  return leftWords(info);
}
/** What a running job's card says while its machine is down. */
export const STOPPED_WORDS = 'Stopped — machine down';
/** "~5 h 30 min left" (from the rate per part), "25 min left" or "over by 1 h 2 min": the one time-left wording. */
export function leftWords(info) {
  if (info.minutes === null || info.minutes === undefined) return '';
  if (info.basis === 'rate' && info.minutes > 0) return `~${_fmtMinutes(info.minutes)} left`;
  if (info.basis === 'parts' && info.minutes > 0) return `${_fmtMinutes(info.minutes)} left`;
  if (info.over > 0) return `over by ${_fmtMinutes(info.over)}`;
  return `${_fmtMinutes(info.minutes)} left`;
}
/**
 * A paused job, the same words on the board, the team view, the card panel and the TV: "Paused · 24 min left" (its time
 * worked is kept, so it is what was left when it was paused), "Paused · over by 21 min" or "Paused · ~2 h left".
 */
export function pausedText(info) {
  const w = info ? leftWords(info) : '';
  return w ? `Paused · ${w}` : 'Paused';
}

/**
 * True when a running job has run more than half again past its estimate (worked > 1.5 × estimate). The one threshold
 * for "over": its time text turns amber on the board, the team view and the TV (there is no separate Over chip any
 * more, C2A1), and My tasks adds a quiet note. Not counted as "at risk", which is about Needed by dates.
 */
export const BIG_OVER = 1.5;
export function bigOver(info, estimate) {
  return Boolean(info && info.running && !info.stopped && Number(estimate) > 0 && info.worked > BIG_OVER * Number(estimate));
}
/** The quiet words beside a big overrun whose time text doesn't already say "over by" (rate-based), or ''. */
export function overNote(info, estimate) {
  if (!bigOver(info, estimate)) return '';
  return /^over by/.test(leftWords(info)) ? '' : 'over its estimate';
}
/** The tooltip of a running job's time: how it is worked out, and the one "over" threshold. */
export function leftTitle(estimate) {
  const e = Number(estimate) > 0 ? ` (${_fmtMinutes(Math.round(BIG_OVER * Number(estimate)))} for this ${_fmtMinutes(Number(estimate))} job)` : '';
  return `${LEFT_TITLE}. It turns amber once the job has worked more than ${BIG_OVER}× its estimate${e}.`;
}

export function titleOf(state, task) {
  if (_isOther(task)) return _shownJob(task) ? `${task.jobNumber} · ${task.title}` : task.title;
  const job = state.jobs.get(task.jobNumber);
  return `${task.jobNumber} · ${job ? job.partName : 'Unknown job'}`;
}

/** The job number on its own color (1.13.0); nothing for odd jobs (0000). */
export function jobTag(state, jobNumber) {
  if (!jobNumber || jobNumber === '0000') return _nothing;
  const job = state.jobs.get(jobNumber);
  return _html`<span class="jtag" data-job-tag=${jobNumber} title=${job ? `${jobNumber} · ${job.partName}` : jobNumber} style="background:${jobColor(state, jobNumber) || '#5B6472'}">${jobNumber}</span>`;
}
/** A Task List item's title without its job number in front (the tag says it). */
export const itemTitle = (t) => titleWithoutJob(t.title, t.jobNumber);
/** The title as drawn: a colored job number, then the part (machine job) or the title (Task List item). Reads as titleOf(). */
export function titleView(state, t) {
  if (_isOther(t)) return _html`${jobTag(state, t.jobNumber)}${_shownJob(t) ? _html`<span class="sr-only"> · </span>` : ''}${t.title}`;
  if (t.machine === TASK_LIST) return _html`${jobTag(state, t.jobNumber)}${t.jobNumber && t.jobNumber !== '0000' ? _html`<span class="sr-only"> </span>` : ''}${itemTitle(t)}`;
  const job = state.jobs.get(t.jobNumber);
  return _html`${jobTag(state, t.jobNumber)}<span class="sr-only"> · </span>${job ? job.partName : 'Unknown job'}`;
}

/** What a machine card says under its title: "8 parts · First article", or "Other" for a task with no parts (1.16.0). */
export const workWords = (t) => (_isOther(t) ? 'Other' : `${t.parts} parts · ${reasonText(t)}`);
export function reasonText(task) {
  if (_isOther(task)) return 'Other';
  return task.reason === 'Other' && task.reasonOther ? task.reasonOther : task.reason;
}

/** When the task last entered its current status (ISO), from the status log. */
export function since(task) {
  const log = task.statusLog || [];
  for (let i = log.length - 1; i >= 0; i--) if (log[i].status === task.status) return log[i].at;
  return null;
}

import { html as _html, nothing as _nothing } from 'lit-html';
import { live as _live } from 'lit-html/directives/live.js';
import { dueState } from '../core/cards.js';
import { fmtIsoDate, fmtDay, fmtMinutes as _fmtMinutes } from '../core/format.js';
import { repeatLabel } from '../core/repeat.js';
import { linkList as _linkList } from '../core/links.js';
import { clipIcon as _clipIcon, ico as _ico } from './icons.js';

export const todayIso = () => fmtIsoDate(new Date());

/** "12 Dec" from 'YYYY-MM-DD' or an ISO time. */
export function shortDate(v) {
  if (!v) return '—';
  const d = v.length === 10 ? new Date(`${v}T12:00:00`) : new Date(v);
  return fmtDay(d);
}

/** "12 Dec", or "12 Dec 2027" when the year isn't this year (so a change of year is never hidden). */
export function dateLabel(v, now = new Date()) {
  if (!v) return '—';
  const d = v.length === 10 ? new Date(`${v}T12:00:00`) : new Date(v);
  if (d.getFullYear() === now.getFullYear()) return shortDate(v);
  return fmtDay(d, { year: true });
}

/** People on the list (not removed), by name, so every picker lists them in the same order. keep: also include this id. */
export function activePeople(state, keep = null) {
  return state.people.filter((p) => p.active !== false || (keep && p.id === keep))
    .sort((a, b) => String(a.label || '').localeCompare(String(b.label || ''), 'en', { sensitivity: 'base' }));
}

/** A queue's header count: "1 running · 1 paused · 2 waiting", leaving out the parts that are 0. */
export function queueCounts(q) {
  const n = (s) => q.filter((t) => t.status === s).length;
  const parts = [[n('in_progress'), 'running'], [n('paused'), 'paused'], [n('waiting'), 'waiting']].filter(([k]) => k > 0);
  return parts.length ? parts.map(([k, w]) => `${k} ${w}`).join(' · ') : 'nothing queued';
}

/** One line under the Due date and Needed by boxes, so the two dates aren't confused. */
export const DUE_HINT = 'When this task should be done. After it the card says Overdue.';
export const NEEDED_HINT = 'When the requester needs the results. The card says At risk if the forecast finishes later.';

/** "1 comment", "3 comments" (many: the plural when it isn't word + s). */
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Overdue / Due today / due date / repeat / new / comments, for any card. */
export function cardTags(state, t, { unread: isNew = false } = {}) {
  let unread = isNew;
  const ds = dueState(t, todayIso(), state.completions);
  const n = (state.comments || []).filter((c) => c.taskId === t.id).length;
  const nLinks = _linkList(t).length;
  // A finished card needs no attention, so it never says New.
  if (unread && (t.status === 'done' || isDone(t, state.completions).done)) unread = false;
  return _html`${ds === 'overdue' ? _html`<span class="chip overdue" data-due-tag="overdue">Overdue</span>` : ds === 'today' ? _html`<span class="chip duetoday" data-due-tag="today">Due today</span>` : _nothing}
    ${t.dueDate && !ds ? _html`<span class="tag" data-due>Due ${shortDate(t.dueDate)}</span>` : _nothing}
    ${t.neededBy ? _html`<span class="tag" data-needed-by>Needed by ${shortDate(t.neededBy)}</span>` : _nothing}
    ${t.requestedBy ? _html`<span class="tag" data-requested-by>For ${t.requestedBy}</span>` : _nothing}
    ${t.repeat ? _html`<span class="tag" data-repeat title=${repeatLabel(t.repeat)}>↻ ${repeatLabel(t.repeat)}</span>` : _nothing}
    ${nLinks ? _html`<span class="tag clip" data-link-count title=${`${nLinks} file link${nLinks === 1 ? '' : 's'}`} aria-label=${`${nLinks} file link${nLinks === 1 ? '' : 's'}`}>${_clipIcon}${nLinks}</span>` : _nothing}
    ${n ? _html`<span class="tag" data-comment-count>${n} comment${n === 1 ? '' : 's'}</span>` : _nothing}
    ${unread ? _html`<span class="tag new" data-unread title="New comment or newly assigned to you since you last opened it">New</span>` : _nothing}`;
}

/** Task List item or machine task title. */
/** "0000 · General / odd jobs" for a Task List item (or any task). */
export function jobLine(state, t) {
  const jn = t.jobNumber || '0000';
  const job = state.jobs.get(jn);
  return `${jn} · ${job ? job.partName : jn === '0000' ? 'General / odd jobs' : 'Unknown job'}`;
}

export function cardTitle(state, t) {
  return t.machine === 'Task List' ? t.title : titleOf(state, t);
}

/** Status word for a card: Task List items aren't a machine queue, so "To do", not "Waiting". */
export function statusLabel(t, status = t.status) {
  return t.machine === TASK_LIST && status === 'waiting' ? 'To do' : STATUS_LABEL[status];
}

/**
 * Who a finished task is credited to: its assignee, plus "marked done by Lead" when someone else (the
 * admin) marked it done; for unassigned work, "done by Lead". by: who marked it done (doneBy).
 */
export function doneByText(state, t, by) {
  const assignee = t.assignee || null;
  if (!assignee) return by ? `done by ${nameOf(state, by)}` : OPEN_LABEL;
  return by && by !== assignee ? `${nameOf(state, assignee)} · marked done by ${nameOf(state, by)}` : nameOf(state, assignee);
}

// ---- forecast, Needed by risk, parts done and down time: shared by the board, team view, TV and calendar ----
import { forecast as _forecast } from '../core/calendar.js';
import { risksIn as _risksIn, riskLabel as _riskLabel, riskText as _riskText } from '../core/risk.js';
import { isOther as _isOther, shownJob as _shownJob } from '../core/other.js';
import { progressOf as _progressOf, progressCount as _progressCount, progressWords as _progressWords, hasSetups } from '../core/estimate.js';
import { canSetProgress as _canSetProgress } from '../core/cards.js';
import { downText as _downText } from '../core/downtime.js';
import { estimateFn as _estimateFn } from '../app/app.js';

const fcCache = new WeakMap();
/**
 * The Calendar View forecast for this board state (with lab hours and machine down time), and the Needed by
 * risks from it. Kept per state object for a second, so the screens drawn together use one forecast.
 * @returns {{f: object, risks: Map<string, object>}}
 */
export function forecastFor(state, now = new Date()) {
  const hit = fcCache.get(state);
  if (hit && Math.abs(hit.at - now.getTime()) < 1000) return hit.value;
  const f = _forecast({ tasks: state.tasks, completions: state.completions, hours: state.hours, now, estimateOf: _estimateFn(state), downtime: state.downtime || [] });
  const value = { f, risks: _risksIn(f, fmtIsoDate(now)) };
  fcCache.set(state, { at: now.getTime(), value });
  return value;
}

/** The red "Late" / amber "At risk" chip for a machine task with a Needed by date (nothing otherwise). */
export function riskChip(r, { long = false } = {}) {
  if (!r) return _nothing;
  return _html`<span class="chip ${r.state === 'late' ? 'late' : 'atrisk'}" data-risk=${r.state} title=${_riskText(r)}>${_riskLabel(r)}${long ? ` · ${_riskText(r)}` : ''}</span>`;
}

/** A thin bar and "3 of 8 parts done" for a task with parts done recorded (nothing otherwise). */
export function progressBar(t, { words = true } = {}) {
  const p = _progressOf(t);
  if (!p) return _nothing;
  const pct = Math.round((p.done / p.of) * 100);
  const label = p.unit === 'setups' ? 'Setups done' : 'Parts done';
  return _html`<div class="progress" data-progress=${`${p.done}/${p.of}`} title=${`${_progressWords(p)} done`}>
    <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax=${p.of} aria-valuenow=${p.done} aria-label=${label}><span style="width:${pct}%"></span></div>
    ${words ? _html`<span class="progress-words">${_progressWords(p)} done</span>` : _nothing}</div>`;
}

/**
 * Parts done on a running task, with −1 / +1 and a box to set the number, for whoever may record it (the
 * admin, or the person running it); a read-only bar for everyone else.
 */
export function progressControls(ctx, t, { onComplete = null } = {}) {
  const { app, run } = ctx;
  const state = app.state;
  if (t.status !== 'in_progress' || t.machine === TASK_LIST || _isOther(t)) return progressBar(t);
  if (!_canSetProgress(t, { role: app.role, me: state.me.userId })) return progressBar(t);
  // Parts, or setups for a job with several (1.6.0): the same counter.
  const pc = _progressCount(t) || { done: 0, of: 0 };
  const done = pc.done;
  const of = pc.of;
  const unit = pc.unit === 'setups' ? 'setup' : 'part';
  const pct = of ? Math.round((done / of) * 100) : 0;
  const set = (e) => {
    clearPartsDraft(t.id);
    const n = Number(e.target.value);
    if (e.target.value.trim() === '' || !Number.isInteger(n) || n < 0) { e.target.value = String(done); return; }
    run(app.setPartsDone(t.id, Math.min(n, of)));
  };
  // A number typed without Enter is saved after a short pause (and before the name times out on a shared PC),
  // so it is never silently dropped.
  const typed = (e) => {
    const input = e.target;
    clearPartsDraft(t.id);
    const save = () => { partsDrafts.delete(t.id); if (input.isConnected || input.value.trim() !== '') set({ target: input }); };
    partsDrafts.set(t.id, { timer: setTimeout(save, PARTS_SAVE_MS), save });
  };
  // Enter saves (leaving the box fires its change) and keeps the cursor in the box with the number selected.
  const partsEnter = (e) => {
    if (e.key !== 'Enter') return;
    const input = e.target;
    input.blur(); input.focus(); input.select();
  };
  return _html`<div class="progress edit" data-progress-edit=${t.id} data-progress=${`${done}/${of}`}>
    <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax=${of} aria-valuenow=${done} aria-label=${unit === 'setup' ? 'Setups done' : 'Parts done'}><span style="width:${pct}%"></span></div>
    <span class="progress-set">
      <button class="btn small" data-parts-minus aria-label=${`One ${unit} fewer done on ${titleOf(state, t)}`} ?disabled=${done <= 0} @click=${() => run(app.stepPartsDone(t.id, -1))}>−</button>
      <input name="partsDone" type="number" inputmode="numeric" min="0" max=${of} aria-label=${`${unit === 'setup' ? 'Setups' : 'Parts'} done on ${titleOf(state, t)}`} .value=${partsDrafts.has(t.id) ? String(done) : _live(String(done))}
        @input=${typed} @change=${set} @keydown=${partsEnter}>
      <span class="progress-words">of ${of} ${unit}${of === 1 ? '' : 's'} done</span>
      <button class="btn small" data-parts-plus aria-label=${`One more ${unit} done on ${titleOf(state, t)}`} ?disabled=${done >= of} @click=${() => run(app.stepPartsDone(t.id, 1))}>+</button>
    </span>${hasSetups(t) && done < of ? _html`<div class="next-setup" data-next-setup>Next: <strong>${t.setups[done].name}</strong></div>` : _nothing}${of > 0 && done >= of ? allPartsDone(of, onComplete, unit) : _nothing}</div>`;
}

/** Parts-done numbers typed but not saved yet, by task id: {timer, save}. */
const partsDrafts = new Map();
const PARTS_SAVE_MS = 1500;
function clearPartsDraft(id) {
  const d = partsDrafts.get(id);
  if (d) { clearTimeout(d.timer); partsDrafts.delete(id); }
}
/** Save every parts-done number typed but not saved yet (before the name on a shared PC is cleared). */
export function flushPartsDrafts() {
  for (const [id, d] of [...partsDrafts]) { clearTimeout(d.timer); partsDrafts.delete(id); d.save(); }
}

/** At N of N parts done the job is still In progress until someone marks it complete: say so. */
function allPartsDone(of, onComplete, unit = 'part') {
  return _html`<div class="all-parts-done" data-all-parts-done>All ${of} ${unit}${of === 1 ? '' : 's'} done —
    ${onComplete ? _html`<button class="btn small complete-sm" data-all-done-complete @click=${onComplete}>Mark complete</button>` : 'mark it complete when the job is finished.'}</div>`;
}

/** The words on a running job's time left. */
export const LEFT_TITLE = 'Time left: the estimate minus the time worked (only the lab’s working hours count, never time the machine was down), or once 2 parts done (or a quarter of them) are recorded, “~” the time per part so far × the parts still to do';

/** The red "Down — Calibration, back 2:00 pm" line for a machine that is down now (nothing otherwise). */
export function downLine(entry, now, cls = 'down-line') {
  if (!entry) return _nothing;
  return _html`<div class="${cls}" data-down-state title=${entry.note || ''}>${_downText(entry, now)}${entry.note && entry.reason !== 'Other' ? _html`<span class="down-note"> · ${entry.note}</span>` : _nothing}</div>`;
}

// ---- saving: errors said in plain words where the person is looking (n3 E4 E5 E12) ----
/** A save that failed, in plain words for the lab (never an internal code like "folder-unavailable"). */
export function saveErrorWords(e) {
  const code = (e && (e.code || e.message)) || 'unknown error';
  if (code === 'folder-unavailable' || code === 'unavailable') return "Couldn't save — the data folder can't be reached. Nothing was changed; try again when it's back.";
  if (code === 'read-only') return 'This PC is read-only until the app is updated.';
  if (code === 'not-allowed' || code === 'not-yours') return "That's not something this role can change.";
  if (code === 'update-failed') return 'The update could not be started. Nothing was changed; try again in a while.';
  if (code === 'bucket-missing') return 'That bucket was removed on another PC. Nothing was changed.';
  if (code === 'setups-started') return 'It has been started, so its setups can’t be changed any more. Nothing was changed.';
  if (code === 'setups-machine') return 'Its setups are for the other kind of machine, so it can’t go there. Nothing was changed.';
  return `Couldn't save — try again. (${code})`;
}

/**
 * Inside an open panel or form: that the data folder can't be reached (so nothing typed here can be saved yet), and
 * the last save error, so neither is hidden under the panel.
 */
export function panelNotice(ctx, { toast = true } = {}) {
  const c = ctx.app.state.connection;
  const down = !c.readOnly && (!c.ok || c.offline);
  return _html`${down ? _html`<p class="form-error panel-offline" role="status" data-panel-offline>The data folder can't be reached, so changes here can't be saved until it's back.</p>` : _nothing}
    ${toast && ctx.ui.toast ? _html`<div class="toast" role="alert" data-panel-toast>${ctx.ui.toast}</div>` : _nothing}`;
}

/** True while a panel or form that shows its own save errors is open (the header toast is then not repeated). */
export const panelOpen = (ui) => Boolean(ui.card || ui.add || ui.addItem);

/** A person's initial in a small circle (a dashed empty circle for Unassigned), with their name for screen readers. */
export function avatar(state, userId, { size = 'sm', label = true } = {}) {
  // Unassigned: a faint outline of a person, not an empty circle (which on the Task List is the Mark complete button, C2A10).
  if (!userId) return _html`<span class="av ${size} none" title=${OPEN_LABEL}>${_ico('user', size === 'sm' ? 14 : 16)}${label ? _html`<span class="sr-only">${OPEN_LABEL}</span>` : _nothing}</span>`;
  const name = nameOf(state, userId);
  return _html`<span class="av ${size}" title=${name} aria-hidden="true">${(name || '?').trim().charAt(0).toUpperCase()}</span>`;
}

/** A small paperclip and the number of file links on a card (nothing without links). */
export function clipCount(t, ctx = null) {
  const n = _linkList(t).length;
  if (!n) return _nothing;
  const words = `${n} file link${n === 1 ? '' : 's'}`;
  // With ctx the paperclip opens the card's panel at its Files (B11); otherwise it is only a count.
  if (ctx) {
    return _html`<button class="clip clip-btn" data-link-count data-open-files title=${`${words}: open`} aria-label=${`${words}: open the files`}
      @click=${(e) => { e.stopPropagation(); ctx.ui.card = { id: t.id, scrollTo: 'files' }; ctx.draw(); }}>${_clipIcon}${n}</button>`;
  }
  return _html`<span class="clip" data-link-count title=${words} aria-label=${words}>${_clipIcon}${n}</span>`;
}

/**
 * Before Start on a waiting machine job: why it might be a mistake, or null. "Atos Q is already running 2238 · Gear
 * (Alex), and this job is 3rd in line." Start then asks first instead of being the primary button (C2A2).
 */
export function startWarning(state, t) {
  if (!t || t.status !== 'waiting' || t.machine === TASK_LIST) return null;
  const live = liveTasks(state);
  const running = live.filter((x) => x.machine === t.machine && x.status === 'in_progress' && x.id !== t.id);
  const waiting = live.filter((x) => x.machine === t.machine && x.status === 'waiting');
  const pos = _orderQueue(waiting, t.machine).findIndex((x) => x.id === t.id);
  if (!running.length && pos <= 0) return null;
  const who = (x) => (x.assignee ? ` (${nameOf(state, x.assignee)})` : '');
  const parts = [];
  if (running.length) parts.push(`${t.machine} is already running ${running.map((x) => `${titleOf(state, x)}${who(x)}`).join(' and ')}`);
  if (pos > 0) parts.push(`${running.length ? 'this job is' : 'This job is'} ${ordinal(pos + 1)} in line`);
  return `${parts.join(', and ')}.`;
}
import { orderQueue as _orderQueue } from '../core/tasks.js';


/**
 * One request on several machines (1.6.0): the other cards added with this one, live or done, and the words for it
 * on a card ("· also CMM", "· CMM done").
 */
export function requestSiblings(state, t) {
  if (!t || !t.requestId) return [];
  return state.tasks.filter((x) => x.id !== t.id && x.requestId === t.requestId);
}
/** Where a request's other card is: its machine, or for one still in Unassigned the kind it waits for (1.8.0). */
export const cardPlace = (t) => (t.machine === UNASSIGNED ? `${kindOf(t) ? `${KIND_LABEL[kindOf(t)]}, ` : ''}no machine yet` : t.machine);
export function requestWords(state, t) {
  const sib = requestSiblings(state, t);
  if (!sib.length) return '';
  return sib.map((x) => (isDone(x, state.completions).done ? ` · ${x.machine} done` : ` · also ${cardPlace(x)}`)).join('');
}

/**
 * A click on a window's dark backdrop (1.7.1): only when the mouse button was also pressed there. Pressing inside the
 * window (say, to select text in a field) and letting go outside makes the browser report a click on the backdrop,
 * which used to close the window and lose what was typed.
 */
let pressedOn = null;
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => { pressedOn = e.target; }, true);
export function outsideClick(e) {
  return e.target === e.currentTarget && pressedOn === e.currentTarget;
}

/**
 * The MR tag a task came from and its extra bags: {mr, extras: [mr]}, or null. The number is on the task; a request
 * whose number was typed in after its task was made still names the task, so that is looked up too.
 */
export function mrLabels(state, t) {
  const reqs = state.mrRequests || [];
  const mr = t.mr || (reqs.find((r) => r.mr && (r.taskIds || []).includes(t.id)) || {}).mr;
  if (!mr) return null;
  return { mr, extras: reqs.filter((r) => r.status === 'extra' && r.parent === mr && r.mr).map((r) => r.mr).sort() };
}

/** The tag's number beside a task's parts line ("MR-000002", "MR-000002 +1" with one extra bag); nothing without one. */
export function mrChip(state, t) {
  const l = mrLabels(state, t);
  if (!l) return _nothing;
  const words = l.mr.startsWith('MSC-') ? `Number ${l.mr}` : `${l.mr.startsWith('PRD-') ? 'Production' : 'MR'} tag ${l.mr}${l.extras.length ? `, extra ${l.extras.length === 1 ? 'bag' : 'bags'}: ${l.extras.join(', ')}` : ''}`;
  return _html`<span class="mr-chip" data-mr-chip=${l.mr} title=${words}><span aria-hidden="true">${l.mr}${l.extras.length ? ` +${l.extras.length}` : ''}</span><span class="sr-only">${words}</span></span>`;
}
