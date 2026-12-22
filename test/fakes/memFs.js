// An in-memory data folder with the same API as src/node/nodeFs.js, for browser tests.
export function createMemFs({ present = true } = {}) {
  const files = new Map(); // rel path -> {text, mtimeMs}
  let tick = Date.parse('2026-12-02T08:00:00Z');
  const state = { present };
  const missing = () => Object.assign(new Error('The data folder can\'t be reached'), { code: 'ROOT_MISSING' });
  const enoent = (rel) => Object.assign(new Error(`ENOENT: ${rel}`), { code: 'ENOENT' });
  const norm = (rel) => rel.replace(/^\.\//, '').replace(/\/+$/, '');
  const guard = () => { if (!state.present) throw missing(); };
  return {
    _files: files,
    setPresent(v) { state.present = v; },
    async ready() { guard(); },
    async readText(rel) { guard(); const f = files.get(norm(rel)); if (!f) throw enoent(rel); return f.text; },
    async writeText(rel, text) { guard(); tick += 1; files.set(norm(rel), { text: String(text), mtimeMs: tick }); },
    async rename(from, to) { guard(); const f = files.get(norm(from)); if (!f) throw enoent(from); files.delete(norm(from)); tick += 1; files.set(norm(to), { ...f, mtimeMs: tick }); },
    async list(rel) {
      guard();
      const dir = norm(rel);
      const out = new Map();
      for (const p of files.keys()) {
        if (!p.startsWith(`${dir}/`)) continue;
        const rest = p.slice(dir.length + 1).split('/');
        out.set(rest[0], { name: rest[0], isDir: rest.length > 1 });
      }
      return [...out.values()];
    },
    async readBase64(rel) { guard(); const f = files.get(norm(rel)); if (!f) throw enoent(rel); return f.b64 != null ? f.b64 : btoa(f.text); },
    /** Tests: put a binary file (a photo) in, as base64. */
    _putBase64(rel, b64, mtimeMs = tick) { files.set(norm(rel), { text: '', b64, mtimeMs, size: Math.round(b64.length * 0.75) }); },
    async writeBase64(rel, b64) { guard(); tick += 1; files.set(norm(rel), { text: '', b64: String(b64), mtimeMs: tick, size: Math.round(String(b64).length * 0.75) }); },
    async mkdirp() { guard(); },
    async removeDir() { guard(); },
    async remove(rel) { guard(); if (!files.delete(norm(rel))) throw enoent(rel); },
    async stat(rel) { guard(); const f = files.get(norm(rel)); return f ? { mtimeMs: f.mtimeMs, size: f.size ?? f.text.length } : null; },
    async exists(rel) { guard(); return files.has(norm(rel)); },
    async createExclusive(rel, text) { guard(); if (files.has(norm(rel))) return false; tick += 1; files.set(norm(rel), { text, mtimeMs: tick }); return true; },
  };
}
