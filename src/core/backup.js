import { DAILY_KEEP_DAYS, MACHINES, TASK_LIST } from './constants.js';
import { fmtIsoDate, fmtHhmm } from './format.js';

export const SNAPSHOT_VERSION = 1;

/** Whole board as one JSON-able object (the server-folder backup). */
export function buildSnapshot(state, now = new Date()) {
  const history = {};
  for (const { weekId, ...record } of state.history) {
    (history[weekId] ||= { records: {} }).records[record.taskId] = record;
  }
  return {
    version: SNAPSHOT_VERSION,
    savedAt: now.toISOString(),
    jobs: [...state.jobs.values()],
    tasks: state.tasks,
    completions: state.completions,
    people: state.people,
    reasons: state.reasons,
    settings: state.settings,
    history,
    comments: state.comments || [],
    // Lab hours for the Calendar View (absent while the lab still uses the normal hours).
    ...(state.hoursDoc ? { hours: state.hoursDoc } : {}),
    // Machine down time (absent while none was ever entered).
    ...(state.downtimeDoc ? { downtime: state.downtimeDoc } : {}),
  };
}

/** @returns snapshot | {error: string} */
export function parseSnapshot(text) {
  let snap;
  try { snap = JSON.parse(text); } catch { return { error: 'This file is not valid JSON.' }; }
  if (!snap || snap.version !== SNAPSHOT_VERSION) return { error: 'This is not a Lab Queue Board backup (unknown version).' };
  for (const key of ['jobs', 'tasks', 'people', 'reasons']) {
    if (!Array.isArray(snap[key])) return { error: `The backup is missing "${key}".` };
  }
  for (const key of ['completions', 'settings', 'history']) {
    if (!snap[key] || typeof snap[key] !== 'object') return { error: `The backup is missing "${key}".` };
  }
  const SAFE = /^[A-Za-z0-9_-]{1,200}$/;
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  for (const j of snap.jobs) {
    if (!isObj(j) || typeof j.jobNumber !== 'string' || !j.jobNumber.trim()) return { error: 'A job in the backup has no job number.' };
  }
  for (const t of snap.tasks) {
    if (!isObj(t) || typeof t.id !== 'string' || !SAFE.test(t.id)) return { error: 'A task in the backup has a missing or invalid id.' };
    if (!MACHINES.includes(t.machine) && t.machine !== TASK_LIST) return { error: `Task ${t.id} is on an unknown machine.` };
  }
  for (const p of snap.people) {
    if (!isObj(p) || typeof p.id !== 'string' || !SAFE.test(p.id)) return { error: 'A person in the backup has a missing or invalid id.' };
  }
  for (const [uid, v] of Object.entries(snap.completions)) {
    if (!SAFE.test(uid) || !isObj(v)) return { error: 'The backup has an invalid completion entry.' };
  }
  for (const [w, v] of Object.entries(snap.history)) {
    if (!/^\d{4}-W\d{2}$/.test(w) || !isObj(v) || !isObj(v.records)) return { error: `History week "${w}" in the backup is invalid.` };
  }
  if (!snap.reasons.every((r) => typeof r === 'string')) return { error: 'The backup has an invalid reason.' };
  snap.comments = Array.isArray(snap.comments) ? snap.comments : [];
  for (const c of snap.comments) {
    if (!isObj(c) || typeof c.id !== 'string' || !SAFE.test(c.id)) return { error: 'A comment in the backup has a missing or invalid id.' };
  }
  // Older backups have no lab hours; that is fine (restoring one keeps the current hours).
  if (snap.hours !== undefined && snap.hours !== null) {
    const h = snap.hours;
    if (!isObj(h) || (h.week !== undefined && !isObj(h.week)) || (h.changes !== undefined && !Array.isArray(h.changes))) return { error: 'The lab hours in the backup are invalid.' };
    for (const c of h.changes || []) {
      if (!isObj(c) || typeof c.id !== 'string' || !SAFE.test(c.id) || typeof c.from !== 'string') return { error: 'A schedule change in the backup is invalid.' };
    }
  } else delete snap.hours;
  // Older backups have no machine down time either (restoring one keeps the current down time).
  if (snap.downtime !== undefined && snap.downtime !== null) {
    const d = snap.downtime;
    if (!isObj(d) || (d.list !== undefined && !Array.isArray(d.list))) return { error: 'The machine down time in the backup is invalid.' };
    for (const e of d.list || []) {
      if (!isObj(e) || typeof e.id !== 'string' || !SAFE.test(e.id) || !MACHINES.includes(e.machine) || typeof e.from !== 'string') return { error: 'A down time entry in the backup is invalid.' };
    }
  } else delete snap.downtime;
  return snap;
}

