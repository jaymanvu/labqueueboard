// Repeating Task List items: every N days/weeks/months, counted from completion or from the due date.
const pad = (n) => String(n).padStart(2, '0');
const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };
const fmt = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Add an interval to a 'YYYY-MM-DD' date; months clamp to the month's last day (Jan 31 + 1 month = Feb 28). */
export function addInterval(iso, every, unit) {
  const { y, m, d } = parse(iso);
  if (unit === 'months') {
    const total = (m - 1) + every;
    const ny = y + Math.floor(total / 12);
    const nm = (total % 12) + 1;
    return fmt({ y: ny, m: nm, d: Math.min(d, daysIn(ny, nm)) });
  }
  const days = unit === 'weeks' ? every * 7 : every;
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return fmt({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/**
 * Due date of the next item when one is finished on completedIso. 'completion': N after that day.
 * 'due': N after this item's due date (no due date: from completion). Missed repeats are not
 * back-filled: one next item, even if it is already overdue.
 */
export function nextOccurrence(task, completedIso) {
  const r = task.repeat;
  const every = Number(r.every);
  if (r.from !== 'due' || !task.dueDate) return addInterval(completedIso, every, r.unit);
  // Fixed schedule: the next slot after this item's due date that isn't already past the completion
  // (no back-filling). Months count from the series' first due date, so Jan 31 → Feb 28 → Mar 31.
  const anchor = r.unit === 'months' ? (r.anchor || task.dueDate) : task.dueDate;
  for (let k = 1; k < 2000; k += 1) {
    const slot = addInterval(anchor, every * k, r.unit);
    if (slot > task.dueDate && slot >= completedIso) return slot;
  }
  return addInterval(completedIso, every, r.unit);
}

export function repeatLabel(r) {
  if (!r) return '';
  const unit = r.every === 1 ? r.unit.replace(/s$/, '') : r.unit;
  return `every ${r.every === 1 ? '' : `${r.every} `}${unit}${r.from === 'due' ? ' (fixed schedule)' : ''}`;
}

/**
 * What is wrong with a repeat rule, as an error code, or null when it is fine (null = no repeat).
 * 'bad-every': not a whole number above 0; 'bad-repeat': unknown unit or mode;
 * 'repeat-needs-due': a fixed schedule counts from the due date, so it needs one.
 */
export function repeatProblem(repeat, dueDate) {
  if (!repeat) return null;
  const every = Number(repeat.every);
  if (!Number.isInteger(every) || every <= 0) return 'bad-every';
  if (!['days', 'weeks', 'months'].includes(repeat.unit) || !['completion', 'due'].includes(repeat.from)) return 'bad-repeat';
  if (repeat.from === 'due' && !dueDate) return 'repeat-needs-due';
  return null;
}

/** Plain-words message for a repeatProblem code. */
export const REPEAT_PROBLEM = {
  'bad-every': 'Repeat every must be a whole number.',
  'bad-repeat': 'Choose how often it repeats.',
  'repeat-needs-due': 'A fixed schedule counts from the due date: set a due date, or count from when it is completed.',
};

/** True when two repeat rules give the same schedule (the stored anchor is ignored). */
export function sameRepeat(a, b) {
  if (!a || !b) return !a && !b;
  return Number(a.every) === Number(b.every) && a.unit === b.unit && a.from === b.from;
}
