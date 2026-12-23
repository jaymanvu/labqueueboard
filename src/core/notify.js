// Pop-up notifications: which events on the board are worth a Windows notification for the person signed
// in on this PC. Pure functions: the app hands over two board snapshots and gets back the events that
// happened between them; a small memory turns events into notifications (never the same one twice, and a
// burst of the same kind becomes one summary such as "3 new comments").
import { TASK_LIST, MACHINES } from './constants.js';
import { isDone } from './tasks.js';
import { downText, isActive } from './downtime.js';
import { riskText } from './risk.js';

/** Events older than this are never shown (the PC was off, the folder was out of reach, a backup was restored). */
export const MAX_AGE_MS = 10 * 60000;
/** Another PC's clock may run a little ahead: times up to this far in the future still count as now. */
const CLOCK_SLACK_MS = 5 * 60000;
/** At most one notification of each kind this often; more in between are shown together as one summary. */
export const BURST_GAP_MS = 30000;
/**
 * A task that turns At risk or Late this soon after a change saved on this PC was (almost always) turned so by
 * that change: adding a task with a Needed by date, marking a machine down. Those are not news to this PC.
 */
export const OWN_CHANGE_MS = 20000;

const KINDS = ['assigned', 'comment', 'urgent', 'down', 'risk'];

/**
 * What the notifier needs from a board state. risks: Map taskId -> {state: 'risk'|'late', …} from the
 * Calendar View forecast, or null when it was not worked out.
 */
export function notifySnapshot(state, risks = null) {
  const done = new Set();
  for (const t of state.tasks || []) if (isDone(t, state.completions || {}).done) done.add(t.id);
  return {
    tasks: new Map((state.tasks || []).map((t) => [t.id, t])),
    done,
    comments: new Map((state.comments || []).map((c) => [c.id, c])),
    downtime: new Map((state.downtime || []).map((e) => [e.id, e])),
    jobs: state.jobs || new Map(),
    people: state.people || [],
    restoredAt: (state.settings && state.settings.restoredAt) || null,
    risks: risks || null,
  };
}

const nameIn = (snap, id) => {
  const p = snap.people.find((x) => x.id === id);
  return (p && p.label) || 'Someone';
};
/** "2238 · Gear" for a machine task, the title for a Task List item. */
export function taskLabel(snap, t) {
  if (!t) return 'a card';
  if (t.machine === TASK_LIST) return t.title || 'a Task List item';
  if (t.other) return t.jobNumber && t.jobNumber !== '0000' ? `${t.jobNumber} · ${t.title}` : t.title;
  const job = snap.jobs.get(t.jobNumber);
  return `${t.jobNumber} · ${job ? job.partName : 'Unknown job'}`;
}
const timeOf = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
/** True when the event happened in the last 10 minutes (allowing for a PC clock a little ahead). */
const fresh = (iso, now) => {
  const t = timeOf(iso);
  return t !== null && now - t <= MAX_AGE_MS && t - now <= CLOCK_SLACK_MS;
};
/** A repeating Task List item's next one comes from finishing the last one: not a new assignment. */
const isRepeatFollowUp = (t) => (t.occurrence || 1) > 1 || /-r\d+$/.test(t.id || '');

/**
 * Events between two snapshots for the person signed in on this PC.
 * - assigned: a task or Task List item newly assigned to `me` by someone else;
 * - comment: a new comment by someone else on a card assigned to `me`, or on a card `me` added;
 * - urgent: urgent work added to (or moved to, or marked urgent on) a machine where `me` has a running task;
 * - down: a machine marked down now: on the admin PC any machine, on a team PC a machine holding `me`'s jobs;
 * - risk: a task newly At risk or Late: on the admin PC any task, on a team PC `me`'s own.
 * Nothing on the first snapshot (prev null), after a restore, for what `me` did, or older than 10 minutes;
 * no risk event on a task or machine this PC itself changed just before (ownChanges, see OWN_CHANGE_MS and
 * ownChangeScope; ownChangeAt, the older form, counts as a change to everything).
 * @param {object|null} prev  @param {object} next  notifySnapshot() results
 * @param {{me: string|null, role: string, now: number, ownChangeAt?: number|null, ownChanges?: Array<{at: number, tasks: string[], machines: string[], all: boolean}>}} ctx  now in ms
 * @returns {Array<{key, kind, taskId, at, forUser, title, body, label}>}
 */
