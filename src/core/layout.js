// Each person's own layout (1.14.0): their buckets, grouping and sorting, what a row shows, "My day" and a color.
// Stored in layouts/{personId}. Only that person's own space (My tasks, the lead's My list) reads it: the board, the
// shared Task List, the TV and anyone looking at someone else's tasks always see the standard layout.
import { GENERAL_JOB } from './constants.js';

export const LAYOUT_COLORS = ['#1F5FD1', '#127A6B', '#B85207', '#7C3AED', '#C611A6', '#5B6472'];
export const GROUPS = [['std', 'Standard'], ['due', 'Due date'], ['job', 'Job'], ['reason', 'Reason']];
export const SORTS = [['std', 'Standard'], ['due', 'Due date'], ['job', 'Job number'], ['hand', 'By hand']];
export const SHOWS = [['reason', 'Reason'], ['linked', 'Linked job'], ['due', 'Due date'], ['notes', 'Notes']];
export const MAX_BUCKETS = 20;
export const NAME_MAX = 40;

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const pick = (v, list) => (list.some(([k]) => k === v) ? v : 'std');
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** A layout with every field filled in; no document (or a damaged one) is the standard layout. */
export function normalizeLayout(doc) {
  const d = isObj(doc) ? doc : {};
  const show = isObj(d.show) ? d.show : {};
  const all = Object.entries(isObj(d.buckets) ? d.buckets : {}).filter(([, b]) => isObj(b) && typeof b.name === 'string')
    .map(([id, b]) => ({ id, name: b.name, color: LAYOUT_COLORS.includes(b.color) ? b.color : LAYOUT_COLORS[0], pin: b.pin === true }));
  const order = strings(d.order);
  const at = (id) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  const buckets = all.sort((a, b) => at(a.id) - at(b.id) || (a.id < b.id ? -1 : 1));
  const ids = new Set(buckets.map((b) => b.id));
  return {
    group: pick(d.group, GROUPS), sort: pick(d.sort, SORTS),
    show: { reason: show.reason !== false, linked: show.linked !== false, due: show.due !== false, notes: show.notes === true },
    compact: d.compact === true, myDay: d.myDay === true,
    color: LAYOUT_COLORS.includes(d.color) ? d.color : null,
    buckets,
    tasks: Object.fromEntries(Object.entries(isObj(d.tasks) ? d.tasks : {}).filter(([, b]) => ids.has(b))),
    day: isObj(d.day) ? d.day : {},
    hand: strings(d.hand),
  };
}
export const STANDARD = normalizeLayout(null);
/** The part "Back to standard" puts back (buckets and their tasks stay). */
export const STANDARD_PREFS = { group: 'std', sort: 'std', show: { reason: true, linked: true, due: true, notes: false }, compact: false, myDay: false, color: null };
export const isStandard = (l) => l.group === 'std' && l.sort === 'std' && l.show.reason && l.show.linked && l.show.due && !l.show.notes && !l.compact && !l.myDay && !l.color;

/** The bucket ids after moving one to place `to` (0 = first). Pinned buckets keep their exact place; a pinned one doesn't move. */
export function moveBucket(buckets, id, to) {
  const ids = buckets.map((b) => b.id);
  const me = buckets.find((b) => b.id === id);
  if (!me || me.pin) return ids;
  const slots = buckets.flatMap((b, i) => (b.pin ? [] : [i]));
  const free = buckets.filter((b) => !b.pin && b.id !== id).map((b) => b.id);
  // The free place nearest to where it was put.
  let k = 0;
  slots.forEach((s, i) => { if (Math.abs(s - to) < Math.abs(slots[k] - to)) k = i; });
  free.splice(k, 0, id);
  const out = [...ids];
  slots.forEach((s, i) => { out[s] = free[i]; });
  return out;
}
/** Where Move up (-1) / Move down (+1) puts a bucket: past any pinned ones; null when there is nowhere to go. */
export function stepBucket(buckets, id, dir) {
  const at = buckets.findIndex((b) => b.id === id);
  if (at < 0 || buckets[at].pin) return null;
  for (let i = at + dir; i >= 0 && i < buckets.length; i += dir) if (!buckets[i].pin) return i;
  return null;
}

