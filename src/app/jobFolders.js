// Job folders (1.17.0): which folder each machine task should have on M:, and what was found there. The page's half; the
// drive itself is only touched by src/node/jobFolders.js in the main process (`drive` below: {status, sync}).
//
// Data: settings/jobFolders {on, issues: [...]}; a task's `folder` {path, reason}, `folderReason` (its own words; none = the
// task's reason), `counted` {n, units}; a job's `folder` (path), `folderOk` (the lead agreed to add its dimensionals
// folders) and `cmmCount` ("1 pdf + 1 xls"). Paths are kept from the Engineering folder down, with "/".
import { TASK_LIST, GENERAL_JOB, OTHER_REASON } from '../core/constants.js';
import { hasSetups } from '../core/estimate.js';
import { setupsGroup, kindOf } from '../core/jobs.js';
import { isDone } from '../core/tasks.js';
import { isOther, mscId, nextMsc } from '../core/other.js';
import { cleanReason, measuredBy, parseRule } from '../node/folderNames.js';

/** A tag's number for a task: its own, or that of the request it came from. */
export const numberOf = (state, t) => t.mr || ((state.mrRequests || []).find((r) => r.mr && (r.taskIds || []).includes(t.id)) || {}).mr || null;
export const getsFolder = (t) => t.machine !== TASK_LIST && Boolean(t.jobNumber) && t.jobNumber !== GENERAL_JOB;
/** Two separate tasks with the same number and kind of machine share the files, so neither can be counted from them. */
export const sharesCount = (state, t) => state.tasks.some((x) => x.id !== t.id && getsFolder(x) && x.jobNumber === t.jobNumber && t.mr && x.mr === t.mr && subOf(x) === subOf(t));
/** What goes in the brackets: the Folder Reason, or the task's reason until one is typed. */
export const folderReasonOf = (t) => (t.folderReason != null ? t.folderReason : isOther(t) ? t.title : t.reason === OTHER_REASON && t.reasonOther ? t.reasonOther : t.reason || '');
/** 'stl' (Atos) or 'cmm'; null while it has no machine. */
export function subOf(t) {
  const g = kindOf(t) || setupsGroup(t.machine);
  return g === 'cmm' ? 'cmm' : g ? 'stl' : null;
}

/** The folders the machine tasks need: one per number and job, shared by the cards of one request. */
export function folderGroups(state) {
  const by = new Map();
  const list = state.tasks.filter(getsFolder).sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? -1 : String(a.createdAt) > String(b.createdAt) ? 1 : a.id < b.id ? -1 : 1));
  for (const t of list) {
    const number = numberOf(state, t);
    const key = `${number || t.requestId || t.id}|${t.jobNumber}`;
    if (!by.has(key)) by.set(key, { number, jobNumber: t.jobNumber, tasks: [] });
    by.get(key).tasks.push(t);
  }
  return [...by.values()];
}

/** How many files a task needs: each setup makes its own (one STL, or one CMM measurement, per part). */
export const filesNeeded = (t) => (Number(t.parts) || 0) * (hasSetups(t) ? t.setups.length : 1);
const doneField = (t) => (hasSetups(t) ? 'setupsDone' : 'partsDone');
/** Files found → parts done, or whole setups done for a card that counts setups. */
export function doneFrom(t, units) {
  const parts = Number(t.parts) || 0;
  return hasSetups(t) ? (parts ? Math.min(t.setups.length, Math.floor(units / parts)) : 0) : Math.min(parts, units);
}
/** True while the count comes from the folder: nobody has set another number by hand since. */
export const countsItself = (t) => (Number(t[doneField(t)]) || 0) === ((t.counted && Number(t.counted.n)) || 0);

/** The change to save after counting, or null. A number set by hand stays until "Count from the folder" is pressed. */
export function countPatch(t, units, { force = false } = {}) {
  if (isOther(t) || (!units && !t.counted)) return null;
  const n = doneFrom(t, units);
  const known = t.counted || {};
  if (!force && !countsItself(t)) return known.units === units ? null : { counted: { units } };
  if (!force && known.units === units && known.n === n) return null;
  return { [doneField(t)]: n, counted: { n, units } };
}

/** What a run would do now besides counting, as text ('' for nothing): tasks without their folder, or brackets that should change. */
export function foldersPending(state) {
  if (!state.jobFolders || !state.jobFolders.on) return '';
  const stuck = new Set((state.jobFolders.issues || []).map((i) => i.jobNumber));
  const due = (t) => !t.folder || !t.folder.path || (folderReasonOf(t) !== t.folder.reason && cleanReason(folderReasonOf(t)) !== t.folder.reason);
  return state.tasks.filter((t) => getsFolder(t) && !stuck.has(t.jobNumber) && due(t)).map((t) => `${t.id}:${folderReasonOf(t)}`).join('|');
}

/**
 * One round over every machine task: folders made or found, brackets brought up to date, files counted.
 * dry: nothing is made or saved; says what would be.
 * @returns {{groups: number, make: string[], issues: object[], failed: string|null}}
 */
