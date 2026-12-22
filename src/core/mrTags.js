// Measurement request (MR) tags: printed sheets of numbered tags that people fill in and attach to parts they drop
// off at the lab. Each tag has its own number (MR-000123) as text and as a QR code; the lab writes a Parent MR on the
// tags it adds for extra bags of the same request.
//
// Data folder: mrBatches/{id} — one document per print run {from, to, prefix, sheets, at, by, reprint}. The next
// number is one past the highest number ever printed, on any PC. Print runs are never deleted (not even by Restore
// from a backup), so a number that is on a tag somewhere is never handed out again.
import qrcode from 'qrcode-generator';

export const MR_PREFIX = 'MR-';
export const MR_DIGITS = 6;
export const TAGS_PER_SHEET = 6;
export const MAX_SHEETS = 20;
export const MAX_MR = 10 ** MR_DIGITS - 1;
export const MR_LAB_LINE = 'Metrology lab · attach to parts';

export const mrId = (n) => `${MR_PREFIX}${String(n).padStart(MR_DIGITS, '0')}`;

/** 'MR-000123', 'mr 123' or '123' → 123; anything else → null. */
export function parseMrId(text) {
  const m = /^\s*(?:mr[\s-]*)?(\d{1,6})\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

const isInt = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_MR;

/** mrBatches docs ({id, data}) → valid print runs, oldest first. */
export function normalizeBatches(docs) {
  return (docs || [])
    .map((d) => ({ ...(d.data || {}), id: d.id }))
    .filter((b) => isInt(b.from) && isInt(b.to) && b.to >= b.from)
    .sort((a, b) => (String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0));
}

/** The first number no print run has used yet. */
export const nextMrNumber = (batches) => Math.min(MAX_MR, (batches || []).reduce((m, b) => Math.max(m, b.to), 0) + 1);

/** How many of the numbers from..to some print run already used. */
export function printedOverlap(batches, from, to) {
  const spans = (batches || []).map((b) => [Math.max(b.from, from), Math.min(b.to, to)]).filter(([a, z]) => a <= z).sort((x, y) => x[0] - y[0]);
  let count = 0;
  let upTo = from - 1;
  for (const [a, z] of spans) {
    const s = Math.max(a, upTo + 1);
    if (z >= s) { count += z - s + 1; upTo = z; }
  }
  return count;
}

/** The numbers a run would print, or a problem code: 'bad-number', 'bad-sheets', 'too-high'. */
export function runFor({ from, sheets }) {
  if (!isInt(from)) return { problem: 'bad-number' };
  if (!Number.isInteger(sheets) || sheets < 1 || sheets > MAX_SHEETS) return { problem: 'bad-sheets' };
  const to = from + sheets * TAGS_PER_SHEET - 1;
  if (to > MAX_MR) return { problem: 'too-high' };
  return { from, to, sheets, count: to - from + 1 };
}

// ---- the sheet ----
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The QR code of a text as an SVG (2-module quiet zone, square modules). */
export function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const m = 2;
  let d = '';
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" role="img" aria-label="QR code ${esc(text)}"><path d="${d}" fill="#000"/></svg>`;
}

/** Styles for tags and sheets, all inside .mrs (so the preview in the app can't clash with the app's own styles). */
export const TAG_CSS = `
.mrs,.mrs *{box-sizing:border-box}
.mrs{color:#111;font-family:Arial,Helvetica,sans-serif;line-height:1.3}
.mrs .mt-sheet{width:210mm;height:297mm;background:#fff;position:relative;overflow:hidden}
.mrs .mt-grid{position:absolute;left:5mm;top:28.5mm;width:200mm;height:240mm;display:grid;grid-template-columns:100mm 100mm;grid-template-rows:repeat(3,80mm)}
.mrs .mt-crop{position:absolute;background:#000}
.mrs .mt-foot{position:absolute;left:5mm;right:5mm;bottom:12mm;font-size:7.5pt;color:#777;display:flex;justify-content:space-between}
.mrs .mt-tag{position:relative;width:100mm;height:80mm;border:.25mm dashed #aaa;padding:3.5mm 4mm 3mm 4mm;display:grid;grid-template-columns:minmax(0,1fr) 27mm;grid-template-rows:auto auto 1fr;column-gap:3mm;overflow:hidden;background:#fff}
.mrs .mt-hole{position:absolute;left:3mm;top:3mm;width:5mm;height:5mm;border:.3mm solid #999;border-radius:50%}
.mrs .mt-head{grid-column:1;padding-left:7mm;padding-bottom:1.5mm;border-bottom:.6mm solid #111}
.mrs .mt-head b{display:block;font:800 13pt/1.05 Arial,Helvetica,sans-serif;letter-spacing:-.01em}
.mrs .mt-head span{font-size:7pt;color:#555}
.mrs .mt-qr{grid-column:2;grid-row:1/3;text-align:center}
.mrs .mt-qr svg{display:block;width:20mm;height:20mm;margin:0 auto}
.mrs .mt-id{font:700 8.5pt/1 "Courier New",monospace;margin-top:1mm;letter-spacing:.02em}
.mrs .mt-par{margin-top:1mm;text-align:left;font-size:6.5pt;font-weight:700;white-space:nowrap}
.mrs .mt-par em{font-style:normal;font-weight:400;color:#666}
.mrs .mt-dg{display:flex;align-items:center;margin-top:.6mm;font:700 8pt/1 "Courier New",monospace}
.mrs .mt-dg b{margin-right:.6mm}
.mrs .mt-dg i{width:3.5mm;height:5mm;border:.25mm solid #555;margin-left:-.25mm}
.mrs .mt-fields{grid-column:1;grid-row:2}
.mrs .mt-f{display:flex;align-items:flex-end;height:7mm;font-size:8pt;font-weight:700;gap:1.5mm;white-space:nowrap}
.mrs .mt-f i{flex:1;border-bottom:.25mm solid #555;height:5mm}
.mrs .mt-f .mt-s{flex:0 0 12mm}
.mrs .mt-f em{font-style:normal;font-weight:400;color:#666;font-size:7pt}
.mrs .mt-bottom{grid-column:1/3;grid-row:3;display:grid;grid-template-rows:auto auto 1fr}
.mrs .mt-lines{display:grid;grid-auto-rows:6mm;align-content:end}
.mrs .mt-lines i{border-bottom:.25mm solid #555}
`;

