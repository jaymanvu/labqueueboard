import { wholeBoard } from './menus.mjs';
// 1.14.0: each person's own space: buckets, Customize, My day; everyone else keeps the standard layout.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const until = async (page, p, fn) => { let d; for (let i = 0; i < 50; i += 1) { d = await doc(page, p); if (d && fn(d)) return d; await page.waitForTimeout(100); } throw new Error(`never: ${p} ${JSON.stringify(d)}`); };
const text = async (l) => (await l.textContent()).replace(/\s+/g, ' ').trim();
const team = async (open, viewport) => { const page = await open({ role: 'team', seed: 'busy' }, viewport); page.setDefaultTimeout(5000); return page; };
const mainIds = (page) => page.$$eval('[data-my-tasks] [data-my]', (e) => e.map((x) => x.dataset.my));
const inBucket = (page, name) => page.locator('[data-bucket]', { has: page.locator('h4', { hasText: name }) }).locator('[data-bucket-task]').evaluateAll((e) => e.map((x) => x.dataset.bucketTask));
const names = (page) => page.$$eval('[data-bucket] h4', (e) => e.map((x) => x.textContent));
const newBucket = async (page, name, n = 0) => {
  await page.locator('[data-new-bucket]').first().click(); await page.fill('input[name="bucketName"]', name);
  for (let i = 0; i < n; i += 1) await page.locator('input[name="bucketTask"]').nth(i).check();
  await page.click('[data-save-bucket]'); await page.waitForSelector('[data-dialog="bucket"]', { state: 'detached' });
};
const customize = async (page, ...sels) => { await page.click('[data-customize]'); for (const s of sels) { await page.click(s); await page.waitForTimeout(80); } await page.click('[data-lay-done]'); };
const drag = async (page, from, to, { dy = 0.5 } = {}) => {
  await page.locator(from).scrollIntoViewIfNeeded();
  // A card that just moved is first held at its old place, then slides: measure once nothing is on its way any more.
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-flip]')].some((e) => e.style.transform || e.classList.contains('flipping')));
  const a = await page.locator(from).boundingBox(); const b = await page.locator(to).boundingBox();
  await page.mouse.move(a.x + Math.min(200, a.width / 2), a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + 210, a.y + a.height / 2 + 12, { steps: 4 });
  if (!(await page.evaluate(() => document.body.classList.contains('is-dragging')))) throw new Error(`the drag of ${from} did not start`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * dy, { steps: 10 }); await page.waitForTimeout(80); await page.mouse.up();
};

