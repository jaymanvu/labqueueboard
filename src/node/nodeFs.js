// File access for the data folder (runs in Electron's main process and in Node tests).
// Every path is relative to the chosen data folder; anything that would leave it is refused.
import { promises as fsp } from 'node:fs';
import path from 'node:path';

const rootError = (root) => Object.assign(new Error(`The data folder can't be reached: ${root}`), { code: 'ROOT_MISSING' });

export function createNodeFs(root) {
  return createNodeFsWith(path, root);
}

/** The same, with the path module passed in (tests use path.win32 for drive and share roots). */
export function createNodeFsWith(path, root) {
  const base = path.resolve(root);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep; // 'L:\' and '\\srv\share\' already end in one
  const resolve = (rel) => {
    const full = path.resolve(base, rel);
    if (full !== base && !full.startsWith(prefix)) throw new Error(`Path is outside the data folder: ${rel}`);
    return full;
  };
  async function ensureRoot() {
    try {
      const st = await fsp.stat(base);
      if (!st.isDirectory()) throw rootError(base);
    } catch (e) {
      if (e.code === 'ROOT_MISSING') throw e;
      throw rootError(base);
    }
  }
  const withParent = async (full) => fsp.mkdir(path.dirname(full), { recursive: true });

  return {
    root: base,
    async ready() { await ensureRoot(); },
    async readText(rel) { const f = resolve(rel); await ensureRoot(); return fsp.readFile(f, 'utf8'); },
    async writeText(rel, text) { const f = resolve(rel); await ensureRoot(); await withParent(f); await fsp.writeFile(f, text, 'utf8'); },
    async rename(from, to) {
      const a = resolve(from); const b = resolve(to);
      await ensureRoot(); await withParent(b); await fsp.rename(a, b);
    },
    async list(rel) {
      const f = resolve(rel); await ensureRoot();
      try {
        return (await fsp.readdir(f, { withFileTypes: true })).map((d) => ({ name: d.name, isDir: d.isDirectory() }));
      } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    },
    /** A file as base64 (tag photos), up to 30 MB. */
    async readBase64(rel) {
      const f = resolve(rel); await ensureRoot();
      const st = await fsp.stat(f);
      if (st.size > 30 * 1024 * 1024) throw Object.assign(new Error('File too large'), { code: 'EFBIG' });
      return (await fsp.readFile(f)).toString('base64');
    },
    /** Write a binary file (a tag photo or its close-up) from base64, up to 40 MB. */
    async writeBase64(rel, b64) {
      const f = resolve(rel); await ensureRoot();
      const buf = Buffer.from(String(b64), 'base64');
      if (buf.length > 40 * 1024 * 1024) throw Object.assign(new Error('File too large'), { code: 'EFBIG' });
      await withParent(f); await fsp.writeFile(f, buf);
    },
    async mkdirp(rel) { const f = resolve(rel); await ensureRoot(); await fsp.mkdir(f, { recursive: true }); },
    async remove(rel) { const f = resolve(rel); await ensureRoot(); await fsp.rm(f, { force: false }); },
    /** Remove an empty folder (fails if anything is still in it). */
    async removeDir(rel) { const f = resolve(rel); if (f === base) throw new Error('Refusing to remove the data folder'); await ensureRoot(); await fsp.rmdir(f); },
    async stat(rel) {
      const f = resolve(rel); await ensureRoot();
      try { const st = await fsp.stat(f); return { mtimeMs: st.mtimeMs, size: st.size }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async exists(rel) { const f = resolve(rel); await ensureRoot(); try { await fsp.access(f); return true; } catch { return false; } },
    /** Create a file only if it doesn't exist yet. Returns false when it already exists. */
    async createExclusive(rel, text) {
      const f = resolve(rel); await ensureRoot(); await withParent(f);
      let h;
      try { h = await fsp.open(f, 'wx'); } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
      try { await h.writeFile(text, 'utf8'); } finally { await h.close(); }
      return true;
    },
  };
}
