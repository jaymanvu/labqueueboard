import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodeFs } from '../../src/node/nodeFs.js';
import { createPhoneServer, lanAddresses, newPhoneKey, photoType } from '../../src/node/phoneServer.js';

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const KEY = 'abcdefghijklmnopqrstuvwx';

async function setup(over = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'lqb-phone-'));
  let told = 0;
  const srv = createPhoneServer({ getFs: () => createNodeFs(root), onPhoto: () => { told += 1; }, ...over });
  const { port } = await srv.start({ key: KEY, port: 0, host: '127.0.0.1' });
  const url = `http://127.0.0.1:${port}`;
  const inbox = () => (existsSync(path.join(root, 'inbox')) ? readdirSync(path.join(root, 'inbox')) : []);
  const post = (body, at = `/p/${KEY}/photo`, headers = {}) => fetch(url + at, { method: 'POST', body, headers });
  return { root, srv, url, inbox, post, told: () => told };
}

test('a photo sent with the key lands whole in the inbox, under a name the PC made up', async () => {
  const x = await setup();
  const r = await x.post(JPG, undefined, { 'X-File-Name': '../../evil.exe' });
  assert.deepEqual([r.status, await r.json()], [200, { ok: true }]);
  const [name, ...rest] = x.inbox();
  assert.deepEqual(rest, []);
  assert.match(name, /^lqb-phone-[a-z0-9]+-0001\.jpg$/);
  assert.deepEqual(readFileSync(path.join(x.root, 'inbox', name)), JPG);
  assert.equal(x.told(), 1);
  await x.srv.stop();
});

test('without the right key there is nothing: no page, no upload, no other path', async () => {
  const x = await setup();
  const wrong = 'zzzzzzzzzzzzzzzzzzzzzzzz';
  for (const at of ['/', '/p/', `/p/${wrong}`, `/p/${KEY}x`, `/p/${KEY}/../../board.json`, '/inbox', '/board.json', `/p/${KEY}/photo/x`]) {
    const r = await fetch(x.url + at);
    assert.equal(r.status, 404, at);
    assert.ok(!(await r.text()).includes(KEY), at);
  }
  assert.equal((await x.post(JPG, `/p/${wrong}/photo`)).status, 404);
  assert.equal((await x.post(JPG, `/p/${KEY}`)).status, 405);
  assert.equal((await fetch(`${x.url}/p/${KEY}/photo`)).status, 405, 'photos can only be sent, never fetched');
  assert.deepEqual(x.inbox(), []);
  await x.srv.stop();
});

test('only photos: judged by content, up to 25 MB; a refused one leaves nothing behind', async () => {
  const x = await setup();
  assert.deepEqual([photoType(JPG), photoType(Buffer.from('RIFF0000WEBPxxxx')), photoType(Buffer.from('<html>hello</html>')), photoType(Buffer.alloc(3))], ['jpg', 'webp', null, null]);
  const html = await x.post('<script>alert(1)</script>', undefined, { 'Content-Type': 'image/jpeg' });
  assert.deepEqual([html.status, (await html.json()).error], [415, 'not-a-photo']);
  assert.equal((await x.post('')).status, 415);
  // Too large: a phone that sends all of it still gets the answer, not a broken connection.
  const whole = await x.post(Buffer.alloc(26 * 1024 * 1024, 1));
  assert.deepEqual([whole.status, (await whole.json()).error], [413, 'too-large']);
  assert.equal((await x.post(JPG)).status, 200, 'and the next photo goes through');
  rmSync(path.join(x.root, 'inbox'), { recursive: true });
  // Refused at once from its stated length, and when the length isn't stated.
  const big = await new Promise((resolve, reject) => {
    const req = http.request(`${x.url}/p/${KEY}/photo`, { method: 'POST', headers: { 'Content-Length': 26 * 1024 * 1024 } }, (res) => { resolve(res.statusCode); req.destroy(); });
    req.on('error', reject);
    req.write(JPG);
  });
  assert.equal(big, 413);
  const chunked = await new Promise((resolve, reject) => {
    const req = http.request(`${x.url}/p/${KEY}/photo`, { method: 'POST' }, (res) => { resolve(res.statusCode); req.destroy(); });
    req.on('error', reject);
    const mb = Buffer.alloc(1024 * 1024, 1);
    for (let i = 0; i < 27; i += 1) req.write(mb);
  });
  assert.equal(chunked, 413);
  assert.deepEqual(x.inbox(), []);
  await x.srv.stop();
});

test('300 photos an hour at most; the data folder being away is said, not lost in silence', async () => {
  let t = 1e12;
  let away = false;
  const kept = [];
  const fs = { mkdirp: async () => {}, writeBase64: async () => { if (away) throw new Error('gone'); }, rename: async (_a, b) => { kept.push(b); } };
  const x = await setup({ getFs: () => fs, now: () => t });
  away = true;
  const r = await x.post(JPG);
  assert.deepEqual([r.status, (await r.json()).error], [503, 'no-folder']);
  away = false;
  for (let i = 0; i < 300; i += 1) assert.equal((await x.post(JPG)).status, 200);
  assert.equal((await x.post(JPG)).status, 429);
  t += 3600001;
  assert.equal((await x.post(JPG)).status, 200);
  assert.equal(new Set(kept).size, 301, 'every photo has its own name');
  await x.srv.stop();
});

test('a new key shuts out the old address; off means off', async () => {
  const x = await setup();
  const page = await fetch(`${x.url}/p/${KEY}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'.*connect-src 'self'/);
  const next = newPhoneKey();
  assert.match(next, /^[A-Za-z0-9_-]{24}$/);
  x.srv.setKey(next);
  const old = await fetch(`${x.url}/p/${KEY}`);
  assert.equal(old.status, 404);
  assert.match(await old.text(), /Scan the QR code again/);
  assert.equal((await fetch(`${x.url}/p/${next}`)).status, 200);
  await x.srv.stop();
  await assert.rejects(fetch(`${x.url}/p/${next}`));
});

test('the address offered is one a phone can reach', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  assert.deepEqual(lanAddresses({ lo: v4('127.0.0.1', true), 'vEthernet (WSL)': v4('172.20.0.1'), 'Wi-Fi': v4('192.168.1.20'), Public: v4('8.8.8.8'), Old: v4('169.254.3.4') }).map((a) => a.address), ['192.168.1.20', '172.20.0.1']);
});
