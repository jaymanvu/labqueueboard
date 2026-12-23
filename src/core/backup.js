import { DAILY_KEEP_DAYS, MACHINES, TASK_LIST, UNASSIGNED } from './constants.js';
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
    // Who has each machine, and the Today lines (1.12; absent until first set).
    ...(state.ownersDoc ? { owners: state.ownersDoc } : {}),
    ...(state.todayDoc ? { today: state.todayDoc } : {}),
    // The Task List's reasons and the job colors (1.13; absent until first saved).
    ...(state.itemReasonsDoc ? { itemReasons: state.itemReasons } : {}),
    ...(state.colorsDoc ? { colors: state.colorsDoc } : {}),
    // Each person's own layout (1.14; absent until someone changes theirs).
    ...(state.layouts && Object.keys(state.layouts).length ? { layouts: state.layouts } : {}),
    // MR tag print runs (absent while none was ever printed).
    ...(state.mrBatches && state.mrBatches.length ? { mrBatches: state.mrBatches } : {}),
    ...(state.prdBatches && state.prdBatches.length ? { prdBatches: state.prdBatches } : {}),
    // Requests read from tag photos (absent while none was ever read). The photos themselves stay in photos/.
    ...(state.mrRequests && state.mrRequests.length ? { mrRequests: state.mrRequests } : {}),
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
    if (!MACHINES.includes(t.machine) && t.machine !== TASK_LIST && t.machine !== UNASSIGNED) return { error: `Task ${t.id} is on an unknown machine.` };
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
  // Nor machine owners or Today lines (before 1.12).
  for (const [key, what] of [['owners', 'machine owners'], ['today', 'Today lines']]) {
    if (snap[key] === undefined || snap[key] === null) delete snap[key];
    else if (!isObj(snap[key])) return { error: `The ${what} in the backup are invalid.` };
  }
  // Nor Task List reasons or job colors (before 1.13).
  if (snap.itemReasons === undefined || snap.itemReasons === null) delete snap.itemReasons;
  else if (!Array.isArray(snap.itemReasons) || !snap.itemReasons.every((r) => typeof r === 'string')) return { error: 'The Task List reasons in the backup are invalid.' };
  if (snap.colors === undefined || snap.colors === null) delete snap.colors;
  else if (!isObj(snap.colors)) return { error: 'The job colors in the backup are invalid.' };
  // Nor personal layouts (before 1.14).
  if (snap.layouts === undefined || snap.layouts === null) delete snap.layouts;
  else if (!isObj(snap.layouts) || !Object.entries(snap.layouts).every(([uid, l]) => SAFE.test(uid) && isObj(l))) return { error: 'The personal layouts in the backup are invalid.' };
  // Older backups have no MR tag print runs.
  // (mrBatches: MR tags; prdBatches: production codes, 1.10.)
  for (const [key, what, a] of [['mrBatches', 'MR tag', 'An'], ['prdBatches', 'production code', 'A']]) {
    if (snap[key] === undefined || snap[key] === null) { delete snap[key]; continue; }
    if (!Array.isArray(snap[key])) return { error: `The ${what} print runs in the backup are invalid.` };
    for (const b of snap[key]) {
      if (!isObj(b) || typeof b.id !== 'string' || !SAFE.test(b.id) || !Number.isInteger(b.from) || !Number.isInteger(b.to)) return { error: `${a} ${what} print run in the backup is invalid.` };
    }
  }
  if (snap.mrRequests !== undefined && snap.mrRequests !== null) {
    if (!Array.isArray(snap.mrRequests)) return { error: 'The tag photo requests in the backup are invalid.' };
    for (const r of snap.mrRequests) {
      if (!isObj(r) || typeof r.id !== 'string' || !SAFE.test(r.id)) return { error: 'A tag photo request in the backup is invalid.' };
    }
  } else delete snap.mrRequests;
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