const DAILY_RE = /^queue-board-(\d{4})-(\d{2})-(\d{2})\.json$/;

/**
 * What a backup run writes and removes.
 * lastDaily: 'YYYY-MM-DD' of the last daily copy written; existingDaily: file names in backups/.
 */
export function backupPlan({ now, lastDaily, existingDaily, archiveWeeks }) {
  const today = fmtIsoDate(now);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const deleteDaily = existingDaily.filter((name) => {
    const m = DAILY_RE.exec(name);
    if (!m) return false;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Math.round((midnight - d) / 86400000) > DAILY_KEEP_DAYS;
  }).map((name) => `backups/${name}`);
  const byYear = new Map();
  for (const w of archiveWeeks) {
    const y = w.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(w);
  }
  return {
    writeMain: true,
    writeDaily: lastDaily === today ? null : `backups/queue-board-${today}.json`,
    deleteDaily,
    archive: [...byYear.entries()].sort().map(([y, weeks]) => ({ file: `archive/${y}.json`, weeks })),
  };
}

export const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  // Text starting with = + - @ (or a tab/CR) would run as a formula in Excel: prefix an apostrophe.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** History as CSV (RFC 4180) for Excel. */
export function csvForHistory(records, jobs, nameOf = (id) => id ?? '') {
  const head = ['Finished', 'Title', 'Assigned', 'Due', 'Job', 'Part', 'Machine', 'Parts', 'Reason', 'Done by', 'Estimated min', 'Actual min', 'Counted'];
  const rows = records.map((r) => [
    r.finishedAt,
    r.title ?? '',
    r.createdAt ?? '',
    r.dueDate ?? '',
    r.jobNumber,
    jobs.get(r.jobNumber)?.partName ?? '',
    r.machine,
    r.parts,
    r.reason === 'Other' && r.reasonOther ? `Other: ${r.reasonOther}` : r.reason,
    r.doneBy ? nameOf(r.doneBy) : '',
    r.estimatedMin,
    r.actualMin,
    r.excluded ? 'no' : 'yes',
  ]);
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const BACKUP_FILE_RE = /^(?:board-(\d{4}-\d{2}-\d{2})|before-restore-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2}))\.json$/;

/** File name of the copy of the board saved just before a restore (outside the daily board-* pattern, so it is never cleaned up). */
export function beforeRestoreName(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `before-restore-${fmtIsoDate(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' -> "Tue 1 Dec 2026". */
const dayLabel = (iso) => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${DAY_SHORT[dt.getDay()]} ${d} ${MONTH_SHORT[m - 1]} ${y}`; };
/** A real file time (not a test counter or a missing one), as "7:02 am" when it is on that day. */
const timeOnDay = (ms, iso) => {
  if (!(Number(ms) > Date.UTC(2000, 0, 1))) return null;
  const d = new Date(Number(ms));
  return fmtIsoDate(d) === iso ? fmtHhmm(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`) : null;
};

/**
 * The backups a restore can pick from, newest first: daily copies and copies saved before a restore, in words
 * ("Tue 1 Dec 2026, 7:02 am · daily copy", "Tue 8 Dec 2026, 10:42 am · saved before a restore"). Takes file names,
 * or {name, mtimeMs} so a daily copy can say what time it was made.
 * @returns {{name: string, label: string}[]}
 */
export function restorableBackups(files) {
  const out = [];
  for (const f of files) {
    const name = typeof f === 'string' ? f : f && f.name;
    const m = BACKUP_FILE_RE.exec(name || '');
    if (!m) continue;
    if (m[1]) {
      const time = timeOnDay(f && f.mtimeMs, m[1]);
      out.push({ name, key: `${m[1]} 99`, label: `${dayLabel(m[1])}${time ? `, ${time}` : ''} · daily copy` });
    } else out.push({ name, key: `${m[2]} ${m[3]}${m[4]}${m[5]}`, label: `${dayLabel(m[2])}, ${fmtHhmm(`${m[3]}:${m[4]}`)} · saved before a restore` });
  }
  return out.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0)).map(({ name, label }) => ({ name, label }));
}

/** What a snapshot holds, for the restore confirmation: machine tasks, Task List items, people, comments. */
export function snapshotCounts(snap) {
  const tasks = snap.tasks || [];
  return {
    machineTasks: tasks.filter((t) => t.machine !== TASK_LIST).length,
    items: tasks.filter((t) => t.machine === TASK_LIST).length,
    people: (snap.people || []).filter((p) => p.active !== false).length,
    comments: (snap.comments || []).length,
  };
}
