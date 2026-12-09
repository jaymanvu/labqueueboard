// Quick search: matching and ranking, kept apart from the screens so it can be tested on its own.

/** Lower case, trimmed, runs of spaces made one. */
const norm = (s) => String(s ?? '').toLowerCase().trim().replace(/\s+/g, ' ');

/** A job number without leading zeros ("02238" -> "2238", "0000" -> "0"); other text as it is. */
const noZeros = (s) => s.replace(/^0+(?=\d)/, '');

/** The ways a job number may be written for comparison: as typed and without leading zeros. */
const jobForms = (s) => { const n = norm(s); return n ? [...new Set([n, noZeros(n)])] : []; };

const startsWord = (text, q) => text.startsWith(q) || text.includes(` ${q}`) || text.includes(`-${q}`) || text.includes(`/${q}`) || text.includes(`\\${q}`);

/**
 * How well one entry matches the query; lower is better, null for no match.
 *   0  the job number is exactly the query ("2238", also "02238" for 2238 and the other way round)
 *   1  the job number starts with the query
 *   2  another field (part name, title, person...) starts with it, or a word in one does
 *   3  the query is somewhere in the job number or a field
 *   4  every word of a query of several words is somewhere ("gear alex")
 * @param {string} query
 * @param {{job?: string|null, texts?: (string|null|undefined)[]}} entry
 */
export function matchRank(query, { job = null, texts = [] }) {
  const q = norm(query);
  if (!q) return null;
  const qs = jobForms(q);
  const js = job ? jobForms(job) : [];
  if (js.some((j) => qs.includes(j))) return 0;
  if (js.some((j) => qs.some((x) => j.startsWith(x)))) return 1;
  const fields = texts.map(norm).filter(Boolean);
  if (fields.some((f) => startsWord(f, q))) return 2;
  if (js.some((j) => qs.some((x) => j.includes(x))) || fields.some((f) => f.includes(q))) return 3;
  const words = q.split(' ');
  if (words.length > 1) {
    const all = [...js, ...fields].join(' \u0001 ');
    if (words.every((w) => all.includes(w) || (/^\d+$/.test(w) && js.some((j) => j === noZeros(w) || j.startsWith(noZeros(w)))))) return 4;
  }
  return null;
}

/**
 * The entries matching the query, best first (by matchRank; equal ranks by `tie` when given, e.g. running
 * work before waiting work, and otherwise in the order given).
 * @template T
 * @param {string} query
 * @param {T[]} entries
 * @param {(entry: T) => {job?: string|null, texts?: string[]}} fieldsOf
 * @param {((a: T, b: T) => number) | null} tie
 * @returns {{entry: T, rank: number}[]}
 */
export function quickSearch(query, entries, fieldsOf = (e) => e, tie = null) {
  const out = [];
  entries.forEach((entry, i) => {
    const rank = matchRank(query, fieldsOf(entry));
    if (rank !== null) out.push({ entry, rank, i });
  });
  return out.sort((a, b) => a.rank - b.rank || (tie ? tie(a.entry, b.entry) : 0) || a.i - b.i).map(({ entry, rank }) => ({ entry, rank }));
}

/** In progress, Paused, urgent Waiting, Waiting: the order a queue is worked in. */
const statusGroup = (t) => (t.status === 'in_progress' ? 0 : t.status === 'paused' ? 1 : t.urgent ? 2 : 3);

/**
 * For results of equal rank on the board: running work first, then paused, urgent waiting, waiting, and
 * within those by place in line, so the job's live card is never hidden under "and N more".
 * @param {(t: object) => number} placeOf  the task's index in its machine's queue
 */
export const boardTie = (placeOf) => (a, b) => statusGroup(a) - statusGroup(b) || placeOf(a) - placeOf(b);
