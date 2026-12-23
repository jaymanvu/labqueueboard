import { DEFAULT_REASONS, DEFAULT_ITEM_REASONS, TASK_LIST, MACHINES, GENERAL_JOB, GENERAL_JOB_NAME, OTHER_REASON, UNASSIGNED } from '../core/constants.js';
import { canEditField, canSetProgress, canDeleteTask, isTaskList, validDueDate } from '../core/cards.js';
import { nextOccurrence, repeatProblem } from '../core/repeat.js';
import { hashPin, verifyPin, validPin } from '../core/pin.js';
import { fmtIsoDate } from '../core/format.js';
import { normalizeJobNumber, jobDocId, jobNeeds, groupFor, timesFor, jobSetups, KIND_MACHINES, kindOf, machinesFor, setupCards, setupChoices } from '../core/jobs.js';
import { estimateFor, historyStats, historyWindow, estimateAccuracy, enteredMinutes, timeLeft, hasSetups, progressCount } from '../core/estimate.js';
import { rankAtEnd, rankForMove, rankBefore, rankAt, orderQueue, isDone, toHistoryRecord } from '../core/tasks.js';
import { normalizeHours, changeProblem, weekProblem, allMachines } from '../core/calendar.js';
import { workingDayFor } from '../core/hours.js';
import { normalizeDowntime, downProblem } from '../core/downtime.js';
import { normalizeOwners, normalizeToday, mondayOf, turnsFrom, swapPatch, lineAfterMove } from '../core/week.js';
import { linkedIds } from '../core/itemLinks.js';
import { normalizeLayout, staleEntries, STANDARD_PREFS, GROUPS, SORTS, LAYOUT_COLORS, MAX_BUCKETS, NAME_MAX, moveBucket } from '../core/layout.js';
import { missingColors, validColor } from '../core/jobColors.js';
import { withCheckFlag } from '../core/time.js';
import { canEditLinks, cleanLinkPath, linkPathProblem, isRunnable, linkList, samePath } from '../core/links.js';
import { countPatch } from './jobFolders.js';
import { isOther, mscClashes, mscId, mscNumber, nextMsc } from '../core/other.js';
import { SERIES, kindOfNumber, tagNumber, normalizeBatches, printedOverlap, runFor } from '../core/mrTags.js';
import { CHECK_TYPES, autoProblems, fieldsOf, cleanReading, countText, isPrd, isoDate, requestDocId, taskFrom } from '../core/mrRequests.js';
import { mrId, parseMrId } from '../core/mrTags.js';

const err = (code) => Object.assign(new Error(code), { code });

/**
 * Flatten history/{week} docs ({records: {taskId: record}}) into records carrying their weekId. A record more than
 * 3× its estimate reads as "Check this one — not counted" until the admin counts it (older records too).
 */
function flattenHistory(docs) {
  const out = [];
  for (const d of docs) for (const r of Object.values(d.data.records || {})) out.push(withCheckFlag({ ...r, weekId: d.id }));
  return out;
}

/**
 * App state from live subscriptions, plus the actions each role may take.
 * @param {{store, me: {userId: string}, role: 'admin'|'team'|'tv', now?: () => Date}} opts
 */
/** How long a new comment or assignment is marked New for its assignee (until they open the card). */
export const NEW_FOR_MS = 2 * 86400000;