const jobKey = (t) => (t.jobNumber && t.jobNumber !== GENERAL_JOB ? t.jobNumber : null);
/** The person's tasks in the order they chose. dueOf: the date that counts for a task. 'std' keeps the order given. */
export function sortTasks(list, layout, taskOf = (x) => x) {
  const dueOf = (t) => t.dueDate || t.neededBy || '9999';
  const keyed = list.map((x, i) => ({ x, i, t: taskOf(x) }));
  const at = (id) => { const i = layout.hand.indexOf(id); return i < 0 ? Infinity : i; };
  const by = {
    std: () => 0,
    due: (a, b) => dueOf(a.t).localeCompare(dueOf(b.t)),
    job: (a, b) => { const p = jobKey(a.t); const q = jobKey(b.t); return !p || !q ? (p ? -1 : 0) + (q ? 1 : 0) : p.localeCompare(q, undefined, { numeric: true }); },
    hand: (a, b) => { const p = at(a.t.id); const q = at(b.t.id); return p === q ? 0 : p - q; },
  }[layout.sort];
  return keyed.sort((a, b) => by(a, b) || a.i - b.i).map((k) => k.x);
}

/**
 * The tasks in the groups the person chose: [{key, kind, value, list}], in a sensible order (dates: overdue, today, this
 * week, later, none; jobs by number; reasons by name; the ones without last). today: 'YYYY-MM-DD'.
 */
export function groupTasks(list, layout, today, { taskOf = (x) => x, reasonOf = (t) => t.reason } = {}) {
  const out = new Map();
  const add = (key, rank, value, x, name = '') => { if (!out.has(key)) out.set(key, { key, rank, name, kind: layout.group, value, list: [] }); out.get(key).list.push(x); };
  const [y, m, d] = today.split('-').map(Number);
  const wd = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const end = new Date(y, m - 1, d + 6 - wd);
  const sunday = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  for (const x of list) {
    const t = taskOf(x);
    if (layout.group === 'due') {
      const due = t.dueDate || t.neededBy || null;
      if (!due) add('none', 5, 'No date', x);
      else if (due < today) add('overdue', 1, 'Overdue', x);
      else if (due === today) add('today', 2, 'Due today', x);
      else if (due <= sunday) add('week', 3, 'Later this week', x);
      else add('later', 4, 'After this week', x);
    } else if (layout.group === 'job') {
      const jn = jobKey(t);
      add(jn || 'none', jn ? 1 : 2, jn, x, jn || '');
    } else {
      const r = reasonOf(t) || null;
      add(r ? `r:${r}` : 'none', r ? 1 : 2, r || 'No reason', x, r || '');
    }
  }
  return [...out.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The new "by hand" order: shown = every id as shown now; the one moved goes just before `beforeId`, else right after `afterId`. */
export function handOrder(shown, id, beforeId, afterId = null) {
  const out = shown.filter((x) => x !== id);
  const i = beforeId ? out.indexOf(beforeId) : afterId ? out.indexOf(afterId) + 1 : out.length;
  out.splice(i < 0 ? out.length : i, 0, id);
  return out;
}

/** What a save clears away: tasks that are no longer on the board, and My day marks from other days. */
export function staleEntries(doc, liveIds, today) {
  const d = isObj(doc) ? doc : {};
  const tasks = Object.fromEntries(Object.entries(d.tasks || {}).filter(([id, v]) => v && !liveIds.has(id)).map(([id]) => [id, null]));
  const day = Object.fromEntries(Object.entries(d.day || {}).filter(([, v]) => v && v !== today).map(([id]) => [id, null]));
  return { ...(Object.keys(tasks).length ? { tasks } : {}), ...(Object.keys(day).length ? { day } : {}) };
}