export const tests = {
  'nothing changes for someone who changed nothing': async ({ open, shot, assert }) => {
    const page = await team(open);
    assert.equal(await page.locator('.my-split, [data-bucket], [data-in-bucket], [data-my-menu]').count(), 0);
    assert.ok(await page.locator('[data-my-section="next"]').count());
    assert.equal(await doc(page, 'layouts/alex'), null);
    await shot(page, 'personal-standard');
  },
  'a bucket holds tasks that also stay in the main bucket, and removing it keeps them': async ({ open, shot, assert }) => {
    const page = await team(open);
    const before = await mainIds(page);
    await newBucket(page, 'PPAP week', 2);
    assert.deepEqual(await mainIds(page), before, 'the main bucket is the same');
    const held = await inBucket(page, 'PPAP week');
    assert.equal(held.length, 2);
    assert.equal(await page.locator(`[data-my-tasks] [data-my] [data-in-bucket]`).count() + 0 > 0, true);
    await newBucket(page, 'Audit prep');
    await shot(page, 'personal-buckets');
    // The same name twice is refused in words.
    await page.locator('[data-new-bucket]').first().click(); await page.fill('input[name="bucketName"]', 'ppap WEEK'); await page.click('[data-save-bucket]');
    assert.match(await page.textContent('[data-dialog="bucket"] [data-form-error]'), /already have/);
    await page.keyboard.press('Escape');
    const other = before.find((id) => !held.includes(id));
    // By menu, then dragged on, then dragged back to the main bucket.
    await page.click(`[data-my="${other}"] [data-my-menu]`);
    await page.locator('[data-put-bucket]', { hasText: 'Audit prep' }).click();
    await until(page, 'layouts/alex', (d) => d.tasks[other]);
    await drag(page, `[data-bucket-task="${other}"]`, '[data-bucket]:has(h4:text("PPAP week"))');
    await page.waitForFunction((id) => document.querySelector(`[data-bucket-task="${id}"]`)?.closest('[data-bucket]').querySelector('h4').textContent === 'PPAP week', other);
    await page.evaluate(() => scrollTo(0, 0));
    await drag(page, `[data-bucket-task="${other}"]`, '[data-my-section="next"] .my-rows');
    await until(page, 'layouts/alex', (d) => !d.tasks[other]);
    assert.deepEqual(await mainIds(page), before);
    // From the main bucket into one.
    await drag(page, '[data-my-section="next"] [data-my] >> nth=0', '[data-bucket]:has(h4:text("Audit prep"))');
    await page.waitForFunction(() => document.querySelectorAll('[data-bucket]')[1].querySelector('[data-bucket-task]'));
    await page.locator('[data-bucket-menu]').first().click(); await page.click('[data-bucket-remove]');
    assert.match(await page.textContent('.menu-confirm'), /stay in your main bucket/);
    await page.click('[data-confirm-bucket-gone]');
    await page.waitForFunction(() => document.querySelectorAll('[data-bucket]').length === 1);
    assert.deepEqual(await mainIds(page), before, 'no task went with it');
  },
  'buckets move by dragging or by menu; a pinned one keeps its place': async ({ open, shot, assert }) => {
    const page = await team(open);
    for (const n of ['One', 'Two', 'Three']) await newBucket(page, n);
    assert.deepEqual(await names(page), ['One', 'Two', 'Three']);
    await page.locator('[data-bucket]:has(h4:text("Two")) [data-pin]').click();
    await page.waitForSelector('[data-bucket][data-pinned="true"]');
    assert.equal(await page.locator('[data-pinned="true"] [data-bucket-grip]').count(), 0);
    const g = await page.locator('[data-bucket]:has(h4:text("Three")) [data-bucket-grip]').boundingBox(); const to = await page.locator('[data-bucket]:has(h4:text("One"))').boundingBox();
    await page.mouse.move(g.x + 10, g.y + 10); await page.mouse.down(); await page.mouse.move(g.x + 10, g.y - 20, { steps: 4 }); await page.mouse.move(g.x + 10, to.y + 10, { steps: 10 });
    await shot(page, 'personal-move'); await page.mouse.up();
    await until(page, 'layouts/alex', (d) => { const b = d.buckets; return b[d.order[0]].name === 'Three' && b[d.order[1]].name === 'Two'; });
    assert.deepEqual(await names(page), ['Three', 'Two', 'One']);
    await page.locator('[data-bucket]:has(h4:text("Three")) [data-bucket-menu]').click(); await page.click('[data-bucket-down]');
    await page.waitForFunction(() => document.querySelector('[data-bucket] h4').textContent === 'One');
    assert.deepEqual(await names(page), ['One', 'Two', 'Three']);
  },
  'Customize: groups, rows, My day, by hand, and back to standard': async ({ open, shot, assert }) => {
    const page = await team(open);
    const before = await mainIds(page);
    await page.click('[data-customize]'); await page.click('[data-lay="group:due"]'); await page.waitForSelector('[data-lay="group:due"][aria-pressed="true"]');
    await shot(page, 'personal-customize'); await page.click('[data-lay-done]');
    assert.equal(await page.locator('[data-my-section="next"]').count(), 0);
    // Grouped, all of them show: there is no "Show all" to press.
    const all = await mainIds(page);
    assert.ok(before.every((id) => all.includes(id)) && String(all.length) === (await page.textContent('[data-team-view="mine"]')).replace(/\D/g, ''), 'every task is still there');
    await customize(page, '[data-lay="group:job"]', '[data-lay="compact:true"]', '[data-lay-show="notes"]', '[data-lay-day]', '[data-lay-color="#127A6B"]');
    await page.locator('.my-rows [data-my]').last().locator('[data-my-menu]').click(); await page.click('[data-my-day]');
    await page.waitForSelector('[data-my-section="day"] [data-my]');
    await shot(page, 'personal-job-day');
    assert.deepEqual((await mainIds(page)).sort(), [...all].sort());
    await customize(page, '[data-lay="group:std"]', '[data-lay="sort:hand"]', '[data-lay-day]');
    const rows = '[data-my-section="next"] [data-my]';
    const ids = await page.$$eval(rows, (e) => e.map((x) => x.dataset.my));
    assert.ok(ids.length >= 2);
    await page.locator(rows).nth(1).locator('[data-my-menu]').click(); await page.click('[data-hand-up]');
    await page.waitForFunction(([s, id]) => document.querySelector(s).dataset.my === id, [rows, ids[1]]);
    await page.keyboard.press('Escape');
    await drag(page, `${rows} >> nth=0`, `${rows} >> nth=1`, { dy: 0.9 });
    await page.waitForFunction(([s, id]) => document.querySelector(s).dataset.my === id, [rows, ids[0]]);
    await customize(page, '[data-lay-reset]');
    assert.deepEqual(await mainIds(page), before);
    assert.equal(await page.locator('.compact-rows, .tinted').count(), 0);
  },
  'other people’s screens stay standard: the board, the preview and the shared Task List; the lead has My list': async ({ open, shot, assert }) => {
    const page = await team(open);
    await wholeBoard(page);
    const col = () => page.$$eval('[data-team-tasklist] [data-row]', (e) => e.map((x) => x.dataset.row));
    const was = await col();
    await page.click('[data-team-view="mine"]').catch(() => page.keyboard.press('Escape'));
    await newBucket(page, 'Mine alone', 1);
    await customize(page, '[data-lay="sort:job"]');
    await wholeBoard(page);
    assert.deepEqual(await col(), was); assert.equal(await page.locator('[data-in-bucket]').count(), 0);
    const lead = await open({ role: 'admin', seed: 'busy' });
    // "Preview as Alex" is the standard page, even when Alex has a layout of their own.
    await lead.evaluate((d) => window.__fake.write('set', 'layouts/alex', d), { group: 'reason', compact: true, buckets: { x: { name: 'Mine alone', color: '#1F5FD1', pin: false } }, tasks: { l1: 'x' } });
    await lead.click('[data-me-menu]'); await lead.click('[data-preview="team"]');
    await lead.selectOption('[data-preview-person]', 'alex'); await lead.waitForSelector('[data-my-section="next"]');
    assert.equal(await lead.locator('.compact-rows, [data-bucket], [data-in-bucket], [data-customize], [data-new-bucket], [data-my-menu]').count(), 0);
    await lead.click('[data-exit-preview]'); await lead.waitForSelector('[data-tab="tasklist"]');
    await lead.click('[data-tab="tasklist"]');
    const std = await lead.$$eval('[data-item]', (e) => e.map((x) => x.dataset.item));
    await lead.click('[data-tl-view="mine"]'); await lead.waitForSelector('[data-task-list="mine"]');
    await newBucket(lead, 'For Friday', 1);
    await customize(lead, '[data-lay="group:reason"]');
    await shot(lead, 'personal-lead');
    await lead.click('[data-tl-view="todo"]');
    assert.deepEqual(await lead.$$eval('[data-item]', (e) => e.map((x) => x.dataset.item)), std);
    assert.equal(await lead.locator('[data-in-bucket]').count(), 0);
  },
  'on a tablet the buckets come below and everything is big enough to touch': async ({ open, shot, assert }) => {
    const page = await team(open, { width: 834, height: 1112 });
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await newBucket(page, 'PPAP week', 2);
    const small = await page.$$eval('.bucket button, .bucket .go', (els) => els.map((e) => [e.className, e.getBoundingClientRect()]).filter(([c, r]) => !/card-open/.test(c) && (r.width < 47.5 || r.height < 47.5)).map(([c]) => c));
    assert.deepEqual(small, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, 'personal-tablet');
  },
};