export function createApp({ store, me, role, now = () => new Date() }) {
  const listeners = new Set();
  let state = {
    role,
    me,
    jobs: new Map(),
    tasks: [],
    completions: {},
    people: [],
    reasons: [],
    reasonsLoaded: false,
    itemReasons: DEFAULT_ITEM_REASONS,
    itemReasonsDoc: null,
    colors: {},
    colorsDoc: null,
    settings: {},
    hours: normalizeHours(null),
    hoursDoc: null,
    downtime: [],
    downtimeDoc: null,
    owners: normalizeOwners(null),
    ownersDoc: null,
    today: {},
    todayDoc: null,
    mrBatches: [],
    prdBatches: [],
    mrRequests: [],
    history: [],
    historyWeeks: [],
    comments: [],
    seen: {},
    layouts: {},
    connection: { ok: true, lastUpdate: null, error: null, confirmed: false, offline: false },
  };
  const emit = () => { for (const l of listeners) l(state); };
  const live = new Set(); // subscriptions that have delivered a confirmed (not cached) snapshot
  let total = 0;
  let confirmedResolve;
  const confirmed = new Promise((r) => { confirmedResolve = r; });
  const set = (key, patch, meta) => {
    const fresh = !(meta && meta.fromCache);
    if (fresh) live.add(key);
    const allLive = live.size === total;
    state = {
      ...state,
      ...patch,
      connection: { ...state.connection, confirmed: allLive, lastUpdate: fresh ? now() : state.connection.lastUpdate },
    };
    if (allLive) confirmedResolve();
    emit();
  };
  const lost = (e) => {
    state = { ...state, connection: { ...state.connection, ok: false, error: (e && e.code) || 'unavailable' } };
    emit();
  };

  const pending = [];
  const first = () => { let done; pending.push(new Promise((r) => { done = r; })); return () => done(); };
  const subs = [];
  const watchCol = (path, toPatch) => {
    total += 1;
    const ready = first();
    subs.push(store.watchCollection(path, (docs, meta) => { set(path, toPatch(docs), meta); ready(); }, (e) => { lost(e); ready(); }));
  };
  const watchDoc = (path, toPatch) => {
    total += 1;
    const ready = first();
    subs.push(store.watchDoc(path, (data, meta) => { set(path, toPatch(data), meta); ready(); }, (e) => { lost(e); ready(); }));
  };
  const cleanTasks = (t) => Object.fromEntries(Object.entries(t || {}).filter(([, v]) => Boolean(v)));
  watchCol('jobs', (docs) => ({ jobs: new Map(docs.map((d) => [d.data.jobNumber, d.data])) }));
  watchCol('tasks', (docs) => ({ tasks: docs.map((d) => ({ ...d.data, id: d.id })) }));
  watchCol('completions', (docs) => ({ completions: Object.fromEntries(docs.map((d) => [d.id, cleanTasks(d.data.tasks)])) }));
  watchCol('people', (docs) => ({ people: docs.map((d) => ({ ...d.data, id: d.id })) }));
  watchCol('history', (docs) => ({ history: flattenHistory(docs), historyWeeks: docs.map((d) => d.id).sort() }));
  watchCol('comments', (docs) => ({ comments: docs.map((d) => ({ ...d.data, id: d.id })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) }));
  watchCol('seen', (docs) => ({ seen: Object.fromEntries(docs.map((d) => [d.id, d.data.tasks || {}])) }));
  watchCol('layouts', (docs) => ({ layouts: Object.fromEntries(docs.map((d) => [d.id, d.data])) }));
  watchDoc('settings/reasons', (data) => ({ reasons: (data && data.list) || [], reasonsLoaded: true }));
  watchDoc('settings/itemReasons', (data) => ({ itemReasons: data && Array.isArray(data.list) ? data.list : DEFAULT_ITEM_REASONS, itemReasonsDoc: data || null }));
  watchDoc('settings/colors', (data) => ({ colors: data || {}, colorsDoc: data || null }));
  watchDoc('settings/app', (data) => ({ settings: data || {} }));
  watchDoc('settings/hours', (data) => ({ hours: normalizeHours(data), hoursDoc: data || null }));
  watchDoc('settings/downtime', (data) => ({ downtime: normalizeDowntime(data), downtimeDoc: data || null }));
  watchDoc('settings/owners', (data) => ({ owners: normalizeOwners(data), ownersDoc: data || null }));
  watchDoc('settings/today', (data) => ({ today: normalizeToday(data), todayDoc: data || null }));
  watchDoc('settings/jobFolders', (data) => ({ jobFolders: { on: Boolean(data && data.on), issues: (data && Array.isArray(data.issues) && data.issues) || [] } }));
  watchDoc('settings/numbers', (data) => ({ numbers: data || {} }));
  watchCol('mrBatches', (docs) => ({ mrBatches: normalizeBatches(docs) }));
  watchCol('prdBatches', (docs) => ({ prdBatches: normalizeBatches(docs) }));
  watchCol('mrRequests', (docs) => ({ mrRequests: docs.map((d) => ({ ...d.data, id: d.id })) }));

  const iso = () => now().toISOString();
  const task = (id) => {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) throw err('task-missing');
    return t;
  };
  const logEntry = (status) => ({ status, at: iso(), by: me.userId });
  const isAdmin = () => role === 'admin';
  const requirePerson = () => { if (!me.userId) throw err('no-person'); };
  /**
   * Marking a machine job complete with fewer parts done recorded than it has: set parts done to the full count, keeping
   * the number it had (partsDoneWas, 'none' when nothing was recorded) so Undo / Reopen can put it back (C2B12). {} when nothing changes.
   */
  const allPartsPatch = (t) => {
    // Setups (1.6.0): finishing it finishes every setup; Undo puts the count back.
    if (hasSetups(t)) return (t.setupsDone || 0) >= t.setups.length ? {} : { setupsDone: t.setups.length, setupsDoneWas: t.setupsDone ?? 'none', setupsDoneAt: iso(), setupsDoneBy: me.userId };
    if (isTaskList(t) || isOther(t) || !Number.isInteger(t.parts) || t.parts <= 0 || (t.partsDone || 0) >= t.parts) return {};
    return { partsDone: t.parts, partsDoneWas: t.partsDone ?? 'none', partsDoneAt: iso(), partsDoneBy: me.userId };
  };
  const partsBackPatch = (t) => (hasSetups(t)
    ? (t.setupsDoneWas == null ? {} : { setupsDone: t.setupsDoneWas === 'none' ? 0 : t.setupsDoneWas, setupsDoneWas: null })
    : (t.partsDoneWas == null ? {} : { partsDone: t.partsDoneWas === 'none' ? null : t.partsDoneWas, partsDoneWas: null }));
  const adminOnly = () => { if (!isAdmin()) throw err('not-allowed'); };
  /** Running the queue (1.4.0): the admin, or a team member under their own name. */
  const saveSettingsDoc = async (path, patch) => {
    if (await store.getDoc(path)) await store.updateDoc(path, patch);
    else await store.setDoc(path, patch);
  };
  const mineOnly = (id) => { if (task(id).assignee !== me.userId) throw err('not-yours'); };
  /** Save part of my own layout, clearing away what is out of date. */
  const saveLayout = async (patch) => {
    const live = new Set(state.tasks.map((t) => t.id));
    const old = state.connection.confirmed ? staleEntries(state.layouts[me.userId], live, fmtIsoDate(now())) : {};
    await saveSettingsDoc(`layouts/${me.userId}`, { ...patch, ...Object.fromEntries(['tasks', 'day'].filter((k) => old[k] || patch[k]).map((k) => [k, { ...old[k], ...patch[k] }])) });
  };
  /** Save a color for each job that has none (jobs with work on the board choose first). A color that can't be saved is no error: it is tried again. */
  const saveMissingColors = async (extra = []) => {
    const onBoard = new Set(state.tasks.filter((t) => !isTaskList(t) && !isDone(t, state.completions).done).map((t) => t.jobNumber));
    const saved = (await store.getDoc('settings/colors')) || {};
    const add = missingColors([...new Set([...state.jobs.keys(), ...extra])], saved, onBoard);
    if (add.size) await saveSettingsDoc('settings/colors', Object.fromEntries([...add].map(([jn, c]) => [jobDocId(jn), c]))).catch(() => {});
    return add.size;
  };
  const waitingIds = (machine) => orderQueue(state.tasks.filter((t) => !isDone(t, state.completions).done), machine).filter((t) => t.status === 'waiting').map((t) => t.id);
  /** After a job was moved by hand: keep it on the side of the Today line it was put on. */
  const keepLine = async (id, side = null) => {
    const t = task(id);
    const line = state.today[t.machine];
    const next = line ? lineAfterMove(line, waitingIds(t.machine), id, side) : null;
    // Only a mark for the team: the move itself is saved, so a line that can't be saved is no error.
    if (next) await store.updateDoc('settings/today', { [t.machine]: next }).catch(() => {});
  };
  const runsQueue = () => {
    if (isAdmin()) return;
    if (role !== 'team') throw err('not-allowed');
    requirePerson();
  };
  /** Ranks are per machine queue, or per person on the Task List. */
  const queueTasks = (t) => (isTaskList(t) ? state.tasks.filter((x) => isTaskList(x) && x.assignee === t.assignee) : state.tasks);
  /** After an undo/reopen of a repeating item: delete its next item if nobody has used it yet. */
  async function removeUntouchedNext(t) {
    if (!t.repeat && !t.seriesId) return;
    const nextId = `${t.seriesId || t.id}-r${(t.occurrence || 1) + 1}`;
    const n = state.tasks.find((x) => x.id === nextId);
    if (!n) return;
    const used = n.status !== 'waiting' || isDone(n, state.completions).done || (n.dueLog || []).length
      || state.comments.some((c) => c.taskId === nextId);
    if (!used) await store.deleteDoc(`tasks/${nextId}`);
  }
  /** Fixed-schedule monthly repeats remember the series' first due date (so the 31st comes back after February). */
  const withAnchor = (repeat, dueDate) => (repeat && repeat.from === 'due' && !repeat.anchor && dueDate ? { ...repeat, anchor: dueDate } : repeat);
  /**
   * Make sure a Task List item's job number is in the Job library. 0000 (odd jobs) is created on first
   * use; any other new number needs a part name, and is saved with no machine times and no cavities
   * ("cavities not set": the first Add task for it asks for them, so shots are never guessed as 1 per shot).
   */
  async function ensureJobForItems(jobNumber, partName = null) {
    const jn = normalizeJobNumber(jobNumber) || GENERAL_JOB;
    if (state.jobs.get(jn) || (await store.getDoc(`jobs/${jobDocId(jn)}`))) return jn;
    const name = jn === GENERAL_JOB ? GENERAL_JOB_NAME : (partName || '').trim();
    if (!name) throw err('job-missing');
    await store.setDoc(`jobs/${jobDocId(jn)}`, { jobNumber: jn, partName: name, cavities: null, partsPerShot: null, estimateFrom: {} });
    await saveMissingColors([jn]);
    return jn;
  }
  async function upsert(path, patch) {
    try { await store.updateDoc(path, patch); } catch (e) {
      if (e && e.code && e.code !== 'invalid_argument') throw e;
      await store.setDoc(path, patch);
    }
  }

  // Completion entries are merged one key at a time (null clears one), never rewritten whole,
  // so an admin's reopen and a team member's completion at the same moment both survive.
  async function removeCompletion(t) {
    if (!t.assignee) return;
    const mine = state.completions[t.assignee];
    if (!mine || !mine[t.id]) return;
    await store.updateDoc(`completions/${t.assignee}`, { tasks: { [t.id]: null } });
  }

  const app = {
    get state() { return state; },
    /** "Who are you?": the person acting on this PC right now (null = nobody selected). */
    setMe(userId) { me.userId = userId || null; state = { ...state, me: { ...me } }; emit(); },
    get role() { return role; },
    ready: Promise.resolve().then(() => Promise.all(pending)),
    /** Resolves once every subscription has delivered a live (not cached) snapshot. */
    confirmed,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Folder store status → connection banner: unreachable folder, recovery, newer-format read-only. */
    setStoreStatus({ ok, error = null, readOnly = false, lastOk = null }) {
      state = { ...state, connection: { ...state.connection, ok, error, readOnly, lastUpdate: lastOk || state.connection.lastUpdate } };
      emit();
    },
    setOffline(offline) {
      if (state.connection.offline === offline) return;
      state = { ...state, connection: { ...state.connection, offline } };
      emit();
    },
    close() { subs.forEach((u) => u()); listeners.clear(); },

    // ---- admin ----
    async ensureDefaults() {
      if (!(await store.getDoc('settings/reasons'))) await store.setDoc('settings/reasons', { list: DEFAULT_REASONS });
      await ensureJobForItems(GENERAL_JOB);
    },
    async saveJob(job) {
      runsQueue();
      const jobNumber = normalizeJobNumber(job.jobNumber);
      if (!jobNumber) throw err('bad-job-number');
      const cavities = Number(job.cavities);
      const doc = {
        ...job,
        jobNumber,
        cavities,
        partsPerShot: Number(job.partsPerShot) || cavities,
        estimateFrom: job.estimateFrom || {},
      };
      await store.setDoc(`jobs/${jobDocId(jobNumber)}`, doc);
      await saveMissingColors([jobNumber]);
      return jobNumber;
    },
    async addTask({ machine, jobNumber, parts, reason, reasonOther = null, assignee = null, estimateOverrideMin = null, urgent = false, job: savedJob = null, dueDate = null, description = '', neededBy = null, requestedBy = '', setups = null, requestId = null, mr = null, machineKind = null }) {
      runsQueue();
      const jn = normalizeJobNumber(jobNumber);
      // 0000 gathers unrelated odd jobs: machine times and history for it would mean nothing.
      if (jn === GENERAL_JOB) throw err('general-job');
      const job = savedJob || (jn && state.jobs.get(jn));
      if (!job) throw err('job-missing');
      if (!validDueDate(dueDate) || !validDueDate(neededBy)) throw err('bad-date');
      if (machine !== UNASSIGNED && !MACHINES.includes(machine)) throw err('bad-machine');
      // Unassigned (no machine yet): its times are asked for when it goes to a machine.
      if (machine !== UNASSIGNED && jobNeeds(job, machine) !== 'ok') throw err('time-missing');
      if (!Number.isInteger(parts) || parts <= 0) throw err('bad-parts');
      // Setups (1.6.0): the ticked ones, copied from the job so later changes to the job don't change this task.
      let chosen = null;
      const kind = machine === UNASSIGNED && KIND_MACHINES[machineKind] ? machineKind : null;
      if (setups != null) {
        // Setups belong to a kind of machine: the machine's own, or in Unassigned the kind it waits for (1.8.0).
        if (machine === UNASSIGNED && !kind) throw err('bad-setups');
        const list = jobSetups(job, kind ? KIND_MACHINES[kind][0] : machine);
        chosen = setups.map((id) => list.find((x) => x.id === id)).filter(Boolean).map((x) => ({ id: x.id, name: x.name, minPerPart: Number(x.minPerPart) || 0, setupMin: Number(x.setupMin) || 0 }));
        if (!chosen.length || chosen.length !== setups.length) throw err('bad-setups');
      }
      const id = store.newId('tasks');
      await store.setDoc(`tasks/${id}`, {
        machine, jobNumber: jn, parts, reason, reasonOther, assignee, urgent,
        status: 'waiting', rank: rankAtEnd(state.tasks, machine, urgent),
        estimateOverrideMin, excludeFromHistory: false,
        dueDate: dueDate || null, dueLog: [], description: String(description || '').trim(), descriptionBy: me.userId,
        neededBy: neededBy || null, requestedBy: String(requestedBy || '').trim(),
        ...(chosen ? { setups: chosen, setupsDone: 0 } : {}), ...(requestId ? { requestId } : {}), ...(mr ? { mr } : {}), ...(kind ? { machineKind: kind } : {}),
        statusLog: [logEntry('waiting')], createdAt: iso(), createdBy: me.userId, doneAt: null, doneBy: null,
      });
      return id;
    },
    /**
     * An "Other" task (1.16.0): machine work that isn't a parts job. It has a title and a typed time, and gets the next
     * MSC number. jobNumber is optional; a new one needs newJobPart (the part name).
     */
    async addOther({ machine, title, minutes, jobNumber = null, newJobPart = null, assignee = null, urgent = false, dueDate = null, description = '', neededBy = null, requestedBy = '' }) {
      runsQueue();
      const name = String(title || '').trim();
      if (!name) throw err('bad-title');
      if (!(Number(minutes) > 0)) throw err('bad-minutes');
      if (machine !== UNASSIGNED && !MACHINES.includes(machine)) throw err('bad-machine');
      if (!validDueDate(dueDate) || !validDueDate(neededBy)) throw err('bad-date');
      const jn = await ensureJobForItems(jobNumber, newJobPart);
      const n = nextMsc(state);
      const id = store.newId('tasks');
      await store.setDoc(`tasks/${id}`, {
        machine, jobNumber: jn, other: true, title: name, parts: 1, reason: OTHER_REASON, reasonOther: name, assignee, urgent, mr: mscId(n),
        status: 'waiting', rank: rankAtEnd(state.tasks, machine, urgent),
        estimateOverrideMin: Math.max(1, Math.round(Number(minutes))), excludeFromHistory: true,
        dueDate: dueDate || null, dueLog: [], description: String(description || '').trim(), descriptionBy: me.userId,
        neededBy: neededBy || null, requestedBy: String(requestedBy || '').trim(),
        statusLog: [logEntry('waiting')], createdAt: iso(), createdBy: me.userId, doneAt: null, doneBy: null,
      });
      // Remembered apart from the task, so a deleted task's number is never given out again.
      await saveSettingsDoc('settings/numbers', { msc: n });
      return id;
    },
    // ---- job folders on M: (1.17.0; src/app/jobFolders.js) ----
    /** Turning them on or off is the lead's; the issues are written by whichever PC runs them. */
    async saveJobFolders(patch) {
      if ('on' in patch) adminOnly();
      await saveSettingsDoc('settings/jobFolders', patch);
    },
    /** The next MSC number for tasks that came without one (the cards of one request share it). */
    async giveNumber(ids, mr) {
      for (const id of ids) await store.updateDoc(`tasks/${id}`, { mr });
      await saveSettingsDoc('settings/numbers', { msc: mscNumber(mr) });
    },
    /** Which folder is this job's. found: the app found it by itself; otherwise the lead chose it. */
    async setJobFolder(jobNumber, folder, { found = false } = {}) {
      if (!found) adminOnly();
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, { folder });
      if (!found) await app.settleFolderIssue(jobNumber);
    },
    /** The lead agreed to add the usual dimensionals folders to an older job. */
    async allowJobFolders(jobNumber) {
      adminOnly();
      const issue = state.jobFolders.issues.find((i) => i.jobNumber === jobNumber);
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, { folderOk: true, ...(issue && issue.jobPath ? { folder: issue.jobPath } : {}) });
      await app.settleFolderIssue(jobNumber);
    },
    async settleFolderIssue(jobNumber) {
      const issues = state.jobFolders.issues.filter((i) => i.jobNumber !== jobNumber);
      if (issues.length !== state.jobFolders.issues.length) await saveSettingsDoc('settings/jobFolders', { issues });
    },
    /** The words in the brackets of the task's folder; blank goes back to following its Reason. One folder, so every card of the request. */
    async setFolderReason(id, text) {
      requirePerson();
      const t = task(id);
      if (!canEditField('folderReason', t, { role, me: me.userId })) throw err('not-allowed');
      const words = String(text || '').trim() || null;
      for (const x of state.tasks) if (x.id === id || (t.mr && x.mr === t.mr && x.jobNumber === t.jobNumber)) await store.updateDoc(`tasks/${x.id}`, { folderReason: words });
    },
    /** Take the count from the folder again after it was set by hand. */
    async countFromFolder(id) {
      requirePerson();
      const t = task(id);
      if (!canSetProgress(t, { role, me: me.userId })) throw err('not-allowed');
      const patch = countPatch(t, (t.counted && t.counted.units) || 0, { force: true });
      if (patch) await store.updateDoc(`tasks/${id}`, patch);
    },
    /** Give a new number to a task that took the same one as another PC's at the same moment. Returns how many. */
    async fixMscClashes() {
      const list = mscClashes(state);
      for (const x of list) await store.updateDoc(`tasks/${x.id}`, { mr: x.mr });
      if (list.length) await saveSettingsDoc('settings/numbers', { msc: Math.max(...list.map((x) => mscNumber(x.mr))) });
      return list.length;
    },
    /** True when no task, live or in History, uses this job number (so deleting it loses nothing). */
    jobUnused(jobNumber) {
      return !state.tasks.some((t) => (t.jobNumber || (isTaskList(t) ? GENERAL_JOB : null)) === jobNumber)
        && !state.history.some((r) => r.jobNumber === jobNumber);
    },
    /** Delete a job nothing uses (e.g. a mistyped number). 0000 and jobs with tasks or history stay. */
    async deleteJob(jobNumber) {
      adminOnly();
      if (jobNumber === GENERAL_JOB) throw err('not-allowed');
      if (!app.jobUnused(jobNumber)) throw err('job-in-use');
      await store.deleteDoc(`jobs/${jobDocId(jobNumber)}`);
    },
    async setStatus(id, status) {
      runsQueue();
      const t = task(id);
      if (t.machine === UNASSIGNED && status !== 'waiting') throw err('no-machine');
      if (status !== 'done') {
        // Reopening from the Status menu: clear a team completion too, and an untouched next repeat.
        const wasDone = isDone(t, state.completions).done;
        await removeCompletion(t);
        if (wasDone) await removeUntouchedNext(t);
      }
      const patch = { status, statusLog: [...(t.statusLog || []), logEntry(status)] };
      if (status === 'done') Object.assign(patch, { doneAt: iso(), doneBy: me.userId }, allPartsPatch(t));
      else Object.assign(patch, { doneAt: null, doneBy: null }, partsBackPatch(t));
      await store.updateDoc(`tasks/${id}`, patch);
      if (status === 'done' && t.repeat) await app.createNextRepeat(id);
    },
    /** beforeId (Task List items): drop the item just above that one in the new person's list; null = the end. */
    async setAssignee(id, userId, { beforeId } = {}) {
      runsQueue();
      const t = task(id);
      // Clear the previous assignee's completion entry so it can't count again if the task comes back.
      if (t.assignee && t.assignee !== (userId || null)) await removeCompletion(t);
      const patch = { assignee: userId || null, assignedAt: iso(), assignedBy: me.userId };
      if (isTaskList(t) && (userId || null) !== t.assignee) {
        const theirs = state.tasks.filter((x) => isTaskList(x) && x.assignee === (userId || null) && x.id !== id);
        patch.rank = beforeId !== undefined && t.status === 'waiting'
          ? rankAt([...theirs, { ...t, assignee: userId || null }], TASK_LIST, id, beforeId)
          : rankAtEnd(theirs, TASK_LIST, t.urgent);
      }
      await store.updateDoc(`tasks/${id}`, patch);
    },
    /** Change only the given job fields (nested objects merge; null clears a value). */
    async updateJob(jobNumber, patch) {
      runsQueue();
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, patch);
    },
    /** Move a task to another machine. If its job has no time there, `times` must supply it. */
    async setMachine(id, machine, { times = null, beforeId, lineSide = null } = {}) {
      runsQueue();
      const t = task(id);
      if (isTaskList(t) || machine === TASK_LIST) throw err('not-allowed');
      if (t.machine === machine) return;
      // Back to Unassigned only while nobody has started it (running work has a machine).
      if (machine === UNASSIGNED && t.status !== 'waiting') throw err('started');
      // A task's setups are for one kind of machine: Atos Q and Atos C share theirs; the CMM has its own (1.6.0).
      // In Unassigned the task keeps its kind (machineKind, 1.8.0) and goes only to a machine of that kind.
      if (machine !== UNASSIGNED && !machinesFor(t).includes(machine)) throw err('setups-machine');
      const job = state.jobs.get(t.jobNumber);
      if (job && !isOther(t) && machine !== UNASSIGNED && jobNeeds(job, machine) !== 'ok') {
        if (!times) throw err('time-missing');
        await app.updateJob(t.jobNumber, { [groupFor(machine, job)]: times });
      }
      const others = state.tasks.filter((x) => x.id !== id);
      const rank = beforeId !== undefined && t.status === 'waiting'
        ? rankAt([...others, { ...t, machine }], machine, id, beforeId)
        : rankAtEnd(others, machine, t.urgent);
      // Who moved it and when: the person running the new machine is told if urgent work arrives there.
      const kind = machine === UNASSIGNED ? kindOf(t) : null;
      await store.updateDoc(`tasks/${id}`, { machine, rank, movedAt: iso(), movedBy: me.userId, ...(kind || t.machineKind ? { machineKind: kind } : {}) });
      if (t.status === 'waiting') await keepLine(id, lineSide);
    },
    /** Change which of its job's setups a waiting card has (1.9.0): at least one, and only before any is done. */
    async setSetups(id, ids) {
      runsQueue();
      const t = task(id);
      if (!t.setups || !t.setups.length) throw err('bad-setups');
      if (t.status !== 'waiting' || t.setupsDone) throw err('setups-started');
      const setups = setupChoices(t, state.jobs.get(t.jobNumber)).filter((x) => ids.includes(x.id))
        .map((x) => ({ id: x.id, name: x.name, minPerPart: Number(x.minPerPart) || 0, setupMin: Number(x.setupMin) || 0 }));
      if (!setups.length || setups.length !== new Set(ids).size) throw err('bad-setups');
      await store.updateDoc(`tasks/${id}`, { setups });
    },
    /** Put a waiting task just above beforeId in its own queue (null = the end). False when nothing changes. */
    async moveTo(id, beforeId, lineSide = null) {
      runsQueue();
      const t = task(id);
      if (t.status !== 'waiting') return false;
      const rank = rankAt(queueTasks(t), t.machine, id, beforeId);
      if (rank === null || rank === t.rank) { if (lineSide) await keepLine(id, lineSide); return false; }
      await store.updateDoc(`tasks/${id}`, { rank });
      await keepLine(id, lineSide);
      return true;
    },
    /**
     * A card dropped by drag and drop. Board: `to` is a machine. Task List: `to` is a person id, or null
     * for Open. beforeId is the card it was dropped above (null = the end). A job with no time on the new
     * machine throws 'time-missing' unless `times` is given, as with setMachine. lineSide: 'above' | 'below' when
     * it was dropped right at the machine's Today line.
     */
    async dropTask(id, { to, beforeId = null, times = null, lineSide = null }) {
      runsQueue();
      const t = task(id);
      if (isDone(t, state.completions).done) return false;
      if (isTaskList(t)) {
        if (to === TASK_LIST || MACHINES.includes(to)) throw err('not-allowed');
        if ((to || null) !== (t.assignee || null)) { await app.setAssignee(id, to || null, { beforeId }); return true; }
        return app.moveTo(id, beforeId);
      }
      if (!MACHINES.includes(to) && to !== UNASSIGNED) throw err('not-allowed');
      if (to !== t.machine) { await app.setMachine(id, to, { times, beforeId, lineSide }); return true; }
      return app.moveTo(id, beforeId, lineSide);
    },
    async toggleUrgent(id) {
      runsQueue();
      const t = task(id);
      await store.updateDoc(`tasks/${id}`, { urgent: !t.urgent, urgentAt: iso(), urgentBy: me.userId });
    },
    async setOverride(id, minutes) {
      runsQueue();
      if (isOther(task(id)) && !(Number(minutes) > 0)) throw err('bad-minutes'); // its time comes from nowhere else
      await store.updateDoc(`tasks/${id}`, { estimateOverrideMin: minutes ?? null });
    },
    async move(id, dir) {
      runsQueue();
      const t = task(id);
      const rank = rankForMove(queueTasks(t), t.machine, id, dir);
      if (rank === null) return false;
      await store.updateDoc(`tasks/${id}`, { rank });
      await keepLine(id);
      return true;
    },
    async moveBefore(id, targetId) {
      runsQueue();
      const t = task(id);
      const target = task(targetId);
      if (isTaskList(t) && target.assignee !== t.assignee) return false;
      const rank = rankBefore(queueTasks(t), t.machine, id, targetId);
      if (rank === null) return false;
      await store.updateDoc(`tasks/${id}`, { rank });
      await keepLine(id);
      return true;
    },
    async reopen(id) {
      runsQueue();
      const t = task(id);
      const wasDone = isDone(t, state.completions).done;
      await removeCompletion(t);
      if (t.status === 'done') await app.setStatus(id, 'waiting');
      else if (wasDone) {
        const back = partsBackPatch(t);
        if (Object.keys(back).length) await store.updateDoc(`tasks/${id}`, back);
        await removeUntouchedNext(t);
      }
    },
    async deleteTask(id) {
      requirePerson();
      if (!canDeleteTask(task(id), { role, me: me.userId })) throw err('not-allowed');
      const t = task(id);
      await removeCompletion(t);
      for (const c of state.comments.filter((x) => x.taskId === id)) await store.deleteDoc(`comments/${c.id}`);
      await store.deleteDoc(`tasks/${id}`);
    },
    async setEstimateFrom(jobNumber, group, mode) {
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, { estimateFrom: { [group]: mode } });
    },
    /** Count a History record or leave it out. countFlagged keeps "Count it" on a record that needed checking (over 3× its estimate). */
    async setExcluded(weekId, taskId, excluded) {
      await store.updateDoc(`history/${weekId}`, { records: { [taskId]: { excluded, countFlagged: !excluded } } });
    },
    async setTaskExcluded(id, excluded) {
      task(id);
      await store.updateDoc(`tasks/${id}`, { excludeFromHistory: excluded, countFlagged: !excluded });
    },
    /**
     * Add a person; returns their id. Adding the name of someone who was removed brings them back
     * (same id, so their past work shows their name again) instead of making a second entry.
     */
    async addPerson({ userId, label }) {
      adminOnly();
      const name = String(label || '').trim();
      if (!name) throw err('bad-name');
      const removed = state.people.find((p) => p.active === false && String(p.label || '').toLowerCase() === name.toLowerCase());
      if (removed) { await store.updateDoc(`people/${removed.id}`, { active: true }); return removed.id; }
      await store.setDoc(`people/${userId}`, { label: name, active: true });
      return userId;
    },
    /** Unfinished machine tasks and Task List items assigned to this person. */
    openWorkFor(userId) {
      return state.tasks.filter((t) => t.assignee === userId && !isDone(t, state.completions).done).length;
    },
    /** The same, split: {jobs: machine tasks, items: Task List items}. */
    openWorkSplit(userId) {
      const open = state.tasks.filter((t) => t.assignee === userId && !isDone(t, state.completions).done);
      return { jobs: open.filter((t) => !isTaskList(t)).length, items: open.filter((t) => isTaskList(t)).length };
    },
    /**
     * Remove a person; their unfinished machine jobs go to Open (default) or to reassignTo, and their Task List items
     * to itemsTo (when not given, the same as the machine jobs).
     */
    async removePerson(userId, { reassignTo = null, itemsTo } = {}) {
      adminOnly();
      for (const t of state.tasks.filter((x) => x.assignee === userId && !isDone(x, state.completions).done)) {
        await app.setAssignee(t.id, isTaskList(t) && itemsTo !== undefined ? itemsTo : reassignTo);
      }
      // Out of the weekly turns too; the others keep the machines they have this week where they can.
      const week = mondayOf(now());
      if (state.owners.turns.includes(userId)) await app.setOwnerTurns(turnsFrom(state.owners, state.people, week).filter((id) => id !== userId));
      await store.updateDoc(`people/${userId}`, { active: false });
    },

    // ---- who has each machine this week, and the Today line (1.12.0); they only inform, nothing else follows them ----
    /** Who takes turns, in order: from this week the first has the first machine, the second the second, and so on. */
    async setOwnerTurns(ids) {
      adminOnly();
      await saveSettingsDoc('settings/owners', { turns: [...new Set(ids)], start: mondayOf(now()) });
    },
    /** One week's change: give a machine to someone (null = no one) that week only. Past weeks' changes are dropped. */
    async setOwner(week, machine, personId) {
      adminOnly();
      if (!MACHINES.includes(machine)) throw err('bad-machine');
      const old = Object.keys(state.owners.swaps).filter((w) => w < mondayOf(now()));
      await saveSettingsDoc('settings/owners', { swaps: { ...Object.fromEntries(old.map((w) => [w, null])), [week]: swapPatch(state.owners, state.people, week, machine, personId) } });
    },
    /** Put a machine's Today line under its first n waiting jobs. */
    async setTodayLine(machine, n) {
      runsQueue();
      if (!MACHINES.includes(machine)) throw err('bad-machine');
      const ids = waitingIds(machine);
      await saveSettingsDoc('settings/today', { [machine]: { above: ids.slice(0, n), below: ids.slice(n), at: iso(), by: me.userId } });
    },
    async clearTodayLine(machine) {
      runsQueue();
      if (state.today[machine]) await store.updateDoc('settings/today', { [machine]: null });
    },
    async setReasons(list) {
      await store.setDoc('settings/reasons', { list });
    },
    /** The Task List's own reasons (1.13.0). */
    async setItemReasons(list) {
      await store.setDoc('settings/itemReasons', { list });
    },
    /** A job's color (1.13.0): '#RRGGBB'. */
    async setJobColor(jobNumber, color) {
      runsQueue();
      if (!validColor(color)) throw err('bad-color');
      await saveSettingsDoc('settings/colors', { [jobDocId(jobNumber)]: color.toUpperCase() });
    },
    /** Housekeeping: every job gets a color, once. Waits until everything is loaded, so a saved color is never replaced. */
    async fillJobColors() { return state.connection.confirmed ? saveMissingColors() : 0; },
    /** Link a Task List item to a machine job (on the board or in History). Changes neither one's status. */
    async linkJob(itemId, jobTaskId) {
      runsQueue();
      requirePerson();
      if (!isTaskList(task(itemId))) throw err('not-allowed');
      const job = state.tasks.find((t) => t.id === jobTaskId) || state.history.find((r) => r.taskId === jobTaskId);
      if (!job) throw err('task-missing');
      if (isTaskList(job)) throw err('not-allowed');
      if (linkedIds(task(itemId)).includes(jobTaskId)) return;
      await store.updateDoc(`tasks/${itemId}`, { linkedJobs: { [jobTaskId]: { at: iso(), by: me.userId } } });
    },
    async unlinkJob(itemId, jobTaskId) {
      runsQueue();
      requirePerson();
      if (linkedIds(task(itemId)).includes(jobTaskId)) await store.updateDoc(`tasks/${itemId}`, { linkedJobs: { [jobTaskId]: null } });
    },

    // ---- each person's own layout (1.14.0): only their own space follows it ----
    /** The layout of the person using this PC. */
    myLayout() { return normalizeLayout(state.layouts[me.userId]); },
    /** Grouping, sorting, what a row shows, row size, My day and color: any of them. */
    async setLayout(patch) {
      requirePerson();
      const out = {};
      if ('group' in patch) { if (!GROUPS.some(([k]) => k === patch.group)) throw err('bad-layout'); out.group = patch.group; }
      if ('sort' in patch) { if (!SORTS.some(([k]) => k === patch.sort)) throw err('bad-layout'); out.sort = patch.sort; }
      if ('color' in patch) { if (patch.color !== null && !LAYOUT_COLORS.includes(patch.color)) throw err('bad-color'); out.color = patch.color; }
      if ('show' in patch) out.show = Object.fromEntries(Object.entries(patch.show).map(([k, v]) => [k, Boolean(v)]));
      for (const k of ['compact', 'myDay']) if (k in patch) out[k] = Boolean(patch[k]);
      await saveLayout(out);
    },
    /** Back to the standard layout. Buckets and what is in them stay. */
    async resetLayout() { requirePerson(); await saveLayout(STANDARD_PREFS); },
    /** Make a bucket (no id) or change one. taskIds: tasks of mine to put in it. Returns its id. */
    async saveBucket({ id = null, name, color = LAYOUT_COLORS[0], pin, taskIds = [] }) {
      requirePerson();
      const l = app.myLayout();
      const label = String(name || '').trim().slice(0, NAME_MAX);
      if (!label) throw err('bad-bucket');
      if (l.buckets.some((b) => b.id !== id && b.name.toLowerCase() === label.toLowerCase())) throw err('bucket-exists');
      if (!LAYOUT_COLORS.includes(color)) throw err('bad-color');
      const old = id ? l.buckets.find((b) => b.id === id) : null;
      if (id && !old) throw err('bucket-missing');
      if (!id && l.buckets.length >= MAX_BUCKETS) throw err('too-many-buckets');
      const key = id || store.newId();
      for (const t of taskIds) mineOnly(t);
      await saveLayout({ buckets: { [key]: { name: label, color, pin: pin === undefined ? Boolean(old && old.pin) : Boolean(pin) } },
        ...(id ? {} : { order: [...l.buckets.map((b) => b.id), key] }), ...(taskIds.length ? { tasks: Object.fromEntries(taskIds.map((t) => [t, key])) } : {}) });
      return key;
    },
    async pinBucket(id, pin) {
      requirePerson();
      const l = app.myLayout();
      if (!l.buckets.some((b) => b.id === id)) throw err('bucket-missing');
      await saveLayout({ buckets: { [id]: { pin: Boolean(pin) } }, order: l.buckets.map((b) => b.id) });
    },
    /** Put a bucket at a place (0 = first). Pinned ones stay where they are. */
    async placeBucket(id, to) {
      requirePerson();
      await saveLayout({ order: moveBucket(app.myLayout().buckets, id, to) });
    },
    /** Take a bucket away. Its tasks stay where they always were, in the main bucket. */
    async removeBucket(id) {
      requirePerson();
      const l = app.myLayout();
      await saveLayout({ buckets: { [id]: null }, order: l.buckets.map((b) => b.id).filter((x) => x !== id),
        tasks: Object.fromEntries(Object.entries(l.tasks).filter(([, b]) => b === id).map(([t]) => [t, null])) });
    },
    /** Put a task of mine in one of my buckets (null = take it out). Changes nothing about the task itself. */
    async putInBucket(taskId, bucketId) {
      requirePerson();
      mineOnly(taskId);
      if (bucketId && !app.myLayout().buckets.some((b) => b.id === bucketId)) throw err('bucket-missing');
      await saveLayout({ tasks: { [taskId]: bucketId || null } });
    },
    /** In or out of My day. It is for today only: tomorrow the section starts empty. */
    async setMyDay(taskId, on) {
      requirePerson();
      mineOnly(taskId);
      await saveLayout({ day: { [taskId]: on ? fmtIsoDate(now()) : null } });
    },
    /** My own order of my tasks (sorted "By hand"). */
    async setHandOrder(ids) { requirePerson(); await saveLayout({ hand: [...new Set(ids)] }); },

    // ---- lab hours (Calendar View) ----
    /** Normal weekly hours: {0..6: {start:'HH:MM', end:'HH:MM'} | null} by weekday (0 = Sunday); null = off. */
    async setWeekHours(week) {
      adminOnly();
      const clean = {};
      for (let d = 0; d < 7; d++) clean[d] = week && week[d] ? { start: week[d].start, end: week[d].end } : null;
      if (weekProblem(clean)) throw err('bad-hours');
      if (await store.getDoc('settings/hours')) await store.updateDoc('settings/hours', { week: clean });
      else await store.setDoc('settings/hours', { week: clean, changes: [] });
    },
    /** A schedule change: a date or date range, machines ([] = all), hours or closed, and a note. */
    async addHoursChange({ from, to = null, machines = [], start = null, end = null, closed = false, note = '' }) {
      adminOnly();
      const c = { from, to: to || from, machines: allMachines(machines) ? [] : [...machines], start: closed ? null : start, end: closed ? null : end, closed: Boolean(closed), note: String(note || '').trim() };
      if (changeProblem(c, fmtIsoDate(now()))) throw err('bad-hours');
      const id = store.newId('hours');
      const doc = await store.getDoc('settings/hours');
      const changes = [...((doc && doc.changes) || []), { id, ...c }];
      if (doc) await store.updateDoc('settings/hours', { changes });
      else await store.setDoc('settings/hours', { week: { ...state.hours.week }, changes });
      return id;
    },
    /** "Runs unattended (count all hours)": time worked on this machine counts every hour, not only lab hours. */
    async setUnattended(machine, on) {
      adminOnly();
      if (!MACHINES.includes(machine)) throw err('not-allowed');
      if (await store.getDoc('settings/hours')) await store.updateDoc('settings/hours', { unattended: { [machine]: Boolean(on) } });
      else await store.setDoc('settings/hours', { week: { ...state.hours.week }, changes: [], unattended: { [machine]: Boolean(on) } });
    },
    async removeHoursChange(id) {
      adminOnly();
      const doc = await store.getDoc('settings/hours');
      if (!doc || !(doc.changes || []).some((c) => c.id === id)) return;
      await store.updateDoc('settings/hours', { changes: doc.changes.filter((c) => c.id !== id) });
    },

    // ---- machine down time ----
    /**
     * Mark a machine down. kind 'now': from now, `to` (ISO) optional — with no back time it is down until
     * ended. kind 'planned': a window ahead, `from` and `to` (ISO). Returns the new entry's id.
     */
    async addDowntime({ kind = 'now', machine, from = null, to = null, reason, note = '' }) {
      if (kind === 'now') runsQueue(); else adminOnly(); // a technician marks a machine down now; planning down time is setup
      requirePerson();
      const doc = await store.getDoc('settings/downtime');
      const list = (doc && doc.list) || [];
      const at = now();
      const e = { kind, machine, from: kind === 'now' ? at.toISOString() : from, to: to || null, reason, note: String(note || '').trim() };
      if (downProblem(e, normalizeDowntime(doc), at)) throw err('bad-downtime');
      const id = store.newId('down');
      const entry = { id, machine, from: e.from, to: e.to, reason, note: e.note, by: me.userId, at: at.toISOString() };
      if (doc) await store.updateDoc('settings/downtime', { list: [...list, entry] });
      else await store.setDoc('settings/downtime', { list: [entry] });
      return id;
    },
    /** The machine is back: the down time ends now (planned down time that hasn't started is removed instead). */
    async endDowntime(id) {
      runsQueue();
      const doc = await store.getDoc('settings/downtime');
      const list = (doc && doc.list) || [];
      const e = list.find((x) => x.id === id);
      if (!e) return;
      const at = now();
      if (Date.parse(e.from) >= at.getTime()) { await app.removeDowntime(id); return; }
      if (e.to && Date.parse(e.to) <= at.getTime()) return; // already over
      await store.updateDoc('settings/downtime', { list: list.map((x) => (x.id === id ? { ...x, to: at.toISOString(), endedBy: me.userId } : x)) });
    },
    /** Change when a machine that is down now is expected back (null = not known). */
    async setDowntimeBack(id, to) {
      adminOnly();
      const doc = await store.getDoc('settings/downtime');
      const list = (doc && doc.list) || [];
      const e = list.find((x) => x.id === id);
      if (!e) throw err('downtime-missing');
      const at = now();
      if (to && (!Number.isFinite(Date.parse(to)) || Date.parse(to) <= at.getTime() || Date.parse(to) <= Date.parse(e.from))) throw err('bad-downtime');
      await store.updateDoc('settings/downtime', { list: list.map((x) => (x.id === id ? { ...x, to: to || null } : x)) });
    },
    /** Remove down time entered by mistake (or planned down time that is off). */
    async removeDowntime(id) {
      adminOnly();
      const doc = await store.getDoc('settings/downtime');
      if (!doc || !(doc.list || []).some((x) => x.id === id)) return;
      await store.updateDoc('settings/downtime', { list: doc.list.filter((x) => x.id !== id) });
    },

    /** "These hours are right" on a new lab's set-up list: the default lab hours are kept, and that is remembered (C2A3). */
    async confirmLabHours() {
      adminOnly();
      await app.saveSettings({ labHoursOk: true, labHoursOkAt: iso(), labHoursOkBy: me.userId });
    },
    /**
     * Record a print run of MR tags (after it was printed or saved as a PDF), so every PC starts the next run after it.
     * The admin and technicians can print tags; the TV can't. A run that repeats numbers already printed is only
     * recorded with replace: true (replacing lost or damaged tags) and is marked as a reprint.
     */
    // ---- Tag photos (MR requests, see core/mrRequests.js) ----
    /**
     * Save what was read from one tag photo. A second photo of a tag that already has a request adds the photo and
     * fills only the fields that were still empty. Then the request settles: an extra bag joins its parent, a clean
     * reading goes to Unassigned, anything else waits for a person. Returns {id, status, taskIds}.
     */
    async saveTagReading({ qr = null, photo, reading, mrFrom = null, where = null, tagsInPhoto = 1, crop = null }) {
      runsQueue();
      // The number's series says which kind of tag it is; with no number, the kind Claude saw.
      const r = cleanReading(reading, kindOfNumber(qr) || reading.kind);
      const mr = qr || r.printedMr || null;
      const kind = kindOfNumber(mr) || r.kind || 'mr';
      const id = requestDocId(mr, store.newId('mrRequests'));
      // where: the tag's place in a photo of several tags ("lower tag"), shown beside the photo.
      const pic = { path: photo, at: iso(), by: me.userId, qr: Boolean(qr), ...(where ? { where: String(where) } : {}), ...(tagsInPhoto > 1 ? { tags: tagsInPhoto } : {}), ...(crop ? { crop } : {}) };
      const cur = state.mrRequests.find((x) => x.id === id);
      if (cur) {
        const fill = Object.fromEntries(fieldsOf(cur).filter((k) => !(cur.fields || {})[k] && r.fields[k]).map((k) => [k, r.fields[k]]));
        await store.updateDoc(`mrRequests/${id}`, { photos: [...(cur.photos || []), pic], ...(Object.keys(fill).length ? { fields: fill } : {}) });
      } else {
        await store.setDoc(`mrRequests/${id}`, {
          mr, ...(kind === 'prd' ? { kind } : {}), photos: [pic], fields: r.fields, unsure: r.unsure, note: r.note, notTag: r.notTag,
          mrFrom: mrFrom || (qr ? 'qr' : mr ? 'printed' : null), readAt: iso(), readBy: me.userId, status: 'check', taskIds: [],
        });
      }
      return app.settleMrRequest(id);
    },
    /**
     * Move a request on when it can go by itself: an extra bag whose parent request is in joins it; a clean reading
     * becomes an Unassigned task (one per kind of machine for a job with setups). Extra bags that were waiting for this request join it now too.
     */
    async settleMrRequest(id, { auto = true } = {}) {
      const req = state.mrRequests.find((x) => x.id === id);
      if (!req) throw err('mr-missing');
      let status = req.status;
      let taskIds = req.taskIds || [];
      if (status === 'check') {
        const parent = req.fields && req.fields.parentMr && state.mrRequests.find((x) => x.mr === req.fields.parentMr && x.id !== id && x.status !== 'dismissed');
        if (parent) {
          await store.updateDoc(`mrRequests/${id}`, { status: 'extra', parent: parent.mr, settledAt: iso() });
          status = 'extra';
        } else if (auto && !autoProblems(req, state).length) {
          // A job with setups gets its Atos and CMM cards, linked, with every setup on them (1.9.0).
          const t = taskFrom(req, state);
          const cards = setupCards(state.jobs.get(t.jobNumber));
          taskIds = cards.length ? await app.addRequest({ ...t, cards }) : [await app.addTask(t)];
          await store.updateDoc(`mrRequests/${id}`, { status: 'added', taskIds, addedAt: iso(), addedBy: me.userId, auto: true });
          status = 'added';
        }
      }
      if (req.mr && status !== 'dismissed') {
        for (const x of state.mrRequests.filter((y) => y.status === 'check' && y.fields && y.fields.parentMr === req.mr && y.id !== id)) {
          await store.updateDoc(`mrRequests/${x.id}`, { status: 'extra', parent: req.mr, settledAt: iso() });
        }
      }
      return { id, status, taskIds };
    },
    /** A person corrects what was read. Fields they changed are no longer "not sure". */
    async updateMrRequest(id, fields) {
      runsQueue();
      const req = state.mrRequests.find((x) => x.id === id);
      if (!req) throw err('mr-missing');
      const clean = {};
      for (const [k, v] of Object.entries(fields || {})) {
        if (!fieldsOf(req).includes(k)) throw err('bad-field');
        let s = String(v ?? '').replace(/\s+/g, ' ').trim();
        if (k === 'shots' || k === 'parts') s = countText(s);
        if (k === 'parentMr') { const n = parseMrId(s); s = n ? mrId(n) : ''; }
        if (k === 'neededBy') s = isoDate(s);
        if (k === 'checkType' && !CHECK_TYPES[s]) s = '';
        clean[k] = s;
      }
      if (clean.parentMr && clean.parentMr === req.mr) throw err('own-parent');
      const changed = Object.keys(clean).filter((k) => clean[k] !== ((req.fields || {})[k] || ''));
      if (!changed.length) return;
      await store.updateDoc(`mrRequests/${id}`, { fields: clean, unsure: (req.unsure || []).filter((k) => !changed.includes(k)), editedAt: iso(), editedBy: me.userId });
    },
    /** The tag's number, typed by a person when the photo didn't show it. Moves the request to its MR-000123 id. */
    async setMrNumber(id, text) {
      runsQueue();
      const req = state.mrRequests.find((x) => x.id === id);
      if (!req) throw err('mr-missing');
      const mr = tagNumber(text, isPrd(req) ? 'prd' : 'mr');
      if (!mr) throw err('bad-mr');
      // An MR number on a production tag (or the other way round) would mix up their fields, unless nothing was read yet.
      const kind = kindOfNumber(mr);
      const blank = !Object.values(req.fields || {}).some(Boolean);
      if (kind !== (isPrd(req) ? 'prd' : 'mr') && !blank) throw err('other-series');
      if (state.mrRequests.some((x) => x.id === mr)) throw err('mr-exists');
      const { id: _drop, kind: _kind, ...data } = req;
      await store.setDoc(`mrRequests/${mr}`, { ...data, ...(blank ? { fields: cleanReading({}, kind).fields } : {}), ...(kind === 'prd' ? { kind } : {}), mr, mrFrom: 'typed' });
      await store.deleteDoc(`mrRequests/${id}`);
      return mr;
    },
    /** After Add task from a request: link the new task(s) to it. */
    async markMrAdded(id, taskIds) {
      runsQueue();
      if (!state.mrRequests.some((x) => x.id === id)) throw err('mr-missing');
      await store.updateDoc(`mrRequests/${id}`, { status: 'added', taskIds, addedAt: iso(), addedBy: me.userId });
    },
    /** An extra bag of another request (the person checking it says which). */
    async markMrExtra(id, parentText) {
      runsQueue();
      const n = parseMrId(parentText);
      if (!n) throw err('bad-mr');
      const req = state.mrRequests.find((x) => x.id === id);
      if (!req) throw err('mr-missing');
      if (req.mr === mrId(n)) throw err('own-parent');
      await store.updateDoc(`mrRequests/${id}`, { fields: { parentMr: mrId(n) }, unsure: (req.unsure || []).filter((k) => k !== 'parentMr') });
      return app.settleMrRequest(id, { auto: false });
    },
    async dismissMrRequest(id, note = '') {
      runsQueue();
      if (!state.mrRequests.some((x) => x.id === id)) throw err('mr-missing');
      await store.updateDoc(`mrRequests/${id}`, { status: 'dismissed', dismissedAt: iso(), dismissedBy: me.userId, dismissNote: String(note || '').trim() });
    },
    async reopenMrRequest(id) {
      runsQueue();
      if (!state.mrRequests.some((x) => x.id === id)) throw err('mr-missing');
      await store.updateDoc(`mrRequests/${id}`, { status: 'check', parent: null, dismissedAt: null, dismissedBy: null });
    },
    async recordMrBatch({ from, sheets, replace = false, kind = 'mr' }) {
      if (role !== 'admin' && role !== 'team') throw err('not-allowed');
      requirePerson();
      const series = SERIES[kind];
      if (!series) throw err('bad-kind');
      const run = runFor({ from, sheets, perSheet: series.perSheet });
      if (run.problem) throw err(run.problem);
      const repeats = printedOverlap(state[series.collection], run.from, run.to);
      if (repeats && !replace) throw err('mr-repeats');
      const id = store.newId(series.collection);
      await store.setDoc(`${series.collection}/${id}`, {
        from: run.from, to: run.to, prefix: series.prefix, sheets: run.sheets, at: iso(), by: me.userId, reprint: repeats > 0,
      });
      return { id, ...run, repeats };
    },
    async saveSettings(patch) {
      if (await store.getDoc('settings/app')) await store.updateDoc('settings/app', patch);
      else await store.setDoc('settings/app', patch);
    },

    /**
     * Replace the whole board with a (validated) backup snapshot. Writes everything in the snapshot
     * first and only then removes what the snapshot doesn't have, so a failure part-way leaves the
     * old board plus part of the new one — never an empty board.
     */
    async importSnapshot(snap) {
      const s = state;
      const keepJobs = new Set(snap.jobs.map((j) => jobDocId(j.jobNumber)));
      const keepTasks = new Set(snap.tasks.map((t) => t.id));
      const keepPeople = new Set(snap.people.map((p) => p.id));
      const keepComp = new Set(Object.keys(snap.completions));
      const keepWeeks = new Set(Object.keys(snap.history));
      for (const j of snap.jobs) await store.setDoc(`jobs/${jobDocId(j.jobNumber)}`, j);
      for (const { id, ...t } of snap.tasks) await store.setDoc(`tasks/${id}`, t);
      for (const { id, ...p } of snap.people) await store.setDoc(`people/${id}`, p);
      for (const [uid, tasks] of Object.entries(snap.completions)) await store.setDoc(`completions/${uid}`, { tasks });
      for (const [w, doc] of Object.entries(snap.history)) await store.setDoc(`history/${w}`, doc);
      const keepComments = new Set((snap.comments || []).map((c) => c.id));
      for (const { id, ...c } of snap.comments || []) await store.setDoc(`comments/${id}`, c);
      await store.setDoc('settings/reasons', { list: snap.reasons });
      if (snap.itemReasons) await store.setDoc('settings/itemReasons', { list: snap.itemReasons });
      if (snap.colors) await store.setDoc('settings/colors', snap.colors);
      // Backups from before the Calendar View have no lab hours: keep the current ones.
      if (snap.hours) await store.setDoc('settings/hours', snap.hours);
      // Backups from before machine down time have none: keep the current down time.
      if (snap.downtime) await store.setDoc('settings/downtime', snap.downtime);
      // Likewise the machine owners and the Today lines (from 1.12.0).
      if (snap.owners) await store.setDoc('settings/owners', snap.owners);
      if (snap.today) await store.setDoc('settings/today', snap.today);
      // Personal layouts (from 1.14.0): the backup's come back, the others stay.
      for (const [uid, l] of Object.entries(snap.layouts || {})) await store.setDoc(`layouts/${uid}`, l);
      // MR tag print runs are added back but never removed: a run printed after the backup is still on tags in the lab,
      // so its numbers must not be handed out again.
      for (const { id, ...b } of snap.mrBatches || []) if (!s.mrBatches.some((x) => x.id === id)) await store.setDoc(`mrBatches/${id}`, b);
      for (const { id, ...b } of snap.prdBatches || []) if (!s.prdBatches.some((x) => x.id === id)) await store.setDoc(`prdBatches/${id}`, b);
      // Tag photo requests likewise: the backup's come back, newer ones stay (their parts are in the lab).
      for (const { id, ...r } of snap.mrRequests || []) if (!s.mrRequests.some((x) => x.id === id)) await store.setDoc(`mrRequests/${id}`, r);
      // The admin PIN and the backup status belong to the lab now, not to the backup's moment in time:
      // keep the current ones (otherwise the header would say no backup has run yet).
      const cur = state.settings || {};
      await store.setDoc('settings/app', {
        ...(snap.settings || {}),
        ...(cur.adminPin ? { adminPin: cur.adminPin } : {}),
        ...(cur.lastDailyBackupAt ? { lastDailyBackupAt: cur.lastDailyBackupAt } : {}),
        lastArchiveError: cur.lastArchiveError ?? null,
        // Pop-up notifications start over from the restored board instead of reporting all of it as new.
        restoredAt: iso(),
      });
      for (const j of s.jobs.values()) if (!keepJobs.has(jobDocId(j.jobNumber))) await store.deleteDoc(`jobs/${jobDocId(j.jobNumber)}`);
      for (const t of s.tasks) if (!keepTasks.has(t.id)) await store.deleteDoc(`tasks/${t.id}`);
      for (const p of s.people) if (!keepPeople.has(p.id)) await store.deleteDoc(`people/${p.id}`);
      for (const uid of Object.keys(s.completions)) if (!keepComp.has(uid)) await store.deleteDoc(`completions/${uid}`);
      for (const w of s.historyWeeks) if (!keepWeeks.has(w)) await store.deleteDoc(`history/${w}`);
      for (const c of s.comments || []) if (!keepComments.has(c.id)) await store.deleteDoc(`comments/${c.id}`);
    },

    // ---- PIN ----
    hasAdminPin() { return Boolean(state.settings.adminPin && state.settings.adminPin.hash); },
    async checkAdminPin(pin) { return verifyPin(pin, state.settings.adminPin); },
    /** Set the first PIN (whoever first chooses Admin). */
    async setAdminPin(pin) {
      if (app.hasAdminPin()) throw err('pin-exists');
      if (!validPin(pin)) throw err('bad-pin');
      await app.saveSettings({ adminPin: await hashPin(pin) });
    },
    async changeAdminPin(oldPin, newPin) {
      if (!(await app.checkAdminPin(oldPin))) throw err('wrong-pin');
      if (!validPin(newPin)) throw err('bad-pin');
      await app.saveSettings({ adminPin: await hashPin(newPin) });
    },

    // ---- Task List and cards ----
    /** jobNumber defaults to 0000 (odd jobs); a new number needs newJobPart (the part name) to add it to the Job library. */
    async addTaskListItem({ title, description = '', dueDate = null, assignee = null, repeat = null, urgent = false, jobNumber = GENERAL_JOB, newJobPart = null, reason = null, reasonOther = null, linkedJobs = [] }) {
      requirePerson();
      if (!isAdmin() && assignee !== me.userId) throw err('not-yours');
      if (!title || !String(title).trim()) throw err('bad-title');
      if (!validDueDate(dueDate)) throw err('bad-date');
      const badRepeat = repeatProblem(repeat, dueDate);
      if (badRepeat) throw err(badRepeat);
      const why = String(reason || '').trim() || null;
      const whyOther = why === OTHER_REASON ? String(reasonOther || '').trim() : null;
      if (why === OTHER_REASON && !whyOther) throw err('bad-reason');
      const jn = await ensureJobForItems(jobNumber, newJobPart);
      const id = store.newId('tasks');
      const mine = state.tasks.filter((x) => isTaskList(x) && x.assignee === (assignee || null));
      await store.setDoc(`tasks/${id}`, {
        machine: TASK_LIST, jobNumber: jn, title: String(title).trim(), description: description || '', descriptionBy: me.userId,
        dueDate: dueDate || null, dueLog: [], repeat: withAnchor(repeat, dueDate) || null, seriesId: repeat ? id : null, occurrence: 1,
        assignee: assignee || null, urgent: Boolean(urgent), status: 'waiting', rank: rankAtEnd(mine, TASK_LIST, urgent),
        statusLog: [logEntry('waiting')], createdAt: iso(), createdBy: me.userId, assignedAt: iso(), assignedBy: me.userId, doneAt: null, doneBy: null,
        excludeFromHistory: true, reason: why, reasonOther: whyOther,
        ...(linkedJobs.length ? { linkedJobs: Object.fromEntries(linkedJobs.map((x) => [x, { at: iso(), by: me.userId }])) } : {}),
      });
      return id;
    },
    /**
     * Change card fields (title, description, dueDate, repeat) as the role allows. A description save
     * carries the version it started from (descBase), so a clash with someone else's edit is kept.
     * An unchanged due date is neither saved nor logged; a date outside 2000-2100 is refused.
     */
    async updateCard(id, patch, { descBase, newJobPart = null } = {}) {
      requirePerson();
      const t = task(id);
      const out = {};
      for (const [k, v] of Object.entries(patch)) {
        if (!['title', 'description', 'dueDate', 'repeat', 'jobNumber', 'neededBy', 'requestedBy', 'parts', 'reason', 'reasonOther'].includes(k)) throw err('bad-field');
        if (!canEditField(k, t, { role, me: me.userId })) throw err('not-allowed');
        out[k] = v;
      }
      if ('parts' in out) {
        if (!Number.isInteger(out.parts) || out.parts <= 0) throw err('bad-parts');
        if (out.parts === t.parts) delete out.parts;
        // Fewer parts than are already recorded done: the done count comes down with it.
        else if ((t.partsDone || 0) > out.parts) {
          if (t.counted && t.counted.n === t.partsDone) out.counted = { n: out.parts }; // still the folder's count
          out.partsDone = out.parts;
        }
      }
      if ('reason' in out) {
        out.reason = String(out.reason || '').trim();
        if (!out.reason && isTaskList(t)) out.reason = null;
        else if (!out.reason) throw err('bad-reason');
        if (out.reason !== OTHER_REASON) out.reasonOther = null;
        else if (!String(out.reasonOther ?? t.reasonOther ?? '').trim()) throw err('bad-reason');
      }
      if ('reasonOther' in out && out.reasonOther !== null) out.reasonOther = String(out.reasonOther).trim();
      if ('title' in out) {
        out.title = String(out.title || '').trim();
        if (!out.title) throw err('bad-title');
        if (isOther(t)) out.reasonOther = out.title; // what versions before 1.16.0 show
      }
      if ('jobNumber' in out) out.jobNumber = await ensureJobForItems(out.jobNumber, newJobPart);
      if ('neededBy' in out) {
        out.neededBy = out.neededBy || null;
        if (!validDueDate(out.neededBy)) throw err('bad-date');
        if (out.neededBy === (t.neededBy || null)) delete out.neededBy;
      }
      if ('requestedBy' in out) {
        out.requestedBy = String(out.requestedBy || '').trim();
        if (out.requestedBy === (t.requestedBy || '')) delete out.requestedBy;
      }
      if ('dueDate' in out) {
        out.dueDate = out.dueDate || null;
        if (!validDueDate(out.dueDate)) throw err('bad-date');
        if (out.dueDate === (t.dueDate || null)) delete out.dueDate;
        else out.dueLog = [...(t.dueLog || []), { at: iso(), by: me.userId, from: t.dueDate || null, to: out.dueDate }];
      }
      const dueAfter = 'dueDate' in out ? out.dueDate : (t.dueDate || null);
      if ('repeat' in out) {
        const bad = repeatProblem(out.repeat, dueAfter);
        if (bad) throw err(bad);
      }
      if ('description' in out) {
        out.descBase = descBase !== undefined ? descBase : (t.descriptionRev ?? null);
        out.descriptionBy = me.userId;
      }
      if ('repeat' in out && out.repeat && !t.seriesId) out.seriesId = t.id;
      if ('repeat' in out) out.repeat = withAnchor(out.repeat, dueAfter);
      if (!Object.keys(out).length) return;
      await store.updateDoc(`tasks/${id}`, out);
    },
    /** After a clash, save the text the person settled on and clear the kept versions. */
    async resolveDescription(id, text) {
      requirePerson();
      const t = task(id);
      if (!canEditField('description', t, { role, me: me.userId })) throw err('not-allowed');
      await store.updateDoc(`tasks/${id}`, { description: text, descBase: t.descriptionRev ?? null, descriptionBy: me.userId, descriptionConflicts: [] });
    },
    async stopRepeat(id) { await app.updateCard(id, { repeat: null }); },
    /**
     * Create the next item of a repeating series once one is finished. Its id comes from the series
     * and its number, so two PCs doing this at once write the same document — never a duplicate.
     */
    async createNextRepeat(id) {
      const t = state.tasks.find((x) => x.id === id) || (await store.getDoc(`tasks/${id}`));
      if (!t || !t.repeat) return null;
      const seriesId = t.seriesId || id;
      const occurrence = (t.occurrence || 1) + 1;
      const nextId = `${seriesId}-r${occurrence}`;
      if (await store.getDoc(`tasks/${nextId}`)) return nextId;
      const info = isDone({ ...t, id }, state.completions);
      const completed = fmtIsoDate(info.done && info.at ? new Date(info.at) : now());
      const mine = state.tasks.filter((x) => isTaskList(x) && x.assignee === t.assignee);
      // A due date on a day the lab is closed (Sunday, Christmas) moves to the working day before it (n3 L7). A fixed
      // schedule carries on from the date it would have had (scheduledDue), so it doesn't drift.
      const slot = nextOccurrence({ ...t, dueDate: t.scheduledDue || t.dueDate }, completed);
      const due = workingDayFor(state.hours, slot, completed);
      await store.setDoc(`tasks/${nextId}`, {
        machine: TASK_LIST, jobNumber: t.jobNumber || GENERAL_JOB, title: t.title, description: t.description || '', descriptionBy: t.descriptionBy ?? t.createdBy,
        dueDate: due, ...(due !== slot ? { scheduledDue: slot } : {}), dueLog: [], repeat: t.repeat, seriesId, occurrence,
        assignee: t.assignee, urgent: false, status: 'waiting', rank: rankAtEnd(mine, TASK_LIST, false),
        statusLog: [logEntry('waiting')], createdAt: iso(), createdBy: t.createdBy, assignedAt: iso(), assignedBy: t.assignedBy ?? t.createdBy, doneAt: null, doneBy: null,
        excludeFromHistory: true, reason: t.reason ?? null, reasonOther: t.reasonOther ?? null,
      });
      // The next one goes in the bucket this one was in (1.14.0). Only a personal view, so a failed save is no error.
      const bucket = t.assignee && state.layouts[t.assignee] && normalizeLayout(state.layouts[t.assignee]).tasks[id];
      if (bucket) await store.updateDoc(`layouts/${t.assignee}`, { tasks: { [nextId]: bucket } }).catch(() => {});
      return nextId;
    },

    // ---- file links (paths on the shared drive; the file itself is never stored) ----
    /** Add a link to a file or folder. The admin on any card; a team member on cards assigned to them. Returns its id. */
    async addLink(id, { path, label = '' }) {
      requirePerson();
      const t = task(id);
      if (!canEditLinks(t, { role, me: me.userId })) throw err(role === 'team' ? 'not-yours' : 'not-allowed');
      const p = cleanLinkPath(path);
      if (linkPathProblem(p)) throw err('bad-path');
      if (isRunnable(p)) throw err('runnable-link');
      if (linkList(t).some((l) => samePath(l.path, p))) throw err('link-exists');
      const linkId = store.newId('links');
      await store.updateDoc(`tasks/${id}`, { links: { [linkId]: { path: p, label: String(label || '').trim().slice(0, 120), addedBy: me.userId, addedAt: iso() } } });
      return linkId;
    },
    async removeLink(id, linkId) {
      requirePerson();
      const t = task(id);
      if (!canEditLinks(t, { role, me: me.userId })) throw err(role === 'team' ? 'not-yours' : 'not-allowed');
      if (!linkList(t).some((l) => l.id === linkId)) return;
      await store.updateDoc(`tasks/${id}`, { links: { [linkId]: null } });
    },

    // ---- comments ----
    async addComment(taskId, text) {
      requirePerson();
      if (!String(text || '').trim()) throw err('empty-comment');
      const id = store.newId('comments');
      await store.setDoc(`comments/${id}`, { taskId, by: me.userId, at: iso(), text: String(text).trim(), editedAt: null });
      return id;
    },
    async editComment(id, text) {
      requirePerson();
      const c = state.comments.find((x) => x.id === id);
      if (!c) throw err('comment-missing');
      if (c.by !== me.userId) throw err('not-allowed');
      await store.updateDoc(`comments/${id}`, { text: String(text).trim(), editedAt: iso() });
    },
    async deleteComment(id) {
      requirePerson();
      const c = state.comments.find((x) => x.id === id);
      if (!c) return;
      if (c.by !== me.userId && !isAdmin()) throw err('not-allowed');
      await store.deleteDoc(`comments/${id}`);
    },

    // ---- "new" dots ----
    async markSeen(taskId) {
      if (!me.userId) return;
      await upsert(`seen/${me.userId}`, { tasks: { [taskId]: iso() } });
    },
    /**
     * True when the card is assigned to the current person and, since they last opened it, someone else put it on their
     * list or commented on it within the last NEW_FOR_MS (two days). Older news isn't shown as New: on the first use of a
     * PC, or after a holiday, every card would otherwise say New and the word would mean nothing (B8).
     */
    isUnread(taskId) {
      const t = state.tasks.find((x) => x.id === taskId);
      if (!t || !me.userId || t.assignee !== me.userId) return false;
      const seenAt = (state.seen[me.userId] || {})[taskId];
      const recent = new Date(now().getTime() - NEW_FOR_MS).toISOString();
      const after = seenAt && seenAt > recent ? seenAt : recent;
      const commented = state.comments.some((c) => c.taskId === taskId && c.by !== me.userId && c.at > after);
      // Never opened: new only if someone else put it on their list (not an item they added themselves).
      if (!seenAt) {
        const given = t.createdBy !== me.userId && (t.assignedBy ?? t.createdBy) !== me.userId;
        return (given && (t.assignedAt || t.createdAt || '') > recent) || commented;
      }
      if (t.assignedAt && t.assignedAt > after && t.assignedBy !== me.userId) return true;
      return commented;
    },

    // ---- team ----
    async completeOwn(id) {
      requirePerson();
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      if (t.machine === UNASSIGNED) throw err('no-machine');
      // Finished with fewer parts recorded than the job has: the job is done, so all its parts are (C2B12; Undo puts the number back).
      const parts = allPartsPatch(t);
      if (Object.keys(parts).length) await store.updateDoc(`tasks/${id}`, parts);
      const entry = { tasks: { [id]: iso() } };
      try {
        await store.updateDoc(`completions/${me.userId}`, entry);
      } catch (e) {
        if (e && e.code && e.code !== 'invalid_argument') throw e;
        await store.setDoc(`completions/${me.userId}`, entry); // first completion: the document doesn't exist yet
      }
      if (t.repeat) {
        // The next one comes from finishing this one, so it isn't "New" for the person who finished it.
        const nextId = await app.createNextRepeat(id);
        if (nextId) await app.markSeen(nextId);
      }
    },
    /**
     * Start, Pause or Resume your own machine job (team members; the admin uses setStatus). Only these three steps:
     * waiting → running, running → paused, paused → running. The status log records who did it.
     */
    async setOwnStatus(id, status) {
      requirePerson();
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      if (isTaskList(t)) throw err('not-allowed');
      if (t.machine === UNASSIGNED) throw err('no-machine');
      if (isDone(t, state.completions).done) throw err('not-allowed');
      const ok = (t.status === 'waiting' && status === 'in_progress') || (t.status === 'in_progress' && status === 'paused')
        || (t.status === 'paused' && status === 'in_progress');
      if (!ok) throw err('not-allowed');
      await store.updateDoc(`tasks/${id}`, { status, statusLog: [...(t.statusLog || []), logEntry(status)] });
    },
    async undoOwn(id) {
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      await removeCompletion(t);
      const back = partsBackPatch(t);
      if (Object.keys(back).length) await store.updateDoc(`tasks/${id}`, back);
      await removeUntouchedNext(t);
    },
    /**
     * Parts done on a running machine task ("3 of 8 parts done"): the admin, or the person it is assigned
     * to. n is kept to 0..parts; a whole number is needed.
     */
    async setPartsDone(id, n) {
      requirePerson();
      const t = task(id);
      if (isTaskList(t)) throw err('not-allowed');
      if (t.status !== 'in_progress') throw err('not-running');
      if (!canSetProgress(t, { role, me: me.userId })) throw err(role === 'team' ? 'not-yours' : 'not-allowed');
      if (!Number.isInteger(n) || n < 0) throw err('bad-parts');
      if (hasSetups(t)) {
        // Setups done (1.6.0): the same counter, counting setups.
        const doneS = Math.min(n, t.setups.length);
        if (doneS === (t.setupsDone || 0)) return;
        await store.updateDoc(`tasks/${id}`, { setupsDone: doneS, setupsDoneAt: iso(), setupsDoneBy: me.userId });
        return;
      }
      const done = Math.min(n, t.parts || 0);
      if (done === (t.partsDone || 0) && t.partsDone !== undefined) return;
      await store.updateDoc(`tasks/${id}`, { partsDone: done, partsDoneAt: iso(), partsDoneBy: me.userId });
    },
    /** +1 / −1 on parts done (or setups done). */
    async stepPartsDone(id, dir) {
      const t = task(id);
      const p = progressCount(t);
      return app.setPartsDone(id, Math.max(0, Math.min((p ? p.done : 0) + dir, p ? p.of : 0)));
    },
    /**
     * One request, one card per machine (1.6.0): a job with setups is added once, with the setups ticked for each
     * machine; every card with at least one gets made, all sharing a requestId. `cards`: [{machine, setups: [ids]}]; a
     * card to decide later is {machine: 'Unassigned', kind: 'cmm' | 'atos', …} (1.8.0).
     */
    async addRequest({ cards, ...common }) {
      runsQueue();
      // A machine with no setups listed for this job can join as one ordinary card ({machine, plain: true}).
      const use = cards.filter((c) => c.plain || (c.setups && c.setups.length));
      if (!use.length) throw err('bad-setups');
      const requestId = use.length > 1 ? store.newId('requests') : null;
      const ids = [];
      for (const c of use) ids.push(await app.addTask({ ...common, machine: c.machine, machineKind: c.kind || null, setups: c.plain ? null : c.setups, requestId }));
      return ids;
    },
  };
  return app;
}

