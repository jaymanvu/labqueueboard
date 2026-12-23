// "Other" tasks (1.16.0): machine work that isn't a parts job, such as a gauge check or a one-off measurement. A task with
// `other: true` has a title and a typed time (estimateOverrideMin), an optional job number (0000 without one), and a
// number of its own, MSC-000001, in `mr`. Nothing is printed for it.
//
// For versions before 1.16.0 such a task also carries parts: 1, the reason Other with its title as the words, and
// excludeFromHistory, so they show it sensibly and leave it out of the job's estimates.
import { GENERAL_JOB } from './constants.js';

export const isOther = (t) => Boolean(t && t.other);
/** The job number to show; an Other task without a job has none. */
export const shownJob = (t) => (isOther(t) && (!t.jobNumber || t.jobNumber === GENERAL_JOB) ? null : t.jobNumber);

export const MSC_PREFIX = 'MSC-';
export const mscId = (n) => `${MSC_PREFIX}${String(n).padStart(6, '0')}`;
/** 'MSC-000012' → 12; anything else → 0. */
export const mscNumber = (id) => { const m = /^MSC-(\d{6,})$/.exec(id || ''); return m ? Number(m[1]) : 0; };

/** The next free number: one past the highest ever given (kept in settings/numbers) or still on a task or in History. */
export function nextMsc(state) {
  let top = Number(state.numbers && state.numbers.msc) || 0;
  for (const t of state.tasks) top = Math.max(top, mscNumber(t.mr));
  for (const r of state.history) top = Math.max(top, mscNumber(r.mr));
  return top + 1;
}

/**
 * Two PCs adding at the same moment can take the same number. The task added first keeps it; the others get new ones.
 * Every PC works out the same answer. Cards of one request share their number on purpose.
 * @returns {{id: string, mr: string}[]}
 */
export function mscClashes(state) {
  const by = new Map();
  for (const t of state.tasks) if (mscNumber(t.mr)) by.set(t.mr, [...(by.get(t.mr) || []), t]);
  const out = [];
  let next = nextMsc(state);
  for (const [, list] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) {
    list.sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? -1 : String(a.createdAt) > String(b.createdAt) ? 1 : a.id < b.id ? -1 : 1));
    const given = new Map([[list[0].requestId || list[0].id, null]]);
    for (const t of list.slice(1)) {
      const key = t.requestId || t.id;
      if (!given.has(key)) { given.set(key, mscId(next)); next += 1; }
      if (given.get(key)) out.push({ id: t.id, mr: given.get(key) });
    }
  }
  return out;
}
