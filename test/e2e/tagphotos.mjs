// Tag photos: photos in the inbox are read (QR on the PC, handwriting by a pretend Claude), clean ones go to
// Unassigned by themselves, the rest wait in Tag photos → To check with the photo beside the fields.
import { tagHtml, TAG_CSS } from '../../src/core/mrTags.js';
import { me } from './menus.mjs';

const HAND = { jobNumber: '2238', shots: '', parts: '8', requester: 'Priya', dateRun: '30 Nov', dateDroppedOff: '2 Dec' };

/** A JPEG "photo" of a filled-in tag: the real printed tag, handwriting on it, a little turned, on a grey bench. */
async function tagPhoto(page, n, hand = HAND, reason = 'First article for PPAP, full layout') {
  const p = await page.context().newPage();
  const w = (s) => (s ? `<span class="hw">${s}</span>` : '');
  let tag = tagHtml(n)
    .replace('Job number<i></i>', `Job number<i>${w(hand.jobNumber)}</i>`)
    .replace('# of shots<i class="mt-s"></i>', `# of shots<i class="mt-s">${w(hand.shots)}</i>`)
    .replace('# of parts<i class="mt-s"></i>', `# of parts<i class="mt-s">${w(hand.parts)}</i>`)
    .replace('Requester<i></i>', `Requester<i>${w(hand.requester)}</i>`)
    .replace('Date run<i></i>Date dropped off<i></i>', `Date run<i>${w(hand.dateRun)}</i>Date dropped off<i>${w(hand.dateDroppedOff)}</i>`)
    .replace('<div class="mt-lines"><i></i>', `<div class="mt-lines"><i>${w(reason)}</i>`);
  await p.setContent(`<!DOCTYPE html><html><head><style>${TAG_CSS}
    body{margin:0;background:#8a8f96}.bench{padding:40px;display:inline-block}.mrs .mt-tag{transform:rotate(-3deg);box-shadow:0 6px 18px rgba(0,0,0,.35)}
    .hw{font:italic 15px/1 "Comic Sans MS",cursive;color:#1d3fa8;position:relative;top:-2px;padding-left:4px}</style></head>
    <body><div class="bench mrs">${tag}</div></body></html>`);
  await p.setViewportSize({ width: 600, height: 460 });
  const buf = await p.locator('.bench').screenshot({ type: 'jpeg', quality: 85, scale: 'device' });
  await p.close();
  return buf.toString('base64');
}

