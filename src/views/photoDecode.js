// Opens a tag photo on this PC: reads its QR code (the exact MR number) and makes the scaled-down JPEG that goes to
// Claude (long side 1568 px, the size Claude reads images at). Phone photos are turned the right way up first.
import jsQR from 'jsqr';
import { parseMrId, mrId } from '../core/mrTags.js';

const SEND_EDGE = 1568;

function toBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function draw(bmp, edge) {
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return { c, x };
}

/** The tag number in a QR code's text, or null when it isn't one of ours. */
export function mrFromQr(text) {
  if (!/^\s*MR-\d{6}\s*$/i.test(String(text || ''))) return null;
  return mrId(parseMrId(text));
}

/** {qr, jpeg (base64), width, height}; throws when the image can't be opened (HEIC, a broken file). */
export async function decodePhoto(b64, mime = 'image/jpeg') {
  const bmp = await createImageBitmap(toBlob(b64, mime), { imageOrientation: 'from-image' });
  try {
    let qr = null;
    // The QR is about a fifth of the tag's width: small when the tag is small in the picture, so try larger sizes too.
    for (const edge of [1600, 2400, 3200, 1000]) {
      if (edge > 1000 && edge > Math.max(bmp.width, bmp.height) * 1.01 && edge !== 1600) continue;
      const { c, x } = draw(bmp, edge);
      const img = x.getImageData(0, 0, c.width, c.height);
      const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      qr = hit ? mrFromQr(hit.data) : null;
      if (qr) break;
    }
    const { c } = draw(bmp, SEND_EDGE);
    const jpeg = c.toDataURL('image/jpeg', 0.85).split(',')[1];
    return { qr, jpeg, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}