export function detectEvents(prev, next, { me, role, now, ownChangeAt = null, ownChanges = [] }) {
  if (!prev || !next || role === 'tv') return [];
  if (next.restoredAt !== prev.restoredAt) return []; // a backup was restored: everything changed at once
  const out = [];
  if (me) {
    // ---- newly assigned to me ----
    for (const t of next.tasks.values()) {
      if (t.assignee !== me || next.done.has(t.id) || t.status === 'done') continue;
      const before = prev.tasks.get(t.id);
      if (before && before.assignee === me) continue;
      if (isRepeatFollowUp(t)) continue;
      const by = t.assignedBy ?? t.createdBy;
      const at = t.assignedAt ?? t.createdAt;
      if (!by || by === me || !fresh(at, now)) continue;
      const label = taskLabel(next, t);
      const where = t.machine === TASK_LIST ? 'Task List' : t.machine;
      out.push({
        key: `assigned:${t.id}:${at}`, kind: 'assigned', taskId: t.id, at: timeOf(at), forUser: me, label,
        title: t.machine === TASK_LIST ? 'New Task List item for you' : 'New task for you',
        body: `${label} (${where}), from ${nameIn(next, by)}`,
      });
    }
    // ---- new comments on my cards ----
    for (const c of next.comments.values()) {
      if (prev.comments.has(c.id) || c.by === me || !fresh(c.at, now)) continue;
      const t = next.tasks.get(c.taskId);
      // My cards: assigned to me, or added by me (the person who asked for the work wants to hear about it).
      if (!t || (t.assignee !== me && t.createdBy !== me)) continue;
      const label = taskLabel(next, t);
      out.push({
        key: `comment:${c.id}`, kind: 'comment', taskId: t.id, at: timeOf(c.at), forUser: me, label,
        title: `New comment from ${nameIn(next, c.by)}`, body: `On ${label}`,
      });
    }
    // ---- urgent work on a machine where I have a running task ----
    const runningOn = new Map();
    for (const t of next.tasks.values()) {
      if (t.assignee === me && t.status === 'in_progress' && MACHINES.includes(t.machine) && !next.done.has(t.id)) {
        if (!runningOn.has(t.machine)) runningOn.set(t.machine, t);
      }
    }
    for (const t of next.tasks.values()) {
      if (!t.urgent || !runningOn.has(t.machine) || t.assignee === me || next.done.has(t.id) || t.status === 'done') continue;
      const before = prev.tasks.get(t.id);
      let how = null;
      let by = null;
      let at = null;
      if (!before) { how = 'added to'; by = t.createdBy; at = t.createdAt; }
      else if (before.machine !== t.machine) { how = 'moved to'; by = t.movedBy; at = t.movedAt; }
      else if (!before.urgent) { how = 'marked urgent on'; by = t.urgentBy; at = t.urgentAt; }
      if (!how || !by || by === me || !fresh(at, now)) continue;
      const label = taskLabel(next, t);
      out.push({
        key: `urgent:${t.id}:${t.machine}`, kind: 'urgent', taskId: t.id, at: timeOf(at), forUser: me, label,
        title: `Urgent job on the ${t.machine}`,
        body: `${label} was ${how} the ${t.machine}, where you are running ${taskLabel(next, runningOn.get(t.machine))}`,
      });
    }
  }
  const admin = role === 'admin';
  if (admin || me) {
    // ---- a machine marked down (team PC: only one holding my jobs) ----
    for (const e of next.downtime.values()) {
      if (prev.downtime.has(e.id) || (me && e.by === me) || !fresh(e.at, now) || !isActive(e, new Date(now))) continue;
      const mineOn = me ? [...next.tasks.values()].filter((t) => t.machine === e.machine && t.assignee === me && t.status !== 'done' && !next.done.has(t.id)).length : 0;
      if (!admin && !mineOn) continue;
      const why = `${downText(e, new Date(now)).replace(/^Down — /, '')} (marked by ${nameIn(next, e.by)})`;
      out.push({
        key: `down:${e.id}`, kind: 'down', taskId: null, at: timeOf(e.at), forUser: admin ? null : me, label: e.machine,
        title: `${e.machine} is down`, body: admin ? why : `${why} — you have ${mineOn === 1 ? '1 job' : `${mineOn} jobs`} on it`,
      });
    }
    // ---- a task becoming At risk or Late (team PC: only my own) ----
    const recent = (at) => at !== null && at !== undefined && now - at >= -CLOCK_SLACK_MS && now - at <= OWN_CHANGE_MS;
    const scopes = [...(recent(ownChangeAt) ? [{ all: true, tasks: [], machines: [] }] : []), ...(ownChanges || []).filter((c) => c && recent(c.at))];
    // Made At risk by this PC's own change (the task itself, or its machine's queue, hours or down time): not news here.
    const ownCause = (t) => scopes.some((c) => c.all || (c.tasks || []).includes(t.id) || (c.machines || []).includes(t.machine));
    if (prev.risks && next.risks) {
      for (const [id, r] of next.risks) {
        const was = prev.risks.get(id);
        if (was && (was.state === r.state || was.state === 'late')) continue;
        const t = next.tasks.get(id);
        if (!t || next.done.has(id) || ownCause(t)) continue;
        if (!admin && t.assignee !== me) continue;
        const word = r.state === 'late' ? 'Late' : 'At risk';
        const label = taskLabel(next, t);
        out.push({
          key: `risk:${id}:${r.state}`, kind: 'risk', state: r.state, taskId: id, at: now, forUser: admin ? null : me, label,
          title: `${word}: ${label}`, body: `${t.machine} · ${riskText(r)}`,
        });
      }
    }
  }
  return out;
}

