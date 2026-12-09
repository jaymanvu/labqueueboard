// "Needed by" on machine tasks: whether the forecast finish is later than the date the work is needed by.
// One pure helper for every screen (board, TV, card panel, Calendar View).
import { fmtIsoDate } from './format.js';

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDayShort = (d) => `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;

/**
 * Whether a machine task will be ready by its Needed by date, from its forecast block.
 *  - null: no Needed by date, no forecast for it (finished, or not on a machine), or expected in time.
 *  - {state: 'late'}: the Needed by date has already passed and the task isn't done.
 *  - {state: 'risk'}: the expected finish is after the end of the Needed by day, the finish is past the
 *    forecast's 4 months while the date is inside them, or the machine is down with no back time.
 * Finishing on the Needed by day itself counts as in time.
 * @param {object} task  @param {object|null} block  forecast block (core/calendar.js forecast)
 * @param {{today: string, horizonEnd?: Date}} opts  today: 'YYYY-MM-DD'
 * @returns {null | {state: 'late'|'risk', neededBy: string, expected: Date|null, unknown: boolean, beyond: boolean}}
 */
export function neededByRisk(task, block, { today, horizonEnd = null }) {
  if (!task || !task.neededBy || !block) return null;
  const base = { neededBy: task.neededBy, expected: block.end || null, unknown: Boolean(block.unknown), beyond: Boolean(block.beyond) };
  if (task.neededBy < today) return { state: 'late', ...base };
  if (block.unknown) return { state: 'risk', ...base };
  if (block.beyond) {
    // Past the forecast: a risk only when the date is inside it (otherwise nothing can be said).
    return !horizonEnd || task.neededBy < fmtIsoDate(horizonEnd) ? { state: 'risk', ...base } : null;
  }
  const expected = block.end || block.start;
  if (!expected) return null;
  return fmtIsoDate(expected) > task.neededBy ? { state: 'risk', ...base, expected } : null;
}

/** Every machine task's risk in a forecast: Map id -> risk (only tasks that are late or at risk). */
export function risksIn(f, today) {
  const out = new Map();
  for (const fm of Object.values(f.machines)) {
    for (const b of fm.blocks) {
      const r = neededByRisk(b.task, b, { today, horizonEnd: f.end });
      if (r) out.set(b.id, r);
    }
  }
  return out;
}

/** The chip's word: "Late" or "At risk". */
export const riskLabel = (r) => (r && r.state === 'late' ? 'Late' : 'At risk');

/**
 * The longer words for the card panel: "expected Tue 8 Dec, needed Mon 7 Dec", "expected: unknown while
 * the machine is down, needed …", "expected after the next 4 months, needed …".
 */
export function riskText(r) {
  if (!r) return '';
  const needed = `needed ${fmtDayShort(dayOf(r.neededBy))}`;
  if (r.unknown) return `expected: unknown while the machine is down, ${needed}`;
  if (r.beyond) return `expected after the next 4 months, ${needed}`;
  if (!r.expected) return needed;
  return `expected ${fmtDayShort(r.expected)}, ${needed}`;
}
