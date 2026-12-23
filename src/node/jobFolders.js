// The job folders on M: (1.17.0). This is the only code that touches them, and it can do three things: list what is in a
// folder, create a folder, and rename a task's own folder where only the text in its brackets changes. There is no code here
// that deletes, moves, overwrites or writes a file, and there must never be any (test/unit/jobfolders.test.js checks).
import { readdir, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { DIMENSIONALS, KIND_FOLDER, SUBS, dateStamp, hasNumber, isJobFolder, isYearFolder, reasonIn, sameName, taskFolderName, withReason, cleanReason } from '../core/folderNames.js';

export const DEFAULT_JOBS_FOLDER = 'M:\\Engineering';
const YEARS_FOR_MS = 5 * 60000; // the year folders are listed again after this long
const NUMBER = /^(MR|PRD|MSC)-\d{6,}$/;

export function createJobFolders({ root, now = () => Date.now() }) {
  const dirs = async (p) => (await readdir(p, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  const gone = (e) => e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');
  let years = null; // {at, list: [{year, jobs: [name]}]}

  /** A path kept in the data ("2026 Jobs 2261 -/2265 - …") on this PC; null for anything not inside the root. */
  function full(rel) {
    const bits = String(rel || '').split(/[\\/]+/).filter(Boolean);
    if (!bits.length || bits.some((b) => b === '.' || b === '..' || /[:*?"<>|]/.test(b))) return null;
    return path.join(root, ...bits);
  }
  const reachable = async () => { try { await readdir(root); return true; } catch { return false; } };

  async function jobsByYear() {
    if (years && now() - years.at < YEARS_FOR_MS) return years.list;
    const list = [];
    for (const year of (await dirs(root)).filter(isYearFolder)) {
      try { list.push({ year, jobs: await dirs(path.join(root, year)) }); } catch { /* one year folder this PC may not open */ }
    }
    years = { at: now(), list };
    return list;
  }
  /** Every folder that could be this job's, inside the year folders. */
  async function findJob(jobNumber) {
    return (await jobsByYear()).flatMap(({ year, jobs }) => jobs.filter((n) => isJobFolder(n, jobNumber)).map((n) => `${year}/${n}`));
  }
  /** The folder in `parent` with this name (or as good as), or null. */
  const child = async (parent, name) => { const all = await dirs(parent); return all.find((n) => n === name) || all.find((n) => sameName(n, name)) || null; };
  const make = async (p) => { try { await mkdir(p); } catch (e) { if (e.code !== 'EEXIST') throw e; } };

  /** Files by extension, in a folder and the folders in it (three deep). Half-written and hidden ones don't count. */
  async function countFiles(dir, depth = 0, out = {}) {
    let list;
    try { list = await readdir(dir, { withFileTypes: true }); } catch (e) { if (gone(e)) return out; throw e; }
    for (const f of list) {
      if (/^[.~]/.test(f.name)) continue;
      if (f.isDirectory()) { if (depth < 3) await countFiles(path.join(dir, f.name), depth + 1, out); continue; }
      const ext = path.extname(f.name).slice(1).toLowerCase();
      if (ext) out[ext] = (out[ext] || 0) + 1;
    }
    return out;
  }

  /**
   * One request's folder: find it or make it, bring its brackets up to date, and count its files.
   * @param {object} o jobNumber; jobPath: the job's folder when known; mayMake: the lead agreed to add the dimensionals
   *   folders to this job; number: MR-…, PRD-… or MSC-…; createdAt; reason: the wanted Folder Reason; was: what the
   *   brackets said last time; subs: ['stl', 'cmm']; dry: only say what would be made.
   * @returns {{state: 'ok'|'none'|'several'|'dims'|'bad', jobPath?, options?, missing?, near?, make: string[], path?, reason?, renamed?, files?}}
   *   reason: what the brackets say now; renamed: they were changed outside the app.
   */
  async function sync(o) {
    if (!NUMBER.test(o.number || '') || !dateStamp(o.createdAt) || !String(o.jobNumber || '').trim()) return { state: 'bad', make: [] };
    let jobPath = null;
    if (o.jobPath) {
      const p = full(o.jobPath);
      try { if (p) { await readdir(p); jobPath = o.jobPath; } } catch (e) { if (!gone(e)) throw e; }
    }
    if (!jobPath) {
      const found = await findJob(o.jobNumber);
      if (found.length !== 1) return { state: found.length ? 'several' : 'none', options: found, make: [] };
      [jobPath] = found;
    }
    const toMake = [];
    let at = full(jobPath);
    let rel = jobPath;
    let real = true; // `at` exists (false once a dry run gets to something not made yet)
    const step = async (name) => {
      const has = real ? await child(at, name) : null;
      if (!has) toMake.push(`${rel}/${name}`);
      if (!has && !o.dry) await make(path.join(at, name));
      real = real && (Boolean(has) || !o.dry);
      at = path.join(at, has || name); rel = `${rel}/${has || name}`;
    };
    const kind = KIND_FOLDER[o.number.startsWith('PRD-') ? 'prd' : 'dev'];
    // An older job without the usual folders: nothing is made until the lead has seen what (mayMake).
    const dims = await child(at, DIMENSIONALS);
    const hasKind = dims ? await child(path.join(at, dims), kind) : null;
    if (!hasKind && !o.mayMake) {
      const missing = [...(dims ? [] : [DIMENSIONALS]), `${dims || DIMENSIONALS}/${kind}`];
      const near = (await dirs(at)).filter((n) => /dimension|metrolog|measur|inspect/i.test(n) && n !== dims);
      return { state: 'dims', jobPath, missing, near, make: [] };
    }
    await step(DIMENSIONALS);
    await step(kind);

    const mine = real ? (await dirs(at)).filter((n) => hasNumber(n, o.number)).sort() : [];
    const last = o.path ? String(o.path).split('/').pop() : null;
    let name = mine.find((n) => n === last) || mine[0] || null;
    let renamed = false;
    if (!name) name = taskFolderName(dateStamp(o.createdAt), o.number, o.reason);
    else {
      const says = reasonIn(name);
      const want = cleanReason(o.reason);
      if (o.was != null && says !== null && says !== o.was) renamed = true; // changed outside the app: that is what it is called now
      else if (says !== want && says !== o.reason && o.was != null && !o.dry) {
        const next = withReason(name, want);
        // Never onto another folder: some systems would replace an empty one.
        if (!(await dirs(at)).some((n) => n.toLowerCase() === next.toLowerCase() && n !== name)) {
          try { await rename(path.join(at, name), path.join(at, next)); name = next; } catch (e) { if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; /* open somewhere: next time */ }
        }
      } else if (o.was == null && says !== null && says !== want) renamed = true; // made by hand before the app got to it
    }
    await step(name);
    const files = {};
    const task = { at, rel, real };
    for (const s of o.subs || []) {
      if (!SUBS[s]) continue;
      ({ at, rel, real } = task);
      await step(SUBS[s]);
      files[s] = real ? await countFiles(at) : {};
    }
    return { state: 'ok', jobPath, make: toMake, path: task.rel, reason: reasonIn(name) ?? '', renamed, files };
  }

  return { root, reachable, findJob, sync, full, forget: () => { years = null; } };
}
