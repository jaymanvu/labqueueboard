// Tag photos inbox: photos of filled-in MR tags dropped into <data folder>/inbox/ are read and become requests.
// Runs on an admin PC that has a Claude API key (Settings → Tag photo reading), one PC at a time (lease
// locks/photo-inbox). For each photo: decode it on this PC (QR code → exact MR number, and a scaled-down JPEG), ask
// Claude to read the handwriting, move the photo to photos/, then save the reading (app.saveTagReading). A photo that
// can't be read stays in the inbox and is tried again later (1, 5, 15, 60 minutes); one the app can't open is left
// there and named in the Tag photos window.
import { PHOTO_EXT, OTHER_IMAGE_EXT } from '../core/mrRequests.js';

const RETRY_MIN = [1, 5, 15, 60];
const MAX_BYTES = 30 * 1024 * 1024;
const mimeOf = (name) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg');
const safeName = (name) => name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

/**
 * deps: app, fs (data folder: list, readBase64, rename, stat, mkdirp), readTag({image, mediaType}) -> {ok, reading} |
 * {ok:false, code, message}, decode(base64, mime) -> {qr: 'MR-000123'|null, jpeg: base64} (throws when the image can't
 * be opened), lease() -> boolean, now() -> Date.
 */
export function createPhotoImport({ app, fs, readTag, decode, lease, now = () => new Date() }) {
  const tries = new Map(); // file name -> {n, next (ms), message}
  const unopenable = new Set();
  let status = { waiting: 0, others: [], failing: [], stopped: null, lastRun: null, read: 0 };
  let running = null;

  async function list() {
    let entries = [];
    try { entries = await fs.list('inbox'); } catch (e) { if (e && e.code === 'ENOENT') return { photos: [], others: [] }; throw e; }
    const files = entries.filter((f) => !f.isDir).map((f) => f.name).filter((n) => !n.startsWith('.')).sort();
    return { photos: files.filter((n) => PHOTO_EXT.test(n)), others: files.filter((n) => OTHER_IMAGE_EXT.test(n)) };
  }

  async function one(name) {
    const rel = `inbox/${name}`;
    const st = await fs.stat(rel);
    if (!st) return 'gone';
    if (st.size > MAX_BYTES) { unopenable.add(name); return 'too-big'; }
    // A photo still being copied in (its time changed in the last few seconds) waits for the next run.
    if (st.mtimeMs && now().getTime() - st.mtimeMs < 5000) return 'busy';
    let dec;
    try { dec = await decode(await fs.readBase64(rel), mimeOf(name)); } catch { unopenable.add(name); return 'unopenable'; }
    const r = await readTag({ image: dec.jpeg, mediaType: 'image/jpeg' });
    if (!r || !r.ok) return { fail: r || { code: 'api', message: 'No answer' } };
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const dest = `photos/${stamp}-${safeName(name)}`;
    await fs.mkdirp('photos');
    await fs.rename(rel, dest);
    try {
      await app.saveTagReading({ qr: dec.qr, photo: dest, reading: r.reading });
    } catch (e) {
      await fs.rename(dest, rel).catch(() => {}); // nothing saved: the photo goes back to wait for the next run
      throw e;
    }
    return 'read';
  }

  /** One pass over the inbox. Returns the status the Tag photos window shows. */
  async function runOnce({ force = false } = {}) {
    if (running) return running;
    running = (async () => {
      const t = now().getTime();
      if (!(await lease())) return status;
      const { photos, others } = await list();
      for (const n of [...tries.keys()]) if (!photos.includes(n)) tries.delete(n);
      for (const n of [...unopenable]) if (!photos.includes(n)) unopenable.delete(n);
      let read = 0;
      let stopped = null;
      for (const name of photos) {
        if (unopenable.has(name)) continue;
        const tr = tries.get(name);
        if (tr && tr.next > t && !force) continue;
        const res = await one(name);
        if (res === 'read') { read += 1; tries.delete(name); continue; }
        if (res && res.fail) {
          // A refused key stops the run: every photo would fail the same way.
          if (res.fail.code === 'auth' || res.fail.code === 'no-key') { stopped = res.fail; break; }
          const n = (tr ? tr.n : 0) + 1;
          tries.set(name, { n, next: t + RETRY_MIN[Math.min(n, RETRY_MIN.length) - 1] * 60000, message: res.fail.message, code: res.fail.code });
        }
      }
      const left = (await list()).photos;
      status = {
        waiting: left.length,
        others: [...others, ...left.filter((n) => unopenable.has(n))],
        failing: [...tries.entries()].map(([name, x]) => ({ name, tries: x.n, message: x.message })),
        stopped, lastRun: new Date(t).toISOString(), read: status.read + read,
      };
      return status;
    })();
    try { return await running; } finally { running = null; }
  }

  return { runOnce, get status() { return status; } };
}
