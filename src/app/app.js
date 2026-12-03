import { DEFAULT_REASONS } from '../core/constants.js';
import { normalizeJobNumber, jobDocId, jobNeeds, groupFor } from '../core/jobs.js';
import { estimateFor, historyStats } from '../core/estimate.js';
import { rankAtEnd, rankForMove, rankBefore, isDone, toHistoryRecord } from '../core/tasks.js';

const err = (code) => Object.assign(new Error(code), { code });

/** Flatten history/{week} docs ({records: {taskId: record}}) into records carrying their weekId. */
function flattenHistory(docs) {
  const out = [];
  for (const d of docs) for (const r of Object.values(d.data.records || {})) out.push({ ...r, weekId: d.id });
  return out;
}

/**
 * App state from live subscriptions, plus the actions each role may take.
 * @param {{store, me: {userId: string}, role: 'admin'|'team'|'tv', now?: () => Date}} opts
 */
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
    settings: {},
    history: [],
    historyWeeks: [],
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
  watchDoc('settings/reasons', (data) => ({ reasons: (data && data.list) || [], reasonsLoaded: true }));
  watchDoc('settings/app', (data) => ({ settings: data || {} }));

  const iso = () => now().toISOString();
  const task = (id) => {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) throw err('task-missing');
    return t;
  };
  const logEntry = (status) => ({ status, at: iso(), by: me.userId });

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
    ready: Promise.resolve().then(() => Promise.all(pending)),
    /** Resolves once every subscription has delivered a live (not cached) snapshot. */
    confirmed,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    setOffline(offline) {
      if (state.connection.offline === offline) return;
      state = { ...state, connection: { ...state.connection, offline } };
      emit();
    },
    close() { subs.forEach((u) => u()); listeners.clear(); },

    // ---- admin ----
    async ensureDefaults() {
      if (!(await store.getDoc('settings/reasons'))) await store.setDoc('settings/reasons', { list: DEFAULT_REASONS });
    },
    async saveJob(job) {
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
      return jobNumber;
    },
    async addTask({ machine, jobNumber, parts, reason, reasonOther = null, assignee = null, estimateOverrideMin = null, urgent = false, job: savedJob = null }) {
      const jn = normalizeJobNumber(jobNumber);
      const job = savedJob || (jn && state.jobs.get(jn));
      if (!job) throw err('job-missing');
      if (jobNeeds(job, machine) !== 'ok') throw err('time-missing');
      if (!Number.isInteger(parts) || parts <= 0) throw err('bad-parts');
      const id = store.newId('tasks');
      await store.setDoc(`tasks/${id}`, {
        machine, jobNumber: jn, parts, reason, reasonOther, assignee, urgent,
        status: 'waiting', rank: rankAtEnd(state.tasks, machine, urgent),
        estimateOverrideMin, excludeFromHistory: false,
        statusLog: [logEntry('waiting')], createdAt: iso(), createdBy: me.userId, doneAt: null, doneBy: null,
      });
      return id;
    },
    async setStatus(id, status) {
      const t = task(id);
      const patch = { status, statusLog: [...(t.statusLog || []), logEntry(status)] };
      if (status === 'done') Object.assign(patch, { doneAt: iso(), doneBy: me.userId });
      else Object.assign(patch, { doneAt: null, doneBy: null });
      await store.updateDoc(`tasks/${id}`, patch);
    },
    async setAssignee(id, userId) {
      const t = task(id);
      // Clear the previous assignee's completion entry so it can't count again if the task comes back.
      if (t.assignee && t.assignee !== (userId || null)) await removeCompletion(t);
      await store.updateDoc(`tasks/${id}`, { assignee: userId || null });
    },
    /** Change only the given job fields (nested objects merge; null clears a value). */
    async updateJob(jobNumber, patch) {
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, patch);
    },
    /** Move a task to another machine. If its job has no time there, `times` must supply it. */
    async setMachine(id, machine, { times = null } = {}) {
      const t = task(id);
      if (t.machine === machine) return;
      const job = state.jobs.get(t.jobNumber);
      if (job && jobNeeds(job, machine) !== 'ok') {
        if (!times) throw err('time-missing');
        await app.updateJob(t.jobNumber, { [groupFor(machine, job)]: times });
      }
      await store.updateDoc(`tasks/${id}`, { machine, rank: rankAtEnd(state.tasks, machine, t.urgent) });
    },
    async toggleUrgent(id) {
      const t = task(id);
      await store.updateDoc(`tasks/${id}`, { urgent: !t.urgent });
    },
    async setOverride(id, minutes) {
      task(id);
      await store.updateDoc(`tasks/${id}`, { estimateOverrideMin: minutes ?? null });
    },
    async move(id, dir) {
      const t = task(id);
      const rank = rankForMove(state.tasks, t.machine, id, dir);
      if (rank === null) return false;
      await store.updateDoc(`tasks/${id}`, { rank });
      return true;
    },
    async moveBefore(id, targetId) {
      const t = task(id);
      const rank = rankBefore(state.tasks, t.machine, id, targetId);
      if (rank === null) return false;
      await store.updateDoc(`tasks/${id}`, { rank });
      return true;
    },
    async reopen(id) {
      const t = task(id);
      await removeCompletion(t);
      if (t.status === 'done') await app.setStatus(id, 'waiting');
    },
    async deleteTask(id) {
      const t = task(id);
      await removeCompletion(t);
      await store.deleteDoc(`tasks/${id}`);
    },
    async setEstimateFrom(jobNumber, group, mode) {
      await store.updateDoc(`jobs/${jobDocId(jobNumber)}`, { estimateFrom: { [group]: mode } });
    },
    async setExcluded(weekId, taskId, excluded) {
      await store.updateDoc(`history/${weekId}`, { records: { [taskId]: { excluded } } });
    },
    async setTaskExcluded(id, excluded) {
      task(id);
      await store.updateDoc(`tasks/${id}`, { excludeFromHistory: excluded });
    },
    async addPerson({ userId, label }) {
      await store.setDoc(`people/${userId}`, { label, active: true });
    },
    async removePerson(userId) {
      await store.updateDoc(`people/${userId}`, { active: false });
    },
    async setReasons(list) {
      await store.setDoc('settings/reasons', { list });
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
      await store.setDoc('settings/reasons', { list: snap.reasons });
      await store.setDoc('settings/app', snap.settings || {});
      for (const j of s.jobs.values()) if (!keepJobs.has(jobDocId(j.jobNumber))) await store.deleteDoc(`jobs/${jobDocId(j.jobNumber)}`);
      for (const t of s.tasks) if (!keepTasks.has(t.id)) await store.deleteDoc(`tasks/${t.id}`);
      for (const p of s.people) if (!keepPeople.has(p.id)) await store.deleteDoc(`people/${p.id}`);
      for (const uid of Object.keys(s.completions)) if (!keepComp.has(uid)) await store.deleteDoc(`completions/${uid}`);
      for (const w of s.historyWeeks) if (!keepWeeks.has(w)) await store.deleteDoc(`history/${w}`);
    },

    // ---- team ----
    async completeOwn(id) {
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      const entry = { tasks: { [id]: iso() } };
      try {
        await store.updateDoc(`completions/${me.userId}`, entry);
      } catch (e) {
        if (e && e.code && e.code !== 'invalid_argument') throw e;
        await store.setDoc(`completions/${me.userId}`, entry); // first completion: the document doesn't exist yet
      }
    },
    async undoOwn(id) {
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      await removeCompletion(t);
    },
  };
  return app;
}

/**
 * The estimate written into a task's history record. Uses only folded history (not today's live
 * finished tasks) so History shows the same number before and after the overnight fold.
 */
export function recordEstimate(state, task) {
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
    if (!job) continue;
    live.push({ ...toHistoryRecord(t, job, info, recordEstimate(state, t)), weekId: null });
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
  return (task) => {
    const job = state.jobs.get(task.jobNumber);
    if (!job) return null;
    return estimateFor(task, job, statsFor(state, task.jobNumber, groupFor(task.machine, job))).minutes;
  };
}
