// Phone photos: a small web page this PC serves on the lab's own network, so a phone can take photos of tags and send
// them straight to the data folder's inbox (README, "Photos from a phone"). Runs in the main process of an admin PC,
// only while it is switched on.
//
// It can only receive photos. Nothing on the board can be read or changed through it:
//  - The address holds a random key (it is what the QR code carries); without it every request gets the same 404.
//  - One page, one upload address. No folder listing, no file is ever sent back.
//  - An upload must be a JPEG, PNG or WebP by its content (not its name), at most 25 MB; the PC makes up the file name.
//  - At most 4 uploads at once and 300 photos an hour, since each photo read costs a little.
// The connection is plain http: phones refuse a page's own certificate, and the photos stay on the lab's network.
import http from 'node:http';
import os from 'node:os';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { PHONE_PAGE, GONE_PAGE } from './phonePage.js';

export const PHONE_PORT = 8377;
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_AT_ONCE = 4;
const MAX_PER_HOUR = 300;

/** A new key for the address: 24 characters that are easy for a camera to read. */
export const newPhoneKey = () => randomBytes(18).toString('base64url');

/** jpg | png | webp from the first bytes, or null when it isn't a photo the app can read. */
export function photoType(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * This PC's addresses on the lab's network, the likeliest first: private IPv4 addresses, with adapters made by virtual
 * machines, VPNs and the like last (a phone can't reach those).
 */
export function lanAddresses(ifaces = os.networkInterfaces()) {
  const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  const virtual = /virtual|vethernet|vmware|vbox|hyper-v|docker|wsl|loopback|tailscale|zerotier|vpn|tap|tun|bluetooth/i;
  return Object.entries(ifaces).flatMap(([name, list]) => (list || [])
    .filter((x) => (x.family === 'IPv4' || x.family === 4) && !x.internal && isPrivate(x.address))
    .map((x) => ({ address: x.address, name, rank: virtual.test(name) ? 1 : 0 })))
    .sort((a, b) => a.rank - b.rank).map(({ address, name }) => ({ address, name }));
}

const same = (a, b) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest());

/**
 * deps: getFs() -> the data folder ({mkdirp, writeBase64, rename}) or null, onPhoto() called after a photo is in the
 * inbox. start({key, port}) -> {port}; rejects with code EADDRINUSE when another program has the port.
 */
export function createPhoneServer({ getFs, onPhoto = () => {}, now = () => Date.now() }) {
  let server = null;
  let key = null;
  let busy = 0;
  let recent = []; // times of the last hour's photos
  let n = 0;

  const send = (res, status, body, headers = {}) => {
    const html = typeof body === 'string';
    res.writeHead(status, {
      'Content-Type': html ? 'text/html; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...headers,
    });
    res.end(html ? body : JSON.stringify(body));
  };
  const page = (res, status, make) => {
    const nonce = randomBytes(12).toString('base64');
    send(res, status, make(nonce), { 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
  };

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BYTES) { chunks.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
      req.on('aborted', () => reject(new Error('aborted')));
    });
  }

  // After a refusal, let the rest of the photo arrive and throw it away. Closing while it is still coming in makes
  // Windows drop the answer too, and the phone would only see a broken connection. Up to 50 MB or 20 seconds.
  function discard(req) {
    if (req.complete || req.destroyed) return;
    let left = 2 * MAX_BYTES;
    const timer = setTimeout(() => req.destroy(), 20000);
    timer.unref();
    req.on('data', (c) => { left -= c.length; if (left < 0) req.destroy(); });
    req.on('close', () => clearTimeout(timer));
    req.resume();
  }

  async function upload(req, res) {
    const refuse = (status, error) => { send(res, status, { ok: false, error }); discard(req); };
    if (Number(req.headers['content-length']) > MAX_BYTES) return refuse(413, 'too-large');
    recent = recent.filter((t) => t > now() - 3600000);
    if (busy >= MAX_AT_ONCE) return refuse(503, 'busy');
    if (recent.length >= MAX_PER_HOUR) return refuse(429, 'too-many');
    busy += 1;
    try {
      const body = await readBody(req);
      const type = photoType(body);
      if (!type) return refuse(415, 'not-a-photo');
      const fs = getFs();
      if (!fs) return refuse(503, 'no-folder');
      n += 1;
      // Written as .part and then renamed, so a half-written photo is never read. "lqb-" says the app wrote it whole.
      const name = `lqb-phone-${now().toString(36)}-${String(n).padStart(4, '0')}.${type}`;
      try {
        await fs.mkdirp('inbox');
        await fs.writeBase64(`inbox/${name}.part`, body.toString('base64'));
        await fs.rename(`inbox/${name}.part`, `inbox/${name}`);
      } catch { return refuse(503, 'no-folder'); }
      recent.push(now());
      send(res, 200, { ok: true });
      onPhoto();
      return undefined;
    } catch (e) {
      return res.headersSent || res.destroyed ? undefined : refuse(e.status || 400, e.status === 413 ? 'too-large' : 'broken');
    } finally { busy -= 1; }
  }

  function handle(req, res) {
    const m = /^\/p\/([A-Za-z0-9_-]{8,64})(\/photo)?\/?(?:\?.*)?$/.exec(req.url || '');
    if (!m || !key || !same(m[1], key)) { req.resume(); return page(res, 404, GONE_PAGE); }
    if (!m[2] && (req.method === 'GET' || req.method === 'HEAD')) return page(res, 200, PHONE_PAGE);
    if (m[2] && req.method === 'POST') return upload(req, res);
    req.resume();
    return send(res, 405, { ok: false, error: 'method' });
  }

  async function stop() {
    const s = server;
    server = null;
    key = null;
    if (!s) return;
    await new Promise((r) => { s.close(r); s.closeAllConnections(); });
  }
  return {
    async start({ key: k, port = PHONE_PORT, host = '0.0.0.0' }) {
      await stop();
      const s = http.createServer({ requestTimeout: 120000, headersTimeout: 15000, keepAliveTimeout: 5000 }, handle);
      s.maxConnections = 40;
      await new Promise((resolve, reject) => { s.once('error', reject); s.listen(port, host, resolve); });
      s.on('error', () => {});
      server = s;
      key = k;
      return { port: s.address().port };
    },
    stop,
    /** A new key: phones that have the old address get "scan again". */
    setKey(k) { key = k; },
    get running() { return Boolean(server); },
  };
}
