// Change files: every save on any PC is one small file that nobody else ever writes. The board is
// the snapshot plus every change not yet folded into it, applied in a fixed order, so every PC that
// has the same files computes the same board.
import { deepMerge, isPlainObject } from '../store.js';

/** Bump only for a change an older app would misread. */
export const FORMAT_VERSION = 1;

const clone = (v) => (v == null ? v : structuredClone(v));

/** Order: the share's own file time when known (fair across PC clocks), else the writer's clock; then id. */
export function changeTime(c) {
  return c.serverAt != null ? c.serverAt : Date.parse(c.at);
}
export function compareChanges(a, b) {
  const d = changeTime(a) - changeTime(b);
  if (d) return d;
  // Same time (shares often store file times to a second or two): fall back to the writer's clock,
  // then that PC's own save counter, so one PC's saves always apply in the order it made them. The PC is compared
  // before the counter: with only the id between PCs, saves in the same millisecond on two PCs could go in a circle
  // (8 before 9, 9 before another PC's, that one before 8) and a save be lost.
  const w = Date.parse(a.at) - Date.parse(b.at);
  if (w) return w;
  if (a.pc !== b.pc) return String(a.pc) < String(b.pc) ? -1 : 1;
  const q = (a.seq ?? -1) - (b.seq ?? -1);
  if (q) return q;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * A description save carries descBase (the descriptionRev it started from). If the task's
 * description moved on since then, the text being replaced is kept in descriptionConflicts, so
 * two people editing at once never silently lose a paragraph.
 */
export function withDescription(prev, data, change) {
  if (!isPlainObject(data) || !('description' in data)) return data;
  const { descBase, ...rest } = data;
  const curRev = prev ? prev.descriptionRev ?? null : null;
  const out = { ...rest, descriptionRev: change.id, descriptionBy: rest.descriptionBy ?? change.by ?? null, descriptionAt: change.at };
  if (descBase !== undefined && descBase !== curRev && prev && prev.description) {
    out.descriptionConflicts = [
      ...(prev.descriptionConflicts || []),
      { text: prev.description, by: prev.descriptionBy ?? null, at: prev.descriptionAt ?? null, rev: curRev },
    ];
  }
  return out;
}

function applyOp(docs, op, change) {
  const prev = docs[op.path];
  if (op.op === 'delete') { delete docs[op.path]; return; }
  const data = withDescription(prev, clone(op.data) || {}, change);
  if (op.op === 'set') docs[op.path] = data;
  // An update never creates a document: one deleted on another PC stays deleted, not a fragment.
  else if (op.op === 'update' && prev) docs[op.path] = deepMerge(prev, data);
}

/** Apply changes (any order given) on top of snapshot docs; returns a new docs object. */
export function applyChanges(snapshotDocs, changes) {
  const docs = clone(snapshotDocs || {});
  for (const c of [...changes].sort(compareChanges)) for (const op of c.ops || []) applyOp(docs, op, c);
  return docs;
}

/** File name for a change: sortable by the writer's clock, unique by pc + id. */
export function changeFileName(change) {
  return `${change.at.replace(/:/g, '-')}_${change.pc}_${change.id}.json`;
}
export function changeDir(change) {
  return `changes/${change.at.slice(0, 10)}`;
}
