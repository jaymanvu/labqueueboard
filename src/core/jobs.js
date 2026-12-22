import { GENERAL_JOB, MACHINES, UNASSIGNED } from './constants.js';

/** Job numbers are trimmed strings, kept exactly as typed ("02238" stays "02238"). */
export function normalizeJobNumber(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  return s ? s : null;
}

/**
 * Quantity typed as parts or shots. Whole numbers > 0 only.
 * @returns {{parts:number}|{error:string}}
 */
export function parseQuantity(raw, unit, partsPerShot) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d+$/.test(s)) return { error: 'Enter a whole number greater than 0.' };
  const n = Number(s);
  if (n <= 0) return { error: 'Enter a whole number greater than 0.' };
  if (unit === 'shots') {
    if (!Number.isInteger(partsPerShot) || partsPerShot <= 0) {
      return { error: 'This job has no parts per shot yet; enter parts instead.' };
    }
    return { parts: n * partsPerShot };
  }
  return { parts: n };
}

/** Atos Q and Atos C share "atos" unless the job has its own Atos C time. */
export function groupFor(machine, job) {
  if (machine === 'CMM') return 'cmm';
  if (machine === 'Atos C' && job && job.atosC) return 'atosC';
  return 'atos';
}

/** Times for the task's machine group, or null when not set yet. */
export function timesFor(job, machine) {
  if (!job) return null;
  const t = job[groupFor(machine, job)];
  return t && Number(t.minPerPart) > 0 ? t : null;
}

/** 'new' (no job), 'missing-time' (job lacks this machine's time) or 'ok'. */
export function jobNeeds(job, machine) {
  if (!job) return 'new';
  return timesFor(job, machine) ? 'ok' : 'missing-time';
}