/** An ISO time as the PC's local date and 24-hour time for a spreadsheet: ['2026-12-02', '16:05']; blank when missing. */
export function localDateTime(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return ['', ''];
  const d = new Date(t);
  return [fmtIsoDate(d), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`];
}

/**
 * The Done by cell: the person whose work it was, as on the History screen. Work the admin marked done for someone
 * reads "Alex (marked done by Lead)", so filtering the column for one person finds all of their work.
 */
function doneByCell(r, nameOf) {
  if (r.assignee && r.doneBy && r.doneBy !== r.assignee) return `${nameOf(r.assignee)} (marked done by ${nameOf(r.doneBy)})`;
  if (r.assignee) return nameOf(r.assignee);
  return r.doneBy ? nameOf(r.doneBy) : '';
}

/**
 * History as CSV (RFC 4180) for Excel. Times are the PC's local date and time in separate columns (2026-12-02,
 * 16:05) so Excel reads them as dates and evening work stays on its own day.
 */
export function csvForHistory(records, jobs, nameOf = (id) => id ?? '') {
  const head = ['Finished date', 'Finished time', 'Title', 'Added on date', 'Added on time', 'Started date', 'Started time', 'Due', 'Needed by',
    'Requested by', 'Job', 'Part', 'Machine', 'Parts', 'Reason', 'Done by', 'Estimated min', 'Actual min', 'Counted'];
  const rows = records.map((r) => [
    ...localDateTime(r.finishedAt),
    r.title ?? '',
    ...localDateTime(r.createdAt),
    ...localDateTime(r.startedAt),
    r.dueDate ?? '',
    r.neededBy ?? '',
    r.requestedBy ?? '',
    r.jobNumber,
    jobs.get(r.jobNumber)?.partName ?? '',
    r.machine,
    r.machine === TASK_LIST || r.other ? '' : r.parts,
    r.other ? 'Other task' : r.reason === 'Other' && r.reasonOther ? `Other: ${r.reasonOther}` : r.reason || '',
    doneByCell(r, nameOf),
    r.estimatedMin,
    r.actualMin,
    r.machine === TASK_LIST || r.other ? '' : r.flagged && r.excluded ? 'no (check: over 3× estimate)' : r.excluded ? 'no' : 'yes',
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

/**
 * What a restore does besides tasks, items, people and comments, in plain words for the confirm (n3 L5): lab hours
 * (schedule changes), machine down time and people who are not in the backup. A backup with no lab hours or no down
 * time keeps the current ones; otherwise the backup's replace them.
 * @param snap the backup  @param state the app state now  @param now Date
 * @returns {string[]}
 */
export function restoreChanges(snap, state, now = new Date()) {
  const out = [];
  const today = fmtIsoDate(now);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const ahead = (doc) => ((doc && Array.isArray(doc.changes) ? doc.changes : []).filter((c) => c && (c.to || c.from) >= today)).length;
  if (snap.hours) {
    const a = ahead(state.hoursDoc);
    const b = ahead(snap.hours);
    out.push(`Lab hours: the backup's weekly hours and schedule changes replace the current ones (${plural(a, 'schedule change')} coming up now, ${b} in the backup).`);
  } else out.push('Lab hours: kept as they are now (the backup has none).');
  const downList = (doc) => (doc && Array.isArray(doc.list) ? doc.list : []);
  const live = (doc) => downList(doc).filter((e) => e && (!e.to || Date.parse(e.to) > now.getTime())).length;
  if (snap.downtime) {
    const a = live(state.downtimeDoc);
    const b = live(snap.downtime);
    out.push(`Machine down time: the backup's list replaces the current one (${plural(a, 'current or planned down time')} now, ${b} in the backup${a > b ? ' — the rest is removed' : ''}).`);
  } else out.push('Machine down time: kept as it is now (the backup has none).');
  const inSnap = new Set((snap.people || []).map((p) => p.id));
  const gone = (state.people || []).filter((p) => p.active !== false && !inSnap.has(p.id)).map((p) => p.label || p.id);
  if (gone.length) out.push(`Not in the backup, so removed: ${gone.join(', ')}.`);
  return out;
}
