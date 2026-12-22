// Opens a tag photo on this PC: finds every MR tag's QR code in it (the exact MR numbers), cuts a straightened
// close-up of each tag around its QR code, and makes the scaled-down JPEG of the whole photo that goes to Claude
// with them (long side 1568 px, the size Claude reads images at). Phone photos are turned the right way up first.
//
// Close-ups: the QR code sits at a fixed place on the printed tag (src/core/mrTags.js, TAG_CSS), so its four corners
// give the tag's position, size and turn. The code area (21 modules, without the quiet zone) is 16.8 mm wide and its
// top-left corner is 73.85 mm from the tag's left edge and 5.35 mm from its top.
import jsQR from 'jsqr';
import { kindOfNumber, tagNumber } from '../core/mrTags.js';

const SEND_EDGE = 1568;
const MAX_TAGS = 12;
export const QR_MM = 16.8;
export const QR_AT = { x: 73.85, y: 5.35 };
export const TAG_MM = { w: 100, h: 80 };
const CROP_MARGIN = 5; // mm around the tag
const CROP_PX_PER_MM = 12; // 110 × 90 mm → 1320 × 1080 px

function toBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function draw(bmp, edge, { enlarge = false } = {}) {
  const k = Math.min(enlarge ? 2.5 : 1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return { c, x, k };
}

/** The tag number in a QR code's text, or null when it isn't one of ours. */
export function mrFromQr(text) {
  if (!/^\s*(MR|PRD)-\d{6}\s*$/i.test(String(text || ''))) return null;
  return tagNumber(text);
}

/**
 * Every MR QR code on one canvas. The QR reader finds one code per picture and gets lost when several are in view, so
 * the canvas is searched whole and then in overlapping tiles (halves, thirds, quarters): most tiles hold one code.
 * Corners are given in the photo's own pixels.
 */
function findAll(c, x, k) {
  const found = new Map();
  const W = c.width;
  const H = c.height;
  for (const frac of [1, 0.5, 0.34, 0.25]) {
    const w = Math.round(W * frac);
    const h = Math.round(H * frac);
    const sx = frac === 1 ? W : Math.max(1, Math.round(w / 2));
    const sy = frac === 1 ? H : Math.max(1, Math.round(h / 2));
    for (let y0 = 0; y0 + h <= H + 1; y0 += sy) {
      for (let x0 = 0; x0 + w <= W + 1; x0 += sx) {
        const img = x.getImageData(x0, y0, Math.min(w, W - x0), Math.min(h, H - y0));
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        const mr = hit && mrFromQr(hit.data);
        if (!mr || found.has(mr)) continue;
        const L = hit.location;
        const back = (p) => ({ x: (p.x + x0) / k, y: (p.y + y0) / k });
        found.set(mr, { mr, corners: { tl: back(L.topLeftCorner), tr: back(L.topRightCorner), bl: back(L.bottomLeftCorner), br: back(L.bottomRightCorner) } });
        if (found.size >= MAX_TAGS) return [...found.values()];
      }
    }
  }
  return [...found.values()];
}

/**
 * Where a tag is, from its QR code's corners: the tag's top-left corner and its millimetre axes in photo pixels.
 * u points along the tag's top edge, v down its left edge (both one millimetre long).
 */
export function tagFrame(corners) {
  const u = { x: (corners.tr.x - corners.tl.x) / QR_MM, y: (corners.tr.y - corners.tl.y) / QR_MM };
  const v = { x: (corners.bl.x - corners.tl.x) / QR_MM, y: (corners.bl.y - corners.tl.y) / QR_MM };
  const o = { x: corners.tl.x - QR_AT.x * u.x - QR_AT.y * v.x, y: corners.tl.y - QR_AT.x * u.y - QR_AT.y * v.y };
  return { o, u, v };
}

/** A straightened close-up of one tag (with a margin), as a JPEG. */
function crop(bmp, corners) {
  const { o, u, v } = tagFrame(corners);
  const m = CROP_MARGIN;
  const s = CROP_PX_PER_MM;
  const c = document.createElement('canvas');
  c.width = Math.round((TAG_MM.w + 2 * m) * s);
  c.height = Math.round((TAG_MM.h + 2 * m) * s);
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  // Photo point = t + A·(output point), with A = [u/s v/s] and t the crop's top-left corner; draw with A's inverse.
  const t = { x: o.x - m * u.x - m * v.x, y: o.y - m * u.y - m * v.y };
  const a = u.x / s; const b = u.y / s; const cc = v.x / s; const d = v.y / s;
  const det = a * d - b * cc;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const ia = d / det; const ib = -b / det; const ic = -cc / det; const id = a / det;
  x.setTransform(ia, ib, ic, id, -(ia * t.x + ic * t.y), -(ib * t.x + id * t.y));
  x.drawImage(bmp, 0, 0);
  return c.toDataURL('image/jpeg', 0.88).split(',')[1];
}

/** How far around a production sticker the tag it is on can reach (mm): it can be stuck anywhere on the tag. */
const AROUND_MM = { x: 220, y: 130 };

/** The area around a production sticker, as a JPEG: upright as in the photo, since the sticker may be on crooked. */
function around(bmp, corners) {
  const { tl, tr, bl, br } = corners;
  const mm = (Math.hypot(tr.x - tl.x, tr.y - tl.y) + Math.hypot(bl.x - tl.x, bl.y - tl.y)) / 2 / QR_MM;
  if (!Number.isFinite(mm) || mm <= 0) return null;
  const cx = (tl.x + tr.x + bl.x + br.x) / 4;
  const cy = (tl.y + tr.y + bl.y + br.y) / 4;
  // A photo taken sideways has the tag's long side running up it: allow for that in both directions.
  const upright = Math.abs(tr.x - tl.x) >= Math.abs(tr.y - tl.y);
  const rx = (upright ? AROUND_MM.x : AROUND_MM.y) * mm;
  const ry = (upright ? AROUND_MM.y : AROUND_MM.x) * mm;
  const x0 = Math.max(0, cx - rx);
  const y0 = Math.max(0, cy - ry);
  const w = Math.min(bmp.width, cx + rx) - x0;
  const h = Math.min(bmp.height, cy + ry) - y0;
  const k = Math.min(1, SEND_EDGE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(bmp, x0, y0, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88).split(',')[1];
}

/**
 * {qrs: [{mr, corners, crop}], qr (the first, or null), jpeg (base64 of the whole photo), width, height};
 * throws when the image can't be opened (HEIC, a broken file).
 */
export async function decodePhoto(b64, mime = 'image/jpeg') {
  const bmp = await createImageBitmap(toBlob(b64, mime), { imageOrientation: 'from-image' });
  try {
    const long = Math.max(bmp.width, bmp.height);
    // A size where a QR module is a few pixels: tags small in the picture need more of the photo's own detail.
    // A small photo is enlarged first (QR modules of 2-3 pixels are often missed).
    const { c, x, k } = draw(bmp, 2400, { enlarge: true });
    let qrs = findAll(c, x, k);
    qrs = qrs.slice(0, MAX_TAGS).map((q) => ({ ...q, crop: kindOfNumber(q.mr) === 'prd' ? around(bmp, q.corners) : crop(bmp, q.corners) }));
    const whole = draw(bmp, SEND_EDGE).c;
    const jpeg = whole.toDataURL('image/jpeg', 0.85).split(',')[1];
    return { qrs, qr: qrs.length ? qrs[0].mr : null, jpeg, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}