/**
 * The estimate written into a task's history record. Uses only folded history (not today's live
 * finished tasks) so History shows the same number before and after the overnight fold.
 */
export function recordEstimate(state, task) {
  if (isOther(task)) return task.estimateOverrideMin ?? null;
  const job = state.jobs.get(task.jobNumber);
  if (!job) return null;
  const group = groupFor(task.machine, job);
  return estimateFor(task, job, historyStats(state.history, task.jobNumber, group, job)).minutes;
}

/**
 * Every finished task: folded history records plus finished tasks still on the board
 * (weekId null), so today's work counts in History and in estimates straight away.
 */
export function historyRecords(state) {
  const live = [];
  for (const t of state.tasks) {
    const info = isDone(t, state.completions);
    if (!info.done) continue;
    const job = state.jobs.get(t.jobNumber);
    if (!job && !isTaskList(t) && !isOther(t)) continue;
    const comments = (state.comments || []).filter((c) => c.taskId === t.id);
    live.push({ ...toHistoryRecord(t, job, info, recordEstimate(state, t), comments, state.downtime || [], state.hours), weekId: null });
  }
  return [...live, ...state.history];
}

const statsCache = new WeakMap();
/** History stats for one job and machine group in this state (cached per state object). */
export function statsFor(state, jobNumber, group) {
  let cache = statsCache.get(state);
  if (!cache) { cache = { records: historyRecords(state), byKey: new Map() }; statsCache.set(state, cache); }
  const key = `${jobNumber}|${group}`;
  if (!cache.byKey.has(key)) {
    const job = state.jobs.get(jobNumber);
    cache.byKey.set(key, job ? historyStats(cache.records, jobNumber, group, job) : { n: 0, ratio: null });
  }
  return cache.byKey.get(key);
}

