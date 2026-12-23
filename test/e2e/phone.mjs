// Photos from a phone: the page against the real server (src/node/phoneServer.js), and the QR code in Tag photos.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import jsQR from 'jsqr';
import { createNodeFs } from '../../src/node/nodeFs.js';
import { createPhoneServer } from '../../src/node/phoneServer.js';
import { stickerHtml, STICKER_CSS } from '../../src/core/mrTags.js';
import { me } from './menus.mjs';

const KEY = 'test-key-abcdefghijklmno';
async function picture(page, n, type = 'jpeg') {
  const p = await page.context().newPage();
  await p.setContent(`<style>${STICKER_CSS}body{margin:0}#b{width:480px;height:360px;background:#9a9890;padding:40px}</style><div id="b" class="mrs">${stickerHtml(n)}</div>`);
  const buf = await p.locator('#b').screenshot({ type, ...(type === 'jpeg' ? { quality: 88 } : {}) });
  await p.close();
  return buf;
}

export const tests = {
  'on the phone: take photos, drop a wrong one, send; they land in the inbox as JPEG': async ({ open, shot, assert }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'lqb-phone-'));
    const srv = createPhoneServer({ getFs: () => createNodeFs(root) });
    const { port } = await srv.start({ key: KEY, port: 0, host: '127.0.0.1' });
    try {
      const desk = await open();
      const phone = await desk.context().newPage();
      const errors = [];
      phone.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await phone.setViewportSize({ width: 390, height: 780 });
      await phone.goto(`http://127.0.0.1:${port}/p/${KEY}`);
      assert.equal(await phone.getAttribute('#camera', 'capture'), 'environment', 'Take a photo opens the camera');
      assert.ok(await phone.isDisabled('#send'));
      const files = [];
      for (const [i, type] of ['jpeg', 'png', 'jpeg'].entries()) files.push({ name: `p${i}`, mimeType: `image/${type}`, buffer: await picture(desk, i + 1, type) });
      await phone.setInputFiles('#camera', files[0]);
      await phone.setInputFiles('#gallery', files.slice(1));
      await phone.waitForFunction(() => document.querySelector('#send').textContent === 'Send 3 photos' && !document.querySelector('#send').disabled);
      const inbox = () => (existsSync(path.join(root, 'inbox')) ? readdirSync(path.join(root, 'inbox')).sort() : []);
      assert.deepEqual(inbox(), [], 'nothing is sent before Send');
      await shot(phone, 'phone-ready');
      await phone.locator('li button').nth(2).click();
      assert.equal(await phone.textContent('#send'), 'Send 2 photos');
      await phone.click('#send');
      await phone.waitForSelector('text=2 photos sent. The lab PC reads them now.');
      assert.equal(inbox().length, 2);
      for (const f of inbox()) assert.deepEqual([...readFileSync(path.join(root, 'inbox', f)).subarray(0, 3)], [0xff, 0xd8, 0xff], `${f} is a JPEG (the PNG too)`);
      await shot(phone, 'phone-sent');
      // Buttons are finger-sized, and nothing runs off a small phone's side.
      await phone.setViewportSize({ width: 320, height: 600 });
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // The PC goes away: the photo stays on the phone, and goes when the PC is back.
      await phone.setInputFiles('#camera', files[0]);
      await phone.waitForFunction(() => document.querySelector('#send').textContent === 'Send 1 photo' && !document.querySelector('#send').disabled);
      await srv.stop();
      await phone.click('#send');
      await phone.waitForSelector('text=Your photos are still here.');
      await srv.start({ key: KEY, port, host: '127.0.0.1' });
      await phone.click('#send');
      await phone.waitForSelector('text=1 photo sent. The lab PC reads it now.');
      assert.equal(inbox().length, 3);
      assert.deepEqual(errors.filter((x) => !/ERR_CONNECTION/.test(x)), [], 'no blocked scripts or styles');
      // A new code: the open page says to scan again.
      srv.setKey('another-key-abcdefghijkl');
      await phone.setInputFiles('#camera', files[0]);
      await phone.waitForFunction(() => !document.querySelector('#send').disabled);
      await phone.click('#send');
      await phone.waitForSelector('text=Scan the QR code on the PC again');
      await phone.close({ runBeforeUnload: false });
    } finally { await srv.stop(); }
  },
  'Tag photos: Use a phone shows a QR code that scans to the address; a photo that arrives is read at once, also while locked': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    await me(page, '[data-open-tag-photos]');
    await page.click('[data-tag-phone]');
    await page.click('[data-phone-on]');
    await page.waitForSelector('[data-phone-qr] svg');
    const url = await page.getAttribute('[data-phone-qr]', 'data-phone-qr');
    assert.equal(url, 'http://192.168.1.20:8377/p/key1abcdefghij');
    const png = (await page.locator('[data-phone-qr]').screenshot({ scale: 'css' })).toString('base64');
    const px = await page.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: [...x.getImageData(0, 0, i.width, i.height).data] }; }, png);
    assert.equal(jsQR(Uint8ClampedArray.from(px.d), px.w, px.h)?.data, url, 'the QR code on the screen scans');
    await shot(page, 'phone-panel');
    await page.selectOption('[data-phone-address]', '10.0.0.5');
    assert.match(await page.getAttribute('[data-phone-qr]', 'data-phone-qr'), /10\.0\.0\.5/);
    await page.click('[data-phone-renew]');
    await page.click('[data-phone-renew-yes]');
    await page.waitForFunction(() => /key2/.test(document.querySelector('[data-phone-qr]')?.dataset.phoneQr || ''));
    await page.keyboard.press('Escape');
    // The screen is locked; a photo comes in from a phone and is read.
    await me(page, '[data-lock]');
    await page.waitForSelector('input[name="pin"]');
    const b64 = (await picture(page, 7)).toString('base64');
    await page.evaluate((x) => { window.__fake.claudeReply({ tags: [], productionTags: [{ mrNumber: 'PRD-000007', where: '', jobNumber: '2238', runStart: '12-21-26', sampleDate: '12-22-26', sampleTime: '7:30 am', checkType: 'IP', unsure: [], note: '' }] }); window.__fake.phonePhoto('lqb-phone-x-0001.jpg', x); }, b64);
    const end = Date.now() + 15000;
    let doc = null;
    while (!doc && Date.now() < end) { doc = await page.evaluate(() => window.__fake.doc('mrRequests/PRD-000007')); await new Promise((r) => setTimeout(r, 100)); }
    assert.equal(doc && doc.status, 'added');
    // Technicians' PCs don't offer it.
    const team = await open({ role: 'team', taskList: '0' });
    await me(team, '[data-open-tag-photos]');
    assert.equal(await team.locator('[data-tag-phone]').count(), 0);
  },
  'the poster: one A4 page whose QR code opens the page; the app says when a printed one no longer works': async ({ open, shot, assert }) => {
    const page = await open();
    await me(page, '[data-open-tag-photos]');
    await page.click('[data-tag-phone]');
    await page.click('[data-phone-on]');
    await page.selectOption('[data-phone-address]', 'LAB-PC');
    await page.fill('[data-phone-wifi]', 'Lab <5G>');
    await page.click('[data-poster-print]');
    await page.waitForSelector('[data-poster-msg]');
    assert.match(await page.textContent('[data-poster-msg]'), /Sent to the printer\. Scan it with a phone before you laminate it/);
    await shot(page, 'phone-poster-panel');
    const call = (await page.evaluate(() => window.__fake.tags)).at(-1);
    const p = await page.context().newPage();
    await p.setViewportSize({ width: 794, height: 1123 });
    await p.setContent(call.html);
    const r = await p.evaluate(() => { const b = document.querySelector('.poster'); const R = b.getBoundingClientRect(); const f = document.querySelector('footer').getBoundingClientRect(); const o = document.querySelector('ol').getBoundingClientRect(); return { mm: [R.width, R.height].map((v) => Math.round(v / (96 / 25.4))), over: b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1, clear: f.top >= o.bottom, wifi: document.querySelector('.net').textContent }; });
    assert.deepEqual(r, { mm: [210, 297], over: false, clear: true, wifi: 'Lab <5G>' });
    const png = (await p.locator('.code').screenshot()).toString('base64');
    const px = await p.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: [...x.getImageData(0, 0, i.width, i.height).data] }; }, png);
    assert.equal(jsQR(Uint8ClampedArray.from(px.d), px.w, px.h)?.data, 'http://LAB-PC:8377/p/key1abcdefghij');
    await shot(p, 'phone-poster');
    await p.close();
    assert.equal(await page.locator('[data-poster-old]').count(), 0);
    // A new code, or a new address: the poster on the wall is out of date.
    await page.click('[data-phone-renew]');
    await page.click('[data-phone-renew-yes]');
    await page.waitForSelector('[data-poster-old]');
    assert.match(await page.textContent('[data-poster-old]'), /a new code was made since/);
    await page.selectOption('[data-phone-address]', '192.168.1.20');
    await page.click('[data-poster-pdf]');
    await page.waitForSelector('[data-poster-msg]');
    assert.equal(await page.locator('[data-poster-old]').count(), 0);
    await page.evaluate(() => window.__fake.phoneHosts(['192.168.1.77', '10.0.0.5', 'LAB-PC']));
    await page.click('[data-tag-phone]');
    await page.click('[data-tag-phone]');
    await page.waitForSelector('[data-poster-old]');
    assert.match(await page.textContent('[data-poster-old]'), /address was 192\.168\.1\.20 then/);
  },
};