/** One tag (100 × 80 mm). */
export function tagHtml(n, { labLine = MR_LAB_LINE } = {}) {
  const id = mrId(n);
  return `<div class="mt-tag" data-mr="${esc(id)}">
<div class="mt-hole"></div>
<div class="mt-head"><b>Measurement request</b><span>${esc(labLine)}</span></div>
<div class="mt-qr">${qrSvg(id)}<div class="mt-id">${esc(id)}</div>
<div class="mt-par"><span>Parent MR <em>(lab use)</em></span><div class="mt-dg"><b>${esc(MR_PREFIX)}</b>${'<i></i>'.repeat(MR_DIGITS)}</div></div></div>
<div class="mt-fields">
<div class="mt-f">Job number<i></i></div>
<div class="mt-f"># of shots<i class="mt-s"></i><em>/</em># of parts<i class="mt-s"></i></div>
<div class="mt-f">Requester<i></i></div>
<div class="mt-f">Due date<i></i></div>
</div>
<div class="mt-bottom">
<div class="mt-f">Date run<i></i>Date dropped off<i></i></div>
<div class="mt-f" style="height:6.4mm">Reason <em>— describe what to measure and why</em></div>
<div class="mt-lines"><i></i><i></i><i></i></div>
</div>
</div>`;
}

/** Short marks in the margins, in line with every cut. */
function cropMarks() {
  const xs = [5, 105, 205];
  const ys = [28.5, 108.5, 188.5, 268.5];
  const L = 4;
  const out = [];
  for (const x of xs) {
    out.push(`<i class="mt-crop" style="left:${x - 0.1}mm;top:${28.5 - L - 1}mm;width:.2mm;height:${L}mm"></i>`);
    out.push(`<i class="mt-crop" style="left:${x - 0.1}mm;top:${268.5 + 1}mm;width:.2mm;height:${L}mm"></i>`);
  }
  for (const y of ys) {
    out.push(`<i class="mt-crop" style="left:.5mm;top:${y - 0.1}mm;width:${L - 0.5}mm;height:.2mm"></i>`);
    out.push(`<i class="mt-crop" style="left:205.5mm;top:${y - 0.1}mm;width:${L}mm;height:.2mm"></i>`);
  }
  return out.join('');
}

/** A whole print run as a standalone HTML document: A4 portrait, no page margins, 2 × 3 tags a sheet. */
export function sheetsHtml({ from, sheets, labLine = MR_LAB_LINE }) {
  const pages = [];
  for (let s = 0; s < sheets; s += 1) {
    const first = from + s * TAGS_PER_SHEET;
    let tags = '';
    for (let k = 0; k < TAGS_PER_SHEET; k += 1) tags += tagHtml(first + k, { labLine });
    pages.push(`<div class="mt-sheet">${cropMarks()}<div class="mt-grid">${tags}</div>
<div class="mt-foot"><span>${esc(mrId(first))} – ${esc(mrId(first + TAGS_PER_SHEET - 1))}</span><span>Sheet ${s + 1} of ${sheets} · print at 100% on A4</span></div></div>`);
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>MR tags ${esc(mrId(from))}</title>
<style>@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0;background:#fff}.mrs .mt-sheet{break-after:page}.mrs .mt-sheet:last-child{break-after:auto}${TAG_CSS}</style>
</head><body class="mrs">${pages.join('\n')}</body></html>`;
}
