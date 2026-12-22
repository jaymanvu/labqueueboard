// Tag photos inbox: photos of filled-in MR tags dropped into <data folder>/inbox/ are read and become requests.
// Runs on an admin PC that has a Claude API key (Settings → Tag photo reading), one PC at a time (lease
// locks/photo-inbox). For each photo: decode it on this PC (QR code → exact MR number, and a scaled-down JPEG), ask
// Claude to read the handwriting, move the photo to photos/, then save the reading (app.saveTagReading). A photo that
// can't be read stays in the inbox and is tried again later (1, 5, 15, 60 minutes); one the app can't open is left
// there and named in the Tag photos window.
import { PHOTO_EXT, OTHER_IMAGE_EXT } from '../core/mrRequests.js';
import { kindOfNumber, tagNumber } from '../core/mrTags.js';

const RETRY_MIN = [1, 5, 15, 60];

/**
 * One saveTagReading per tag in the photo. A tag Claude read is matched to a QR code by the printed number it read;
 * when exactly one tag and one QR code are left unmatched they are paired, marked for a person to check. A QR code
 * with no reading still becomes a request (to check), so no tag in the photo is lost; a photo with no tag and no QR
 * code becomes one "not a tag" request.
 */
export function pairTags(reading, qrs) {
  // Measurement request tags and production tags together, each saying which kind it is.
  const listed = (key, kind) => (reading && Array.isArray(reading[key]) ? reading[key] : []).filter((x) => x && typeof x === 'object').map((x) => ({ ...x, kind }));
  const tags = [...listed('tags', 'mr'), ...listed('productionTags', 'prd')];
  const photoNote = reading && reading.note ? String(reading.note) : '';
  const left = new Set(qrs.map((q) => q.mr));
  const num = (s, kind) => { const m = /(?:\b(?:mr|prd)[\s-]*)?\d{1,6}\s*$/i.exec(String(s || '')); return m ? tagNumber(m[0], kind) : null; };
  const out = tags.map((tg) => {
    const n = num(tg.mrNumber, tg.kind);
    const qr = n && left.has(n) ? n : null;
    if (qr) left.delete(qr);
    return { tag: tg, qr };
  });
  const lone = out.filter((o) => !o.qr);
  if (lone.length === 1 && left.size === 1 && kindOfNumber([...left][0]) === lone[0].tag.kind) { lone[0].qr = [...left][0]; lone[0].paired = true; left.clear(); }
  const many = tags.length + left.size > 1;
  const res = out.map(({ tag, qr, paired }) => ({
    qr, mrFrom: paired ? 'paired' : undefined, where: tag.where ? String(tag.where) : null, tagsInPhoto: many ? tags.length + left.size : 1,
    reading: { ...tag, note: [tag.note, paired ? `Its number comes from the only QR code left in the photo (${qr}); Claude read ${tag.mrNumber || 'no number'}.` : '', many ? photoNote : ''].filter(Boolean).join(' ') || null },
  }));
  for (const mr of left) {
    res.push({ qr: mr, where: null, tagsInPhoto: tags.length + left.size, reading: { note: `The app found this tag's QR code (${mr}), but Claude didn't read the tag. Check the photo.${photoNote ? ` ${photoNote}` : ''}`, unsure: kindOfNumber(mr) === 'prd' ? ['jobNumber', 'checkType'] : ['jobNumber', 'parts', 'reason'] } });
  }
  if (!res.length) res.push({ qr: null, where: null, tagsInPhoto: 0, reading: { notTag: true, note: photoNote || null } });
  return res;
}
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
    // One the app wrote itself (lqb-…, renamed into place when complete) doesn't have to.
    if (!name.startsWith('lqb-') && st.mtimeMs && now().getTime() - st.mtimeMs < 5000) return 'busy';
    let dec;
    try { dec = await decode(await fs.readBase64(rel), mimeOf(name)); } catch { unopenable.add(name); return 'unopenable'; }
    const qrs = dec.qrs || (dec.qr ? [{ mr: dec.qr }] : []);
    const r = await readTag({ image: dec.jpeg, mediaType: 'image/jpeg', crops: qrs.filter((q) => q.crop).map((q) => ({ mr: q.mr, jpeg: q.crop })) });
    if (!r || !r.ok) return { fail: r || { code: 'api', message: 'No answer' } };
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const dest = `photos/${stamp}-${safeName(name)}`;
    await fs.mkdirp('photos');
    await fs.rename(rel, dest);
    // Each tag is saved on its own, so one that fails doesn't stop the others. If none could be saved (the data folder
    // went away), the photo goes back to the inbox to be read again.
    let saved = 0;
    let failed = null;
    const many = qrs.length > 1;
    for (const one of pairTags(r.reading, qrs)) {
      // With several tags in the photo, each tag's straightened close-up is kept beside it, to check that tag by.
      const q = many && one.qr && qrs.find((x) => x.mr === one.qr && x.crop);
      let crop = null;
      if (q && fs.writeBase64) {
        crop = `${dest.replace(/\.[^./]+$/, '')}-${one.qr}.jpg`;
        try { await fs.writeBase64(crop, q.crop); } catch { crop = null; }
      }
      try { await app.saveTagReading({ ...one, photo: dest, crop }); saved += 1; } catch (e) { failed = failed || e; }
    }
    if (failed && !saved) { await fs.rename(dest, rel).catch(() => {}); throw failed; }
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
