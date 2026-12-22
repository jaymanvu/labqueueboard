// The drop-off station's poster (Tag photos → Use a phone → Print poster…): one A4 page with the QR code that opens the
// phone page (src/node/phonePage.js) and what to do, large enough to read from a step away.
import { qrSvg } from './mrTags.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** url: the address in the QR code; wifi: the Wi-Fi's name ('' prints a line to write it on). */
export function posterHtml({ url, wifi = '' }) {
  const steps = [
    ['Connect to the lab Wi-Fi', wifi ? `<span class="net">${esc(wifi)}</span>` : '<span class="blank"></span>'],
    ['Scan the code', 'Point the phone’s camera at it and open the page.'],
    ['Take a photo of the tag', 'Lay it flat and get all of it in, with its small QR code. Several tags side by side is fine.'],
    ['Check it and press Send', 'Wait for “Sent”.'],
  ];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Tag photos poster</title><style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif}
.poster{width:210mm;height:297mm;padding:15mm 16mm 11mm;display:flex;flex-direction:column;overflow:hidden}
h1{font-size:36pt;line-height:1.05;margin:0;letter-spacing:-.01em}.sub{font-size:18pt;margin:3mm 0 0;color:#333}
.code{margin:7mm auto 6mm;width:112mm;border:1.4mm solid #111;border-radius:5mm;padding:2mm}.code svg{display:block;width:100%;height:auto}
ol{list-style:none;margin:0;padding:0;display:grid;gap:4.5mm}li{display:grid;grid-template-columns:13mm 1fr;gap:5mm;align-items:start}
.n{width:13mm;height:13mm;border-radius:50%;background:#111;color:#fff;font-weight:800;font-size:20pt;line-height:13mm;text-align:center}
li b{display:block;font-size:20pt;line-height:1.15}li p{margin:.8mm 0 0;font-size:14.5pt;line-height:1.3;color:#333}
.net{font-weight:700;color:#111}.blank{display:inline-block;width:95mm;height:8mm;border-bottom:.4mm solid #555}
footer{margin-top:auto;font-size:9pt;color:#666;overflow-wrap:anywhere}
</style></head><body><div class="poster"><h1>Send us a photo of your tag</h1><p class="sub">Your phone’s camera is all you need. Nothing to install.</p>
<div class="code">${qrSvg(url)}</div>
<ol>${steps.map(([t, more], i) => `<li><span class="n">${i + 1}</span><div><b>${t}</b><p>${more}</p></div></li>`).join('')}</ol>
<footer>Page doesn’t open? Use the lab Wi-Fi, not mobile data, or tell the lab. ${esc(url)}</footer></div></body></html>`;
}
