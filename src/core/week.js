// 1.12.0: who is responsible for each machine this week, and the "Today" line on each machine's waiting list.
// Both only say something to the team: neither changes an estimate, the calendar, the order or who a job is given to.
//
// settings/owners: { turns: [person ids], start: 'YYYY-MM-DD' (a Monday), swaps: { 'YYYY-MM-DD': { machine: id | 'none' } } }
//   In the week of `start` the first person has the first machine, the second the second, and so on. Every Monday
//   everyone moves on one machine (Atos Q → Atos C → CMM → a week off, when there are more people than machines).
// settings/today: { machine: { above: [task ids], below: [task ids], at, by } }
import { MACHINES } from './constants.js';
import { fmtIsoDate } from './format.js';

export const NO_OWNER = 'none';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
const mod = (a, n) => ((a % n) + n) % n;

/** The Monday of a date's week (local calendar), 'YYYY-MM-DD'. */
export function mondayOf(date) {
  return fmtIsoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)));
}
const utcOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
/** A Monday n weeks later (or earlier); not moved by daylight saving. */
export const addWeeks = (iso, n) => new Date(utcOf(iso) + n * 7 * 86400000).toISOString().slice(0, 10);
/** 'YYYY-MM-DD' as a local Date (for fmtDay). */
export const localDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

export function normalizeOwners(doc) {
  const d = isObj(doc) ? doc : {};
  const swaps = {};
  for (const [week, byMachine] of Object.entries(isObj(d.swaps) ? d.swaps : {})) {
    if (!DATE.test(week) || !isObj(byMachine)) continue;
    const kept = Object.fromEntries(Object.entries(byMachine).filter(([m, id]) => MACHINES.includes(m) && typeof id === 'string' && id));
    if (Object.keys(kept).length) swaps[week] = kept;
  }
  return { turns: [...new Set(strings(d.turns))], start: typeof d.start === 'string' && DATE.test(d.start) ? d.start : null, swaps };
}

const activeIn = (people) => new Set((people || []).filter((p) => p.active !== false).map((p) => p.id));

/** The order people take turns in, starting with whoever's turn it is on the first machine in that week. */
export function turnsFrom(owners, people, week) {
  const active = activeIn(people);
  const turns = ((owners && owners.turns) || []).filter((id) => active.has(id));
  const n = turns.length;
  if (!n) return [];
  const weeks = owners.start ? Math.round((utcOf(week) - utcOf(owners.start)) / (7 * 86400000)) : 0;
  return turns.map((_, i) => turns[mod(i - weeks, n)]);
}

/** Who has each machine in a week: { machine: { id: person | null, swapped } }. */
export function ownersIn(owners, people, week) {
  const active = activeIn(people);
  const turns = turnsFrom(owners, people, week);
  const swaps = (owners && owners.swaps && owners.swaps[week]) || {};
  return Object.fromEntries(MACHINES.map((m, i) => {
    const turn = turns.length ? turns[i % turns.length] : null;
    const s = swaps[m];
    const swap = s === NO_OWNER ? null : active.has(s) ? s : undefined;
    return [m, swap === undefined || swap === turn ? { id: turn, turn, swapped: false } : { id: swap, turn, swapped: true }];
  }));
}

/**
 * The swaps to save when a week's machine is given to someone: {machine: id | 'none' | null}, null = as the rotation says.
 * Someone who has another machine that week trades places, so nobody ends up with two (with fewer people than machines
 * someone always has two, so nothing is traded).
 */
export function swapPatch(owners, people, week, machine, personId) {
  const now = ownersIn(owners, people, week);
  const want = { [machine]: personId || null };
  const other = personId && MACHINES.find((m) => m !== machine && now[m].id === personId);
  if (other && turnsFrom(owners, people, week).length >= MACHINES.length) want[other] = now[machine].id;
  return Object.fromEntries(Object.entries(want).map(([m, id]) => [m, id === now[m].turn ? null : id || NO_OWNER]));
}

// ---- the Today line ----

export function normalizeToday(doc) {
  const out = {};
  for (const m of MACHINES) {
    const l = isObj(doc) ? doc[m] : null;
    if (isObj(l) && typeof l.at === 'string') out[m] = { above: strings(l.above), below: strings(l.below), at: l.at, by: l.by || null };
  }
  return out;
}

/**
 * How many of the waiting jobs (ids in order) are above the line. The line remembers which jobs were above and below it
 * when it was set, so it stays under the ones that are left as jobs finish, start or are added: it goes where the fewest
 * jobs are on the wrong side. On a tie it goes right under a job it was set under; with none left, to the top.
 */
export function linePlace(line, ids) {
  const above = new Set(line.above);
  const below = new Set(line.below);
  let wrong = ids.filter((id) => above.has(id)).length;
  let best = { at: 0, wrong, under: false };
  ids.forEach((id, i) => {
    if (above.has(id)) wrong -= 1;
    if (below.has(id)) wrong += 1;
    const under = above.has(id);
    if (wrong < best.wrong || (wrong === best.wrong && under && !best.under)) best = { at: i + 1, wrong, under };
  });
  return best.at;
}

/**
 * After a job was moved by hand: the line with that job on the side it was put, or null when nothing has to be saved.
 * The other jobs keep their sides. side: 'above' | 'below' when it was dropped right at the line; otherwise a job that
 * lands right at the line stays on the side it was on (a new one goes below).
 */
export function lineAfterMove(line, ids, id, side = null) {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const place = linePlace(line, ids.filter((x) => x !== id));
  const want = i < place ? 'above' : i > place ? 'below' : side || (line.above.includes(id) ? 'above' : 'below');
  const at = place + (want === 'above' ? 1 : 0);
  // Already there, and remembered on that side (else it would jump back over as the other jobs finish).
  if (linePlace(line, ids) === at && line[want].includes(id)) return null;
  return { ...line, above: ids.slice(0, at), below: ids.slice(at) };
}
