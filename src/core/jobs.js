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
