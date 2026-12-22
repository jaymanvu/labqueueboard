// Tag photos: photos in the inbox are read (QR on the PC, handwriting by a pretend Claude), clean ones go to
// Unassigned by themselves, the rest wait in Tag photos → To check with the photo beside the fields.
import { stickerHtml, STICKER_CSS, tagHtml, TAG_CSS } from '../../src/core/mrTags.js';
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
async function until(page, fn, arg, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg)) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${fn}`);
}
/** A photo with no tag in it (a grey bench and a white sheet). */
async function blankPhoto(page) {
  const p = await page.context().newPage();
  await p.setContent('<body style="margin:0;background:#8a8f96"><div id=b style="width:420px;height:300px;padding:40px"><div style="background:#fff;height:100%"></div></div></body>');
  const buf = await p.locator('#b').screenshot({ type: 'jpeg', quality: 85 });
  await p.close();
  return buf.toString('base64');
}

/** A JPEG "photo" of several filled-in tags laid out together, each turned a little differently. */
async function bulkPhoto(page, numbers) {
  const p = await page.context().newPage();
  const turn = [-4, 3, -2, 6, 0, -6];
  const tags = numbers.map((n, i) => `<div style="transform:rotate(${turn[i % turn.length]}deg)">${tagHtml(n).replace('Job number<i></i>', `Job number<i><span class="hw">${4400 + n}</span></i>`)}</div>`).join('');
  await p.setContent(`<!DOCTYPE html><html><head><style>${TAG_CSS} body{margin:0;background:#9a9890}
    .bench{display:grid;grid-template-columns:repeat(2,100mm);gap:14mm 10mm;padding:16mm;width:max-content}
    .hw{font:italic 15px cursive;color:#1d3fa8;padding-left:4px}</style></head><body><div class="bench mrs">${tags}</div></body></html>`);
  const box = await p.locator('.bench').boundingBox();
  await p.setViewportSize({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
  const buf = await p.locator('.bench').screenshot({ type: 'jpeg', quality: 88 });
  await p.close();
  return buf.toString('base64');
}

/** A "photo" of made-up production tags (CMM Request, about 150 × 80 mm) side by side, each with its sticker stuck on crooked. */
async function productionPhoto(page, numbers) {
  const p = await page.context().newPage();
  const spots = [['right:4mm;bottom:3mm', 9], ['left:6mm;bottom:4mm', -12], ['right:30mm;top:2mm', 4]];
  const cards = numbers.map((n, i) => `<div class="card" style="transform:rotate(${[3, -2, 1][i % 3]}deg)"><h3>CMM Request</h3>
    <p>Part #: <u>P-100 &amp; P-101 / 2238</u> &nbsp; Rev Level: <u>103</u></p><p>Start of Production Run: <u>12-21-26</u></p>
    <p>Sample Date: <u>12-22-26</u> &nbsp; Time: <u>7 30</u> (am) / pm</p><p>[ ] F/O &nbsp; [X] I/P &nbsp; [ ] L/O</p>
    <div class="mrs" style="position:absolute;${spots[i % 3][0]};transform:rotate(${spots[i % 3][1]}deg)">${stickerHtml(n)}</div></div>`).join('');
  await p.setContent(`<!DOCTYPE html><html><head><style>${STICKER_CSS} body{margin:0;background:#9a9890}.bench{display:grid;gap:12mm;padding:12mm;width:max-content}
    .card{position:relative;width:150mm;height:80mm;background:#fff;border:.5mm solid #111;padding:3mm;box-sizing:border-box;font:14px Arial}.card p{margin:3mm 0}</style></head><body><div class="bench">${cards}</div></body></html>`);
  const box = await p.locator('.bench').boundingBox();
  await p.setViewportSize({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
  const buf = await p.locator('.bench').screenshot({ type: 'jpeg', quality: 88 });
  await p.close();
  return buf.toString('base64');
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
  'a clean photo of a job with setups makes an Atos and a CMM card; setups not needed are unticked on the card': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1', setups: '1' });
    const photo = await tagPhoto(page, 161, { ...HAND, jobNumber: '6100' });
    await page.evaluate((b64) => { window.__fake.putPhoto('IMG_0500.jpg', b64); window.__fake.claudeReply({ jobNumber: '6100' }); }, photo);
    await me(page, '[data-open-tag-photos]');
    await read(page);
    const req = await page.evaluate(() => window.__fake.doc('mrRequests/MR-000161'));
    assert.deepEqual([req.status, req.taskIds.length], ['added', 2]);
    await page.click('[data-tag-list="added"]');
    assert.match(await page.textContent('[data-tag-added]'), /as 2 cards/);
    assert.deepEqual((await page.$$eval('[data-tag-open-task]', (els) => els.map((e) => e.textContent.trim()))), ['Open the Atos card', 'Open the CMM card']);
    await shot(page, 'tag-photos-setups');
    await page.click(`[data-tag-open-task="${req.taskIds[1]}"]`);
    await page.waitForSelector('[data-dialog="card"] [data-setup-list]');
    await page.click('[data-change-setups]');
    const boxes = page.locator('[data-edit-setup]');
    assert.equal(await boxes.count(), 3);
    for (let i = 0; i < 3; i++) await boxes.nth(i).uncheck();
    assert.ok(await page.isDisabled('[data-save-setups]'), 'at least one stays');
    assert.match(await page.textContent('[data-setups-none]'), /delete this card/);
    await boxes.nth(1).check();
    await shot(page, 'card-change-setups');
    await page.click('[data-save-setups]');
    await page.waitForFunction(() => document.querySelectorAll('[data-setup-list] [data-setup]').length === 1);
    const t = await page.evaluate((id) => window.__fake.doc(`tasks/${id}`), req.taskIds[1]);
    assert.deepEqual([t.machine, t.machineKind, t.setups.length, t.mr], ['Unassigned', 'cmm', 1, 'MR-000161']);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-unassigned] [data-kind="atos"]');
    assert.equal(await page.locator('[data-unassigned] [data-kind]').count(), 2);
    await shot(page, 'tag-setups-unassigned');
    // A running card's setups are fixed.
    await page.click('[data-task="s2"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"] [data-setup-list]');
    assert.equal(await page.locator('[data-change-setups]').count(), 0);
  },
  'an unclear reading waits: the photo beside the fields, then Add to Unassigned with the form filled in': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const photo = await tagPhoto(page, 124, { ...HAND, parts: '18' });
    await page.evaluate((b64) => { window.__fake.putPhoto('IMG_0413.jpg', b64); window.__fake.claudeReply({ parts: '18', unsure: ['parts'], note: 'Parts written over: 16 or 18.', dueDate: '2026/12/30', dueDateIso: '2026-12-30' }); }, photo);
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
    assert.equal(await page.inputValue('[data-dialog="add"] input[name="neededBy"]'), '2026-12-30', 'Needed by from the Due date');
    await shot(page, 'tag-photos-add-form');
    await page.click('[data-dialog="add"] [data-submit]');
    await page.waitForFunction(() => !document.querySelector('[data-dialog="add"]'));
    const req = await page.evaluate(() => window.__fake.doc('mrRequests/MR-000124'));
    assert.equal(req.status, 'added');
    assert.equal(req.fields.parts, '16');
    const task = await page.evaluate((id) => window.__fake.doc(`tasks/${id}`), req.taskIds[0]);
    assert.deepEqual([task.machine, task.mr, task.parts, task.neededBy], ['Unassigned', 'MR-000124', 16, '2026-12-30']);
    assert.equal(await page.locator('[data-tag-bar]').count(), 0, 'nothing left to check');
  },
  'extra bags, a photo that isn\'t a request, Add photos and a HEIC photo': async ({ open, assert }) => {
    const page = await open({ claudeKey: '1' });
    const parent = await tagPhoto(page, 130);
    const extra = await tagPhoto(page, 131, { jobNumber: '', shots: '', parts: '', requester: '', dateRun: '', dateDroppedOff: '' }, '');
    const other = await blankPhoto(page);
    // Read in the order added: extra.jpg, other.jpg, parent.jpg (the extra bag comes in before its parent).
    await page.evaluate(() => window.__fake.claudeReply({ jobNumber: null, parts: null, reason: null, requester: null, parentMr: '000130' }, { notTag: true }, {}));
    await page.evaluate(() => window.__fake.putPhoto('IMG_9.HEIC', 'AAAA'));
    await me(page, '[data-open-tag-photos]');
    const file = (name, b64) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
    await page.setInputFiles('[data-tag-file]', [file('extra.jpg', extra), file('other.jpg', other), file('parent.jpg', parent)]);
    await page.waitForFunction(() => document.querySelectorAll('[data-tag-pending-item]').length === 3);
    await page.click('[data-tag-pending-read]');
    await until(page, () => window.__fake.doc('mrRequests/MR-000131').then((d) => d && d.status === 'extra'));
    const docs = await page.evaluate(async () => Promise.all(['MR-000130', 'MR-000131'].map((id) => window.__fake.doc(`mrRequests/${id}`))));
    const byId = Object.fromEntries(docs.filter(Boolean).map((d) => [d.mr, d]));
    assert.ok(byId['MR-000130'] && byId['MR-000131'], JSON.stringify(Object.keys(byId)));
    assert.deepEqual([byId['MR-000131'].status, byId['MR-000131'].parent], ['extra', 'MR-000130']);
    assert.match(await page.textContent('[data-tag-others]'), /IMG_9\.HEIC.*Most Compatible/s);
    // The photo with no tag (no QR code, nothing read) waits; Not a request files it away.
    const row = page.locator('[data-tag-row^="photo-"]');
    const id = await row.getAttribute('data-tag-row');
    await row.click();
    assert.match(await page.textContent('[data-tag-problems]'), /doesn't look like a measurement request tag/);
    await page.click('[data-tag-dismiss]');
    await until(page, (i) => window.__fake.doc(`mrRequests/${i}`).then((d) => d.status === 'dismissed'), id);
    await page.click('[data-tag-list="extra"]');
    assert.match(await page.textContent('[data-tag-extra-done]'), /Extra bag of MR-000130/);
  },
  'bulk: one photo of four tags becomes four requests, each with the number from its own QR code': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const photo = await bulkPhoto(page, [151, 152, 153, 154]);
    await page.evaluate((b64) => {
      window.__fake.putPhoto('bulk.jpg', b64);
      // Answers in the order of the close-ups; the third tag is an extra bag of the first.
      window.__fake.claudeReply({}, {}, { jobNumber: null, parts: null, reason: null, requester: null, parentMr: '151' }, { jobNumber: '9999' });
    }, photo);
    await me(page, '[data-open-tag-photos]');
    await read(page);
    const call = (await page.evaluate(() => window.__fake.claude.calls))[0];
    assert.deepEqual([...call.crops].sort(), ['MR-000151', 'MR-000152', 'MR-000153', 'MR-000154'], 'a close-up for every tag, found by its QR code');
    const docs = await page.evaluate(async () => Promise.all(['MR-000151', 'MR-000152', 'MR-000153', 'MR-000154'].map((id) => window.__fake.doc(`mrRequests/${id}`))));
    assert.ok(docs.every(Boolean), 'one request per tag');
    assert.ok(docs.every((d) => d.mrFrom === 'qr' && d.photos[0].tags === 4));
    assert.equal(new Set(docs.map((d) => d.photos[0].path)).size, 1, 'one shared photo');
    // Which request got which answer depends on the order the codes were found; each is still the right kind.
    const kinds = docs.map((d) => d.status).sort();
    assert.ok(kinds.includes('extra') || kinds.filter((k) => k === 'check').length >= 1, kinds.join());
    await page.click('[data-tag-list="added"]');
    await page.waitForSelector('[data-tag-where]');
    assert.match(await page.textContent('[data-tag-where]'), /4 tags in this photo · this one: tag \d/);
    // The tag's own close-up first, the whole photo a click away.
    assert.equal(await page.getAttribute('[data-tag-view="tag"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-tag-img]');
    const closeUp = await page.$eval('[data-tag-img]', (img) => img.naturalWidth / img.naturalHeight);
    assert.ok(Math.abs(closeUp - 110 / 90) < 0.02, `a tag close-up is 110 × 90 mm (${closeUp})`);
    await shot(page, 'tag-photos-bulk');
    const closeSrc = await page.getAttribute('[data-tag-img]', 'src');
    await page.click('[data-tag-view="whole"]');
    await page.waitForFunction((s) => { const i = document.querySelector('[data-tag-img]'); return i && i.getAttribute('src') !== s; }, closeSrc);
    assert.equal(await page.getAttribute('[data-tag-img]', 'src'), `data:image/jpeg;base64,${photo}`, 'the whole photo');
  },
  'drag photos in or paste them: they wait in Ready to add until Read; HEIC and web links are explained': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const a = await tagPhoto(page, 161);
    const b = await tagPhoto(page, 162);
    const wrong = await blankPhoto(page);
    await me(page, '[data-open-tag-photos]');
    await page.waitForSelector('[data-tag-drop]');
    const inbox = () => page.evaluate(() => [...window.__fake.files.keys()].filter((k) => /^inbox\//.test(k)));
    // Drop: a photo and a HEIC, as File Explorer would hand them over.
    await page.evaluate(([b64]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'IMG_2001.jpg', { type: 'image/jpeg' }));
      dt.items.add(new File([new Uint8Array([1, 2, 3])], 'IMG_2002.HEIC', { type: 'image/heic' }));
      const el = document.querySelector('[data-dialog="tag-photos"]');
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [a]);
    await page.waitForSelector('[data-tag-pending-item="IMG_2001.jpg"]');
    assert.match(await page.textContent('[data-tag-drop-msg]'), /IMG_2002\.HEIC: HEIC can't be read.*Most Compatible/);
    // Paste: a copied picture (no name), then a wrong one, which is removed before reading.
    for (const pic of [b, wrong]) {
      await page.evaluate(([b64]) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], '', { type: 'image/jpeg' }));
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, [pic]);
    }
    await page.waitForFunction(() => document.querySelectorAll('[data-tag-pending-item]').length === 3);
    assert.deepEqual(await inbox(), [], 'nothing goes to the inbox before Read');
    assert.equal(await page.evaluate(() => window.__fake.claude.calls.length), 0);
    assert.match(await page.textContent('[data-tag-pending-read]'), /Read 3 photos/);
    await shot(page, 'tag-photos-pending');
    await page.locator('[data-tag-pending-item] [data-tag-pending-remove]').nth(2).click();
    assert.match(await page.textContent('[data-tag-pending-read]'), /Read 2 photos/);
    await page.click('[data-tag-pending-read]');
    await until(page, () => Promise.all([window.__fake.doc('mrRequests/MR-000161'), window.__fake.doc('mrRequests/MR-000162')]).then((d) => d.every(Boolean)));
    assert.equal(await page.locator('[data-tag-pending]').count(), 0);
    assert.match(await page.textContent('[data-tag-drop-msg]'), /2 photos added to the inbox and being read/);
    assert.equal(await page.evaluate(() => window.__fake.claude.calls.length), 2, 'the removed photo was never sent');
    const files = await page.evaluate(() => [...window.__fake.files.keys()].filter((k) => /^(inbox|photos)\//.test(k)));
    assert.ok(files.some((f) => /^photos\/.*-IMG_2001\.jpg$/.test(f)) && files.some((f) => /^photos\/.*-pasted\.jpg$/.test(f)), files.join());
    assert.ok(!files.some((f) => /\.part$|HEIC/i.test(f)), 'no half-written or HEIC files left behind');
    // A picture dragged from a web page brings only its address.
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/uri-list', 'https://example.com/tag.jpg');
      document.querySelector('[data-dialog="tag-photos"]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => /link to a picture/.test(document.querySelector('[data-tag-drop-msg]')?.textContent || ''));
  },
  'the tag number shows beside its task: running and waiting cards, My tasks, extra bags, and uncut in a narrow column': async ({ open, shot, assert }) => {
    const label = async (page) => {
      await page.evaluate(async () => {
        const w = window.__fake.write;
        await w('update', 'tasks/q1', { mr: 'MR-000002' });
        await w('update', 'tasks/q3', { mr: 'MR-000014', reason: 'Other', reasonOther: 'Customer parts for A to B comparison after the gate change' });
        const fields = { jobNumber: '2238', parts: '8' };
        await w('set', 'mrRequests/MR-000002', { mr: 'MR-000002', status: 'added', taskIds: ['q1'], fields, photos: [], readAt: '2026-12-02T09:00:00Z' });
        await w('set', 'mrRequests/MR-000008', { mr: 'MR-000008', status: 'extra', parent: 'MR-000002', taskIds: [], fields: { parentMr: 'MR-000002' }, photos: [], readAt: '2026-12-02T09:01:00Z' });
      });
      await page.waitForSelector('[data-mr-chip="MR-000014"]');
    };
    const page = await open();
    await label(page);
    assert.equal(await page.locator('[data-mr-chip]').count(), 2, 'only tasks with a tag have a label');
    assert.equal(await page.textContent('[data-task="q1"] [data-mr-chip] [aria-hidden]'), 'MR-000002 +1');
    assert.equal(await page.getAttribute('[data-task="q1"] [data-mr-chip]', 'title'), 'MR tag MR-000002, extra bag: MR-000008');
    await shot(page, 'mr-chip-board');
    // The reason is cut, never the label; in a narrow column the label goes under the parts line, so the parts still show.
    for (const width of [1440, 1000]) {
      await page.setViewportSize({ width, height: 1000 });
      const r = await page.evaluate(() => {
        const row = document.querySelector('[data-task="q3"]');
        const chip = row.querySelector('[data-mr-chip]');
        const box = (e) => e.getBoundingClientRect();
        return { cut: chip.scrollWidth > chip.clientWidth + 1, right: box(chip).right, side: box(row.querySelector('.rside')).left, meta: box(row.querySelector('.card-sub')), left: box(chip).left, top: box(chip).top };
      });
      assert.ok(!r.cut && r.right <= r.side + 0.5, `${width}: ${JSON.stringify(r)}`);
      assert.ok(r.meta.right <= r.left || r.meta.bottom <= r.top, `${width}: beside or under the parts line, never over it`);
      assert.ok(r.meta.width > 60, `${width}: the parts still show (${r.meta.width} px)`);
    }
    await shot(page, 'mr-chip-narrow');
    const team = await open({ role: 'team', taskList: '0' });
    await label(team);
    assert.equal(await team.locator('[data-my] [data-mr-chip]').count(), 2);
    await shot(team, 'mr-chip-team');
  },
  'production tags: the PRD sticker is found wherever it sits; the check goes to Unassigned, an unmarked one waits': async ({ open, shot, assert }) => {
    const page = await open({ claudeKey: '1' });
    const photo = await productionPhoto(page, [1, 2, 3]);
    await page.evaluate((b64) => {
      const tag = (n, over = {}) => ({ mrNumber: `PRD-00000${n}`, where: `tag ${n}`, jobNumber: '2238', runStart: '12-21-26', sampleDate: '12-22-26', sampleTime: '7:30 am', checkType: 'IP', unsure: [], note: '', ...over });
      window.__fake.putPhoto('prod.jpg', b64);
      window.__fake.claudeReply({ tags: [], productionTags: [tag(1), tag(2, { checkType: 'FO' }), tag(3, { checkType: 'none' })] });
    }, photo);
    await me(page, '[data-open-tag-photos]');
    await read(page);
    const call = (await page.evaluate(() => window.__fake.claude.calls))[0];
    assert.deepEqual([...call.crops].sort(), ['PRD-000001', 'PRD-000002', 'PRD-000003']);
    await page.waitForSelector('[data-tag-detail="PRD-000003"] [data-tag-img]');
    assert.match(await page.textContent('[data-tag-problems]'), /First-off, In-process or Last-off/);
    assert.deepEqual(await page.$$eval('[data-tag-field]', (els) => els.map((e) => e.dataset.tagField)), ['jobNumber', 'checkType', 'runStart', 'sampleDate', 'sampleTime'], 'only the production fields');
    assert.equal(await page.locator('[data-tag-extra]').count(), 0, 'no extra bags for production tags');
    await shot(page, 'prd-check');
    await page.selectOption('[data-tag-field="checkType"] select', 'LO');
    await page.click('[data-tag-unassigned]');
    await page.waitForSelector('[data-dialog="add"] [data-add-from-mr]');
    assert.equal(await page.inputValue('[data-dialog="add"] input[name="job"]'), '2238');
    await page.click('[data-dialog="add"] [data-submit]');
    await page.waitForFunction(() => !document.querySelector('[data-dialog="add"]'));
    const doc = await page.evaluate(() => window.__fake.doc('mrRequests/PRD-000003'));
    assert.deepEqual([doc.status, doc.kind, doc.fields.checkType], ['added', 'prd', 'LO']);
    const task = await page.evaluate((id) => window.__fake.doc(`tasks/${id}`), doc.taskIds[0]);
    assert.deepEqual([task.mr, task.parts, task.reasonOther], ['PRD-000003', 4, 'Last-off']);
    assert.equal(await page.locator('[data-unassigned] [data-mr-chip^="PRD-"]').count(), 3);
    assert.ok(await page.$$eval('[data-unassigned] .card-sub', (els) => els.every((e) => getComputedStyle(e).whiteSpace === 'normal' && e.scrollWidth <= e.clientWidth + 1)), 'the check is never cut');
    await page.waitForTimeout(600); // the cards slide into place
    await shot(page, 'prd-unassigned');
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
