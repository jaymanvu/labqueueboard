// The M: drive for the screen tests: the three calls src/node/jobFolders.js makes, over an in-memory tree. The real module
// runs on top of it (esbuild swaps node:fs/promises for this file, test/fakes/bundle.mjs).
const nodes = new Map([['M:/Engineering', 'dir']]); // path -> 'dir' | 'file'
export const drive = { nodes, away: false, busy: false };
const norm = (p) => String(p).replace(/[\\/]+/g, '/').replace(/\/$/, '');
const fail = (code) => Object.assign(new Error(code), { code });
const up = (p) => p.slice(0, p.lastIndexOf('/'));

export async function readdir(p) {
  const at = norm(p);
  if (drive.away || nodes.get(at) !== 'dir') throw fail('ENOENT');
  return [...nodes].filter(([k]) => up(k) === at).map(([k, v]) => ({ name: k.slice(at.length + 1), isDirectory: () => v === 'dir' }));
}
export async function mkdir(p) {
  const at = norm(p);
  if (nodes.has(at)) throw fail('EEXIST');
  if (nodes.get(up(at)) !== 'dir') throw fail('ENOENT');
  nodes.set(at, 'dir');
}
export async function rename(a, b) {
  const [from, to] = [norm(a), norm(b)];
  if (drive.busy) throw fail('EBUSY');
  if (nodes.has(to)) throw fail('EEXIST');
  for (const [k, v] of [...nodes]) if (k === from || k.startsWith(`${from}/`)) { nodes.delete(k); nodes.set(to + k.slice(from.length), v); }
}
/** For tests: a folder with everything above it, or a file in one. */
export function put(p, kind = 'dir') {
  const bits = norm(p).split('/');
  for (let i = 3; i <= bits.length; i += 1) { const k = bits.slice(0, i).join('/'); if (!nodes.has(k)) nodes.set(k, i === bits.length ? kind : 'dir'); }
}