/** Task fields whose change can move the other jobs on the same machine later (and so make them At risk). */
const QUEUE_FIELDS = ['status', 'rank', 'machine', 'urgent', 'parts', 'estimateOverrideMin', 'jobNumber'];

/**
 * Which tasks and machines a change saved on this PC can have made At risk, from the document it wrote:
 * {tasks, machines, all}, or null when it can't move any forecast (a comment, a "seen" mark, people…).
 *  - a task: that task; and its machine (old and new) when its place, status, size or estimate changed,
 *    or it was added or deleted;
 *  - a completion entry: those tasks and their machines (undoing one puts the work back in the queue);
 *  - machine down time: the machines whose entries changed; lab hours or a job's times: everything.
 * @param {'set'|'update'|'delete'} op  @param {string} path  @param {object|undefined} data  @param {object} state  the app state before the change
 */
export function ownChangeScope(op, path, data, state) {
  const p = String(path || '');
  const tasks = (state && state.tasks) || [];
  const machineOf = (id) => { const t = tasks.find((x) => x.id === id); return t ? t.machine : null; };
  if (p.startsWith('tasks/')) {
    const id = p.slice(6);
    const machines = new Set();
    if (op !== 'update' || Object.keys(data || {}).some((k) => QUEUE_FIELDS.includes(k))) {
      if (machineOf(id)) machines.add(machineOf(id));
      if (data && data.machine) machines.add(data.machine);
    }
    return { tasks: [id], machines: [...machines], all: false };
  }
  if (p.startsWith('completions/')) {
    const ids = Object.keys((data && data.tasks) || {});
    return { tasks: ids, machines: [...new Set(ids.map(machineOf).filter(Boolean))], all: false };
  }
  if (p === 'settings/downtime') {
    const before = new Map((((state && state.downtimeDoc) || {}).list || []).map((e) => [e.id, JSON.stringify(e)]));
    const after = (data && data.list) || [];
    const machines = new Set();
    for (const e of after) if (before.get(e.id) !== JSON.stringify(e)) machines.add(e.machine);
    const kept = new Set(after.map((e) => e.id));
    for (const e of (((state && state.downtimeDoc) || {}).list || [])) if (!kept.has(e.id)) machines.add(e.machine);
    if (op === 'delete') return { tasks: [], machines: [], all: true };
    return { tasks: [], machines: [...machines], all: false };
  }
  if (p === 'settings/hours' || p.startsWith('jobs/')) return { tasks: [], machines: [], all: true };
  return null;
}

/** Empty memory for notifyStep. */
export const newNotifyMemory = () => ({ seen: {}, lastShown: {}, pending: [] });

const SUMMARY = {
  assigned: (n) => `${n} new tasks for you`,
  comment: (n) => `${n} new comments on your cards`,
  urgent: (n) => `${n} urgent jobs on your machine`,
  down: (n) => `${n} machines marked down`,
  risk: (n) => `${n} tasks now at risk or late`,
};
const listWords = (labels) => {
  const uniq = [...new Set(labels)];
  if (uniq.length <= 3) return uniq.join(', ');
  return `${uniq.slice(0, 3).join(', ')} and ${uniq.length - 3} more`;
};

/**
 * Turn events into notifications. Each event is shown at most once (by its key); at most one notification
 * of each kind per BURST_GAP_MS, and events of one kind waiting together become one summary. Events for a
 * person who is no longer signed in on this PC are dropped. Call it with no events now and then to let
 * held-back events out.
 * @returns {{mem, notes: Array<{id, kind, title, body, taskId, forUser, count}>}}
 */