/** Wait until an async check in the page is true (waitForFunction doesn't wait for a promise's value). */
async function until(page, fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn)) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${fn}`);
}
const read = async (page) => { await page.click('[data-tag-run]'); await page.waitForFunction(() => !document.querySelector('[data-tag-run]')?.disabled); };

export const tests = {
  'a clean photo goes to Unassigned by itself, with the MR number from the QR code': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const photo = await tagPhoto(page, 123);
    await page.evaluate((b64) => window.__fake.putPhoto('IMG_0412.jpg', b64), photo);
    await me(page, '[data-open-tag-photos]');
    assert.match(await page.textContent('[data-tag-inbox]'), /This PC reads new photos every minute/);
    await read(page);
    const calls = await page.evaluate(() => window.__fake.claude.calls);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].mediaType, 'image/jpeg');
    const req = await page.evaluate(() => window.__fake.doc('mrRequests/MR-000123'));
    assert.ok(req, 'the request is filed under the number in the QR code');
    assert.deepEqual([req.status, req.mrFrom, req.auto], ['added', 'qr', true]);
    assert.match(req.photos[0].path, /^photos\/.*IMG_0412\.jpg$/);
    await page.click('[data-tag-list="added"]');
    await page.waitForSelector('[data-tag-img]');
    assert.match(await page.textContent('[data-tag-added]'), /Added to Unassigned by itself/);
    await shot(page, 'tag-photos-added');
    await page.click('[data-tag-open-task]');
    await page.waitForSelector('[data-dialog="card"] [data-card-mr]');
    assert.match(await page.textContent('[data-card-mr]'), /MR-000123/);
    await page.keyboard.press('Escape');
    const strip = await page.textContent('[data-unassigned]');
    assert.match(strip, /2238/);
  },
  'an unclear reading waits: the photo beside the fields, then Add to Unassigned with the form filled in': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const photo = await tagPhoto(page, 124, { ...HAND, parts: '18' });
    await page.evaluate((b64) => { window.__fake.putPhoto('IMG_0413.jpg', b64); window.__fake.claudeReply({ parts: '18', unsure: ['parts'], note: 'Parts written over: 16 or 18.' }); }, photo);
    await me(page, '[data-open-tag-photos]');
    await read(page);
    await page.waitForSelector('[data-tag-detail="MR-000124"] [data-tag-img]');
    assert.match(await page.textContent('[data-tag-problems]'), /Not sure of: # of parts/);
    assert.match(await page.textContent('[data-tag-field="parts"]'), /not sure/);
    assert.match(await page.textContent('[data-tag-note]'), /written over/);
    await shot(page, 'tag-photos-check');
    await page.fill('[data-tag-field="parts"] input', '16');
    await page.click('[data-tag-unassigned]');
    await page.waitForSelector('[data-dialog="add"] [data-add-from-mr]');
    assert.equal(await page.getAttribute(`[data-dialog="add"] [data-pick-machine="Unassigned"]`, 'aria-pressed'), 'true');
    assert.equal(await page.inputValue('[data-dialog="add"] input[name="job"]'), '2238');
    await shot(page, 'tag-photos-add-form');
    await page.click('[data-dialog="add"] [data-submit]');
    await page.waitForFunction(() => !document.querySelector('[data-dialog="add"]'));
    const req = await page.evaluate(() => window.__fake.doc('mrRequests/MR-000124'));
    assert.equal(req.status, 'added');
    assert.equal(req.fields.parts, '16');
    const task = await page.evaluate((id) => window.__fake.doc(`tasks/${id}`), req.taskIds[0]);
    assert.deepEqual([task.machine, task.mr, task.parts], ['Unassigned', 'MR-000124', 16]);
    assert.equal(await page.locator('[data-tag-bar]').count(), 0, 'nothing left to check');
  },
  'extra bags, a photo that isn\'t a request, Add photos and a HEIC photo': async ({ open, assert }) => {
    const page = await open({ claudeKey: '1' });
    const parent = await tagPhoto(page, 130);
    const extra = await tagPhoto(page, 131, { jobNumber: '', shots: '', parts: '', requester: '', dateRun: '', dateDroppedOff: '' }, '');
    const other = await tagPhoto(page, 132);
    await page.evaluate(([a, b, c]) => {
      window.__fake.pickPhotos(['extra.jpg', b], ['parent.jpg', a], ['other.jpg', c], ['IMG_9.HEIC', 'AAAA']);
      // The inbox is read in name order: extra.jpg, other.jpg, parent.jpg (the extra bag comes in before its parent).
      window.__fake.claudeReply({ jobNumber: null, parts: null, reason: null, requester: null, parentMr: '000130' }, { notTag: true }, {});
    }, [parent, extra, other]);
    await me(page, '[data-open-tag-photos]');
    await page.click('[data-tag-add]');
    await until(page, () => window.__fake.doc('mrRequests/MR-000131').then((d) => d && d.status === 'extra'));
    const docs = await page.evaluate(async () => Promise.all(['MR-000130', 'MR-000131', 'MR-000132'].map((id) => window.__fake.doc(`mrRequests/${id}`))));
    const byId = Object.fromEntries(docs.filter(Boolean).map((d) => [d.mr, d]));
    assert.ok(byId['MR-000130'] && byId['MR-000131'] && byId['MR-000132'], JSON.stringify(Object.keys(byId)));
    assert.deepEqual([byId['MR-000131'].status, byId['MR-000131'].parent], ['extra', 'MR-000130']);
    assert.match(await page.textContent('[data-tag-others]'), /IMG_9\.HEIC.*Most Compatible/s);
    // The "not a tag" photo waits; Not a request files it away.
    await page.click('[data-tag-row="MR-000132"]');
    assert.match(await page.textContent('[data-tag-problems]'), /doesn't look like a measurement request tag/);
    await page.click('[data-tag-dismiss]');
    await until(page, () => window.__fake.doc('mrRequests/MR-000132').then((d) => d.status === 'dismissed'));
    await page.click('[data-tag-list="extra"]');
    assert.match(await page.textContent('[data-tag-extra-done]'), /Extra bag of MR-000130/);
  },
  'Settings: save and test this PC\'s key; without a key nothing is read': async ({ open, shot, assert }) => {
    const page = await open();
    await page.evaluate(() => window.__fake.putPhoto('a.jpg', 'AAAA'));
    await me(page, '[data-tab="settings"]');
    await page.waitForSelector('[data-set-sec="claude"]');
    await page.fill('[data-claude-key]', 'not-a-key');
    await page.click('[data-claude-save]');
    assert.match(await page.textContent('[data-claude-msg]'), /doesn't look like a Claude API key/);
    await page.fill('[data-claude-key]', 'sk-ant-api03-test0000000000000000000000');
    await page.click('[data-claude-save]');
    await page.waitForSelector('[data-claude-has-key]');
    assert.match(await page.textContent('[data-claude-msg]'), /Saved and tested/);
    await shot(page, 'tag-photos-settings');
    await page.click('[data-claude-remove]');
    await page.waitForSelector('[data-claude-key]');
    assert.equal(await page.evaluate(() => window.__fake.claude.hasKey), false);
  },
  'a technician sees Tag photos and the bar, but their PC doesn\'t read photos': async ({ open, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await page.evaluate(() => window.__fake.write('set', 'mrRequests/MR-000140', { mr: 'MR-000140', status: 'check', fields: { jobNumber: '9999', parts: '4', reason: 'Re-check', requester: 'Sam', shots: '', dateRun: '', dateDroppedOff: '', parentMr: '' }, unsure: [], photos: [], readAt: '2026-12-02T10:00:00Z', taskIds: [] }));
    await page.waitForSelector('[data-tag-bar]');
    assert.match(await page.textContent('[data-tag-bar]'), /1 tag photo to check/);
    await page.click('[data-tag-bar]');
    assert.match(await page.textContent('[data-tag-inbox]'), /read by the lab lead’s PC/);
    assert.equal(await page.locator('[data-tag-run]').count(), 0);
    assert.match(await page.textContent('[data-tag-problems]'), /Job 9999 isn't in the Job library yet/);
  },
};