/** Estimate in minutes for any task in this state (entered, history or override). */
export function estimateFn(state) {
  const one = (task, job) => estimateFor(task, job, statsFor(state, task.jobNumber, groupFor(task.machine, job))).minutes;
  return (task) => {
    if (isOther(task)) return task.estimateOverrideMin ?? null;
    const job = state.jobs.get(task.jobNumber);
    if (!job) return null;
    // No machine yet: the longest of its machine times (those it can go to), so the bucket errs on the side of more work (1.5.0).
    if (task.machine === UNASSIGNED) {
      if (task.estimateOverrideMin != null) return task.estimateOverrideMin;
      const all = machinesFor(task).map((m) => one({ ...task, machine: m }, job)).filter((x) => x != null);
      return all.length ? Math.max(...all) : null;
    }
    return one(task, job);
  };
}

/**
 * The Job library's figures for one job and machine group, and what the Entered / History switch would do,
 * so the admin sees the effect before choosing:
 *  - accuracy: how close the last (up to 10) counted tasks were to their own estimates (as on the Stats page);
 *  - ratio, n: the History estimate is the entered time × ratio (median of actual / entered, current times);
 *  - change: per machine, minutes of queued work that History adds compared with Entered (live tasks of
 *    this job without a hand-set estimate; a running task counts what is left of it);
 *  - suggestMinPerPart: the min per part that would make the entered time match history (setup kept).
 */