export function notifyStep(mem, events, { now, me }) {
  const seen = { ...mem.seen };
  // Forget keys after two days (risk keys stay that long, so a task flickering at risk is told once).
  for (const [k, t] of Object.entries(seen)) if (now - t > 2 * 86400000) delete seen[k];
  let pending = mem.pending.filter((e) => e.forUser === null || e.forUser === me);
  for (const e of events) {
    // Shown once per person: on a shared PC the next person to pick their name still hears about a machine down or
    // a comment that the last person was already told about.
    const seenKey = e.forUser ? `${e.key}@${e.forUser}` : e.key;
    if (seen[seenKey]) continue;
    seen[seenKey] = now;
    pending.push(e);
  }
  // A job that went Late in the same check as it went At risk is told once, as Late.
  const lateNow = new Set(pending.filter((e) => e.kind === 'risk' && e.state === 'late').map((e) => `${e.taskId}@${e.forUser}`));
  pending = pending.filter((e) => !(e.kind === 'risk' && e.state !== 'late' && lateNow.has(`${e.taskId}@${e.forUser}`)));
  // Too old by now (held back while the PC was busy): drop.
  pending = pending.filter((e) => e.kind === 'risk' || e.at === null || now - e.at <= MAX_AGE_MS);
  const lastShown = { ...mem.lastShown };
  const notes = [];
  const keep = [];
  for (const kind of KINDS) {
    const mine = pending.filter((e) => e.kind === kind);
    if (!mine.length) continue;
    if (lastShown[kind] !== undefined && now - lastShown[kind] < BURST_GAP_MS) { keep.push(...mine); continue; }
    lastShown[kind] = now;
    const newest = [...mine].sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    if (mine.length === 1) {
      notes.push({ id: newest.key, kind, title: newest.title, body: newest.body, taskId: newest.taskId, forUser: newest.forUser, count: 1 });
    } else {
      notes.push({
        id: `${kind}:${now}:${mine.length}`, kind, title: SUMMARY[kind](mine.length), body: listWords(mine.map((e) => e.label)),
        taskId: newest.taskId, forUser: newest.forUser, count: mine.length,
      });
    }
  }
  return { mem: { seen, lastShown, pending: keep }, notes };
}

/**
 * The notifier a PC keeps: the last snapshot and the memory. The first snapshot (start-up, a reload) is
 * only remembered, never reported. On a shared PC, events that happened while the person wasn't signed in on
 * it (nobody was, or someone else was) are looked for again when they pick their name: from the board as it
 * was when they were last signed in, or else as it was about 10 minutes ago (older events aren't shown).
 */
export function createNotifier() {
  let prev = null;
  let mem = newNotifyMemory();
  let lastMe = null;
  let ring = []; // {at, snap}: about one a minute, back to just before 10 minutes ago
  const lastFor = new Map(); // person -> {at, snap}: the board when they were last signed in here
  const baselineFor = (me, now) => {
    const own = lastFor.get(me);
    if (own && now - own.at <= MAX_AGE_MS) return own.snap;
    return ring.length ? ring[0].snap : null;
  };
  return {
    /** A new board snapshot: the notifications to show now. */
    update(snap, { me, role, now, ownChangeAt = null, ownChanges = [] }) {
      const ctx = { me, role, now, ownChangeAt, ownChanges };
      let events = detectEvents(prev, snap, ctx);
      if (prev && me && me !== lastMe) {
        const base = baselineFor(me, now);
        if (base && base !== prev) events = [...detectEvents(base, snap, ctx), ...events];
      }
      if (prev === null) ring = [];
      prev = snap;
      lastMe = me || null;
      if (me) lastFor.set(me, { at: now, snap });
      if (!ring.length || now - ring[ring.length - 1].at >= 60000) ring.push({ at: now, snap });
      while (ring.length > 1 && ring[1].at <= now - MAX_AGE_MS) ring.shift();
      const r = notifyStep(mem, events, { now, me });
      mem = r.mem;
      return r.notes;
    },
    /** No new snapshot: let held-back events out. */
    tick({ me, now }) {
      const r = notifyStep(mem, [], { now, me });
      mem = r.mem;
      return r.notes;
    },
    /** Start over from the next snapshot (nothing before it is reported). */
    reset() { prev = null; ring = []; lastFor.clear(); lastMe = null; mem = { ...mem, pending: [] }; },
    get pending() { return mem.pending.length; },
  };
}
