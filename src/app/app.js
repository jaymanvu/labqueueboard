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
    connection: { ok: true, lastUpdate: null, error: null },
  };
  const set = (patch) => {
    state = { ...state, ...patch, connection: { ...state.connection, lastUpdate: now() } };
    for (const l of listeners) l(state);
  };
  const lost = (e) => {
    state = { ...state, connection: { ...state.connection, ok: false, error: (e && e.code) || 'unavailable' } };
    for (const l of listeners) l(state);
  };

  const pending = [];
  const first = () => { let done; pending.push(new Promise((r) => { done = r; })); return () => done(); };
  const subs = [];
  const watchCol = (path, toPatch) => {
    const ready = first();
    subs.push(store.watchCollection(path, (docs) => { set(toPatch(docs)); ready(); }, (e) => { lost(e); ready(); }));
  };
  const watchDoc = (path, toPatch) => {
    const ready = first();
    subs.push(store.watchDoc(path, (data) => { set(toPatch(data)); ready(); }, (e) => { lost(e); ready(); }));
  };
  watchCol('jobs', (docs) => ({ jobs: new Map(docs.map((d) => [d.data.jobNumber, d.data])) }));
  watchCol('tasks', (docs) => ({ tasks: docs.map((d) => ({ ...d.data, id: d.id })) }));
  watchCol('completions', (docs) => ({ completions: Object.fromEntries(docs.map((d) => [d.id, d.data.tasks || {}])) }));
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

  async function removeCompletion(t) {
    if (!t.assignee) return;
    const mine = state.completions[t.assignee];
    if (!mine || !mine[t.id]) return;
    const rest = { ...mine };
    delete rest[t.id];
    await store.setDoc(`completions/${t.assignee}`, { tasks: rest });
  }

  const app = {
    get state() { return state; },
    ready: Promise.resolve().then(() => Promise.all(pending)),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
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
      task(id);
      await store.updateDoc(`tasks/${id}`, { assignee: userId || null });
    },
    async setMachine(id, machine) {
      const t = task(id);
      if (t.machine === machine) return;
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

    /** Replace the whole board with a backup snapshot (admin "Import backup"). */
    async importSnapshot(snap) {
      const s = state;
      for (const j of s.jobs.values()) await store.deleteDoc(`jobs/${jobDocId(j.jobNumber)}`);
      for (const t of s.tasks) await store.deleteDoc(`tasks/${t.id}`);
      for (const p of s.people) await store.deleteDoc(`people/${p.id}`);
      for (const uid of Object.keys(s.completions)) await store.deleteDoc(`completions/${uid}`);
      for (const w of s.historyWeeks) await store.deleteDoc(`history/${w}`);
      for (const j of snap.jobs) await store.setDoc(`jobs/${jobDocId(j.jobNumber)}`, j);
      for (const { id, ...t } of snap.tasks) await store.setDoc(`tasks/${id}`, t);
      for (const { id, ...p } of snap.people) await store.setDoc(`people/${id}`, p);
      for (const [uid, tasks] of Object.entries(snap.completions)) await store.setDoc(`completions/${uid}`, { tasks });
      for (const [w, doc] of Object.entries(snap.history)) await store.setDoc(`history/${w}`, doc);
      await store.setDoc('settings/reasons', { list: snap.reasons });
      await store.setDoc('settings/app', snap.settings || {});
    },

    // ---- team ----
    async completeOwn(id) {
      const t = task(id);
      if (t.assignee !== me.userId) throw err('not-yours');
      const mine = state.completions[me.userId] || {};
      await store.setDoc(`completions/${me.userId}`, { tasks: { ...mine, [id]: iso() } });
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
    live.push({ ...toHistoryRecord(t, job, info, null), weekId: null });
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
