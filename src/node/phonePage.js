// The page a phone opens (src/node/phoneServer.js): take photos or pick them, check them, send them. One file, no
// outside scripts, fonts or pictures. The photo is turned the right way up and made a JPEG on the phone, which also
// settles iPhone HEIC photos and keeps the upload small.
const STYLE = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:#F3F4F6;color:#14181F;font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:max(20px,env(safe-area-inset-top)) 16px 150px}
main{max-width:560px;margin:0 auto}h1{font-size:26px;line-height:1.15;margin:0 0 4px}p{margin:0 0 16px;color:#4A5361}
.pick{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:64px;border-radius:14px;font-size:19px;font-weight:700;margin-bottom:10px;cursor:pointer;text-align:center}
.pick.main{background:#1D4FD8;color:#fff}.pick.alt{background:#fff;border:1px solid #C9D0DA;min-height:52px;font-size:17px}
input[type=file]{position:absolute;width:1px;height:1px;opacity:0}input[type=file]:focus-visible+span{outline:3px solid #1D4FD8;outline-offset:4px;border-radius:4px}
ul{list-style:none;margin:18px 0 0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
li{position:relative;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #DDE2E9}li img{display:block;width:100%;height:150px;object-fit:cover;background:#E6E9EE}
li b{display:block;padding:8px 10px;font-size:15px;font-weight:600;color:#4A5361}li.sent b{color:#14663A}li.bad b{color:#A11D12}
li button{position:absolute;top:6px;right:6px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;color:#14181F;font-size:24px;line-height:1;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.bar{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #DDE2E9;padding:12px 16px max(12px,env(safe-area-inset-bottom))}
.bar div{max-width:560px;margin:0 auto}#send{width:100%;min-height:60px;border:0;border-radius:14px;background:#14181F;color:#fff;font:700 19px system-ui,sans-serif}#send:disabled{background:#AEB6C1}
#msg{margin:0 0 8px;font-size:16px;color:#14181F}#msg.bad{color:#A11D12;font-weight:600}#msg:empty{display:none}
`;
const head = (nonce, title) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="apple-mobile-web-app-title" content="Tag photos"><meta name="format-detection" content="telephone=no"><title>${title}</title><style nonce="${nonce}">${STYLE}</style></head>`;

export const GONE_PAGE = (nonce) => `${head(nonce, 'Scan the code again')}<body><main><h1>Scan the QR code again</h1>
<p>This address doesn't work any more. On the lab lead's PC, open Tag photos, choose Use a phone, and scan the QR code there.</p></main></body></html>`;

function script() {
  const $ = (id) => document.getElementById(id);
  const EDGE = 4000; // px: plenty for the small print, and within what phone browsers can draw
  const items = [];
  let sending = false;
  const base = location.pathname.replace(/\/+$/, '');
  const WHY = {
    'not-a-photo': 'Not a photo the lab can read', 'too-large': 'Too large', busy: 'The PC is busy: send again', 'too-many': 'Too many photos this hour: try later',
    'no-folder': "The PC can't reach the lab's folder: send again later", gone: 'Scan the QR code on the PC again', offline: "Couldn't reach the lab PC", broken: 'The upload broke off: send again',
  };
  const say = (text, bad) => { $('msg').textContent = text; $('msg').className = bad ? 'bad' : ''; };
  const waiting = () => items.filter((x) => x.state === 'ready' || x.state === 'bad');

  function draw() {
    const ul = $('list');
    ul.textContent = '';
    for (const x of items) {
      const li = document.createElement('li');
      li.className = x.state;
      li.dataset.state = x.state;
      const img = document.createElement('img');
      img.src = x.url;
      img.alt = '';
      const b = document.createElement('b');
      b.textContent = x.state === 'preparing' ? 'Getting ready…' : x.state === 'sending' ? 'Sending…' : x.state === 'sent' ? 'Sent ✓' : x.state === 'bad' ? x.why : 'Ready to send';
      li.append(img, b);
      if (x.state === 'ready' || x.state === 'bad') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.setAttribute('aria-label', 'Remove this photo');
        rm.textContent = '×';
        rm.onclick = () => { URL.revokeObjectURL(x.url); items.splice(items.indexOf(x), 1); say(''); draw(); };
        li.append(rm);
      }
      ul.append(li);
    }
    const n = waiting().length;
    $('send').textContent = sending ? 'Sending…' : n ? `Send ${n} photo${n === 1 ? '' : 's'}` : 'Send';
    $('send').disabled = sending || !n || items.some((x) => x.state === 'preparing');
  }

  // A JPEG, the right way up. A browser that can't open the file sends it as it is; the PC says if it can't be read.
  async function jpeg(file) {
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
      const k = Math.min(1, EDGE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const blob = await new Promise((r) => { c.toBlob(r, 'image/jpeg', 0.9); });
      c.width = 0;
      return blob || file;
    } catch { return file; }
  }
  async function add(e) {
    const files = [...e.target.files];
    e.target.value = '';
    say('');
    for (const x of items.filter((y) => y.state === 'sent')) { URL.revokeObjectURL(x.url); items.splice(items.indexOf(x), 1); }
    const fresh = files.map((file) => ({ file, url: URL.createObjectURL(file), state: 'preparing' }));
    items.push(...fresh);
    draw();
    for (const x of fresh) { x.blob = await jpeg(x.file); x.file = null; x.state = 'ready'; draw(); } // one at a time: phones run out of memory
  }

  async function sendAll() {
    if (sending) return;
    sending = true;
    say('');
    let sent = 0;
    for (const x of waiting()) {
      x.state = 'sending';
      draw();
      let why = 'offline';
      try {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 90000);
        const r = await fetch(`${base}/photo`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: x.blob, signal: stop.signal });
        clearTimeout(timer);
        if (r.ok) why = null;
        else if (r.status === 404) why = 'gone';
        else why = (await r.json().catch(() => ({}))).error || 'broken';
      } catch { why = 'offline'; }
      if (why) { x.state = 'bad'; x.why = WHY[why] || WHY.broken; } else { x.state = 'sent'; x.blob = null; sent += 1; }
      draw();
      if (why === 'offline' || why === 'gone' || why === 'no-folder') break;
    }
    sending = false;
    const left = waiting().length;
    if (!left) say(`${sent} photo${sent === 1 ? '' : 's'} sent. The lab PC reads ${sent === 1 ? 'it' : 'them'} now.`);
    else if (items.some((x) => x.why === WHY.offline)) say("Couldn't reach the lab PC. Check that this phone is on the lab's Wi-Fi and the PC is on, then send again. Your photos are still here.", true);
    else say(`${left} not sent.`, true);
    draw();
  }
  $('camera').onchange = add;
  $('gallery').onchange = add;
  $('send').onclick = sendAll;
  // Leaving with photos that aren't sent asks first, where the phone's browser allows it.
  window.addEventListener('beforeunload', (e) => { if (waiting().length || sending) { e.preventDefault(); e.returnValue = ''; } });
  draw();
}

export const PHONE_PAGE = (nonce) => `${head(nonce, 'Tag photos')}<body><main><h1>Tag photos</h1>
<p>Take a photo of one tag, or of several laid flat side by side. Check it, then press Send.</p>
<label class="pick main"><input type="file" id="camera" accept="image/*" capture="environment"><span>Take a photo</span></label>
<label class="pick alt"><input type="file" id="gallery" accept="image/*" multiple><span>Choose photos already taken</span></label>
<ul id="list" aria-label="Photos"></ul></main>
<div class="bar"><div><p id="msg" role="status"></p><button type="button" id="send" disabled>Send</button></div></div>
<script nonce="${nonce}">(${script.toString()})()</script></body></html>`;