export function historySwitchEffect(state, jobNumber, group) {
  const job = state.jobs.get(jobNumber);
  if (!job) return null;
  const records = historyRecords(state);
  const accuracy = estimateAccuracy(historyWindow(records, jobNumber, group, job));
  const { n, ratio } = statsFor(state, jobNumber, group);
  const change = {};
  const now = new Date();
  if (ratio) {
    for (const t of state.tasks) {
      if (t.jobNumber !== jobNumber || !MACHINES.includes(t.machine) || groupFor(t.machine, job) !== group) continue;
      if (t.estimateOverrideMin != null || isDone(t, state.completions).done) continue;
      const entered = enteredMinutes(job, t.machine, t.parts);
      if (entered == null) continue;
      const a = timeLeft(t, entered, now, state.downtime, state.hours).minutes || 0;
      const b = timeLeft(t, Math.round(entered * ratio), now, state.downtime, state.hours).minutes || 0;
      change[t.machine] = (change[t.machine] || 0) + (b - a);
    }
  }
  const times = timesFor(job, group === 'cmm' ? 'CMM' : group === 'atosC' ? 'Atos C' : 'Atos Q');
  const suggestMinPerPart = ratio && times ? Math.round(Number(times.minPerPart) * ratio * 10) / 10 : null;
  return { accuracy, n, ratio, change, suggestMinPerPart, times };
}