/** Path-safe, reversible document id for a job number (database segments allow [A-Za-z0-9_-] here). */
export function jobDocId(jobNumber) {
  return jobNumber.replace(/[^A-Za-z0-9_-]/g, (c) => '~' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}

/** A job's parts per shot when it is set (a whole number > 0), else null ("cavities not set"). */
export function partsPerShotOf(job) {
  const n = job ? Number(job.partsPerShot) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** "1 cavity · 1 part per shot", "4 cavities · 3 parts per shot", or "cavities not set". */
export function cavitiesText(job) {
  const c = job ? Number(job.cavities) : NaN;
  const pps = partsPerShotOf(job);
  if (!(Number.isInteger(c) && c > 0) || !pps) return 'cavities not set';
  return `${c} ${c === 1 ? 'cavity' : 'cavities'} · ${pps} ${pps === 1 ? 'part' : 'parts'} per shot`;
}

const squash = (s) => String(s).replace(/\s+/g, '').toLowerCase();
const noLeadingZeros = (s) => String(s).replace(/^0+/, '');

/** True when a and b are the same length and differ in one character, or in two neighbours swapped. */
function oneSlipApart(a, b) {
  if (a.length !== b.length || a === b) return false;
  const diff = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
  if (diff.length === 1) return true;
  return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
}

/**
 * Known jobs a typed job number that is NOT in the library probably meant, best first:
 * 'zeros' (the same number with leading zeros added or dropped, or spaces/case: "00002238", "22 38"),
 * 'slip' (one character off or two swapped: "2283" for "2238") and 'part' (the new part name already
 * belongs to that job). The general 0000 job is never suggested.
 * @returns {{job: object, why: 'zeros'|'slip'|'part'}[]}
 */
export function similarJobs(jobs, typed, partName = '', skip = '0000') {
  const jn = normalizeJobNumber(typed || '');
  if (!jn || jobs.get(jn)) return [];
  const out = [];
  const seen = new Set();
  const add = (job, why) => { if (!seen.has(job.jobNumber)) { seen.add(job.jobNumber); out.push({ job, why }); } };
  const list = [...jobs.values()].filter((j) => j && j.jobNumber && j.jobNumber !== skip);
  const bare = noLeadingZeros(squash(jn));
  for (const j of list) if (bare && noLeadingZeros(squash(j.jobNumber)) === bare) add(j, 'zeros');
  for (const j of list) if (oneSlipApart(squash(jn), squash(j.jobNumber))) add(j, 'slip');
  const part = String(partName || '').trim().toLowerCase();
  if (part) for (const j of list) if (String(j.partName || '').trim().toLowerCase() === part) add(j, 'part');
  return out;
}

/**
 * What a job number typed for a Task List item means. Blank is 0000 (General / odd jobs). A number not
 * in the library is new (it needs a part name and a confirm before it is added for everyone), unless it
 * is a known job with leading zeros added or dropped ('zeros' is set): then the dialog asks "Did you mean
 * …?" first. similar lists every likely known job (see similarJobs).
 */
export function itemJobInfo(jobs, typed, partName = '') {
  const jn = normalizeJobNumber(typed || '') || GENERAL_JOB;
  const known = jobs.get(jn) || null;
  const isNew = jn !== GENERAL_JOB && !known;
  const similar = isNew ? similarJobs(jobs, jn, partName, GENERAL_JOB) : [];
  const zeros = similar.find((x) => x.why === 'zeros') || null;
  return { jn, known, isNew, similar, zeros: zeros && zeros.job };
}

/** Setups (1.6.0) are kept per kind of machine: 'cmm' for the CMM, 'atos' for both Atos scanners. */
export const setupsGroup = (machine) => (machine === 'CMM' ? 'cmm' : machine === 'Atos Q' || machine === 'Atos C' ? 'atos' : null);

/** The machines of a kind ('cmm' | 'atos'), and its name on the board. */
export const KIND_MACHINES = { atos: ['Atos Q', 'Atos C'], cmm: ['CMM'] };
export const KIND_LABEL = { atos: 'Atos', cmm: 'CMM' };

/**
 * The kind of machine a task has to go to, or null when any will do. Setups belong to one kind (1.6.0); in Unassigned,
 * where there is no machine to tell it from, the task carries it as machineKind (1.8.0).
 */
export function kindOf(task) {
  if (!task) return null;
  if (task.machine === UNASSIGNED) return KIND_MACHINES[task.machineKind] ? task.machineKind : null;
  return Array.isArray(task.setups) && task.setups.length ? setupsGroup(task.machine) : null;
}

/** The machines a task may go to. */
export const machinesFor = (task) => KIND_MACHINES[kindOf(task)] || MACHINES;

/** A job's setups for a machine ([] when it has none): [{id, name, minPerPart, setupMin}]. */
export function jobSetups(job, machine) {
  const g = setupsGroup(machine);
  return g && job && job.setups && Array.isArray(job.setups[g]) ? job.setups[g] : [];
}

const listed = (job, g) => (job && job.setups && Array.isArray(job.setups[g]) ? job.setups[g] : []);

/** True when a job lists setups for at least one kind of machine (1.6.0). */
export const jobHasSetups = (job) => Object.keys(KIND_MACHINES).some((g) => listed(job, g).length > 0);

/**
 * The Unassigned cards for a job with setups (app.addRequest's `cards`), one per kind of machine that lists any, with
 * every setup on it: what a clean tag photo makes (1.9.0). [] for a job without setups.
 */
export const setupCards = (job) => Object.keys(KIND_MACHINES).filter((g) => listed(job, g).length)
  .map((g) => ({ machine: UNASSIGNED, kind: g, setups: listed(job, g).map((x) => x.id) }));

/**
 * The setups a card can have (1.9.0): its job's, in the job's order, then any of its own the job no longer lists. One
 * already on the card keeps the times it was added with.
 */
export function setupChoices(task, job) {
  const own = task.setups || [];
  const all = listed(job, kindOf(task));
  return [...all.map((x) => own.find((o) => o.id === x.id) || x), ...own.filter((o) => !all.some((x) => x.id === o.id))];
}