export async function syncJobFolders({ app, store, drive, dry = false }) {
  if (!dry) await app.fixMscClashes();
  const make = [];
  const issues = new Map();
  let failed = null;
  let next = nextMsc(app.state);
  const groups = folderGroups(app.state);
  for (const g of groups) {
    let { number } = g;
    if (!number) {
      number = mscId(next); next += 1;
      if (!dry) await app.giveNumber(g.tasks.map((t) => t.id), number);
    }
    const job = app.state.jobs.get(g.jobNumber) || {};
    const first = g.tasks[0];
    const had = g.tasks.find((t) => t.folder && t.folder.path);
    const subs = [...new Set(g.tasks.map(subOf).filter(Boolean))];
    let r;
    try {
      r = await drive.sync({ jobNumber: g.jobNumber, jobPath: job.folder || null, mayMake: Boolean(job.folderOk), number, createdAt: first.createdAt,
        reason: folderReasonOf(first), was: had ? had.folder.reason : null, path: had ? had.folder.path : null, subs, dry });
    } catch (e) { failed = (e && (e.code || e.message)) || 'unknown error'; if (/EACCES|EPERM|EROFS|away/.test(failed)) break; continue; }
    if (r.state !== 'ok') {
      if (r.state !== 'bad') issues.set(g.jobNumber, { jobNumber: g.jobNumber, state: r.state, options: (r.options || []).slice(0, 12), missing: r.missing || [], near: (r.near || []).slice(0, 6), jobPath: r.jobPath || null });
      continue;
    }
    make.push(...r.make.filter((p) => !make.includes(p)));
    if (dry) continue;
    if (job.folder !== r.jobPath && app.state.jobs.has(g.jobNumber)) await app.setJobFolder(g.jobNumber, r.jobPath, { found: true });
    for (const t of g.tasks) {
      const patch = {};
      if (!t.folder || t.folder.path !== r.path || t.folder.reason !== r.reason) patch.folder = { path: r.path, reason: r.reason };
      if (r.renamed) patch.folderReason = r.reason;
      const sub = subOf(t);
      const alone = g.tasks.filter((x) => subOf(x) === sub).length === 1; // (sharesCount)
      if (sub && alone && !isDone(t, app.state.completions).done) {
        const rule = sub === 'cmm' ? parseRule(job.cmmCount) || { xls: 1 } : { stl: 1 };
        Object.assign(patch, countPatch(app.state.tasks.find((x) => x.id === t.id) || t, measuredBy(rule, r.files[sub] || {})));
      }
      if (Object.keys(patch).length && await store.getDoc(`tasks/${t.id}`)) await store.updateDoc(`tasks/${t.id}`, patch);
    }
  }
  const list = [...issues.values()].sort((a, b) => (a.jobNumber < b.jobNumber ? -1 : 1));
  if (!dry && !failed && JSON.stringify(list) !== JSON.stringify((app.state.jobFolders || {}).issues || [])) await app.saveJobFolders({ issues: list });
  return { groups: groups.length, make, issues: list, failed };
}

const LEASE_MS = 3 * 60000;
const EVERY_MS = 60000;
const AWAY_MS = 5 * 60000;

/**
 * Runs the rounds on a PC that can reach the drive, one PC at a time (lease locks/job-folders). A PC that can't reach it, or
 * may not write there, leaves it to the others and looks again later.
 */
export function createJobFolderRunner({ app, store, drive, holder, now = () => Date.now() }) {
  let busy = false;
  let last = 0;
  let waitUntil = 0;
  let left = ''; // what the last round couldn't do (a folder open somewhere): tried again with the next count, not at once
  const status = { failed: null, away: false };
  async function tick({ force = false } = {}) {
    if (busy || !app.state.jobFolders || !app.state.jobFolders.on || !app.state.connection.confirmed || !store.status.ok) return null;
    if (!force && (now() < waitUntil || (now() - last < EVERY_MS && ['', left].includes(foldersPending(app.state))))) return null;
    busy = true;
    try {
      const s = await drive.status();
      status.away = !s.reachable;
      if (!s.on || !s.reachable) { waitUntil = now() + AWAY_MS; return null; }
      if (!(await store.acquireLease('locks/job-folders', holder, LEASE_MS))) { last = now(); return null; }
      if (store.refresh) await store.refresh();
      const r = await syncJobFolders({ app, store, drive });
      last = now();
      left = foldersPending(app.state);
      status.failed = r.failed;
      waitUntil = r.failed ? now() + AWAY_MS : 0; // long enough for the lease to pass to another PC
      return r;
    } catch (e) { status.failed = (e && (e.code || e.message)) || 'unknown error'; waitUntil = now() + AWAY_MS; return null; } finally { busy = false; }
  }
  return { drive, available: false, tick, status, plan: () => syncJobFolders({ app, store, drive, dry: true }) };
}
