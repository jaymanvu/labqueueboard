// Print MR tags…: the admin and technicians print numbered tags (or save a PDF); each run is recorded so the next one
// starts after it, repeats need "These replace lost or damaged tags", and a cancelled print records nothing.
import { me } from './menus.mjs';

const runs = (page) => page.evaluate(() => window.__fake.count('mrBatches'));

export const tests = {
  'admin: print the first sheet, then save a PDF of the next two': async ({ open, shot, assert }) => {
    const page = await open();
    await me(page, '[data-open-mr-tags]');
    await page.waitForSelector('[data-dialog="mr-tags"]');
    assert.equal(await page.inputValue('[data-mr-start]'), '1');
    assert.match(await page.textContent('[data-mr-run]'), /MR-000001 to MR-000006 · 6 tags on 1 sheet/);
    assert.match(await page.textContent('[data-mr-recent]'), /No tags printed yet/);
    // The preview tag is drawn at its printed size: 100 × 80 mm (96 px to the inch).
    const box = await page.locator('.mr-preview .mt-tag').boundingBox();
    assert.ok(Math.abs(box.width - 377.95) < 1 && Math.abs(box.height - 302.36) < 1, `preview ${box.width} × ${box.height}`);
    assert.match(await page.textContent('.mr-preview .mt-tag'), /MR-000001/);
    await shot(page, 'mr-tags-dialog');
    await page.click('[data-mr-print]');
    await page.waitForSelector('[data-mr-done]');
    let calls = await page.evaluate(() => window.__fake.tags);
    assert.deepEqual(calls.map((c) => [c.mode, c.tags, c.first]), [['print', 6, 'MR-000001']]);
    assert.equal(await runs(page), 1);
    assert.equal(await page.inputValue('[data-mr-start]'), '7');
    assert.match(await page.textContent('[data-mr-done]'), /The next run starts at MR-000007/);
    await page.fill('[data-mr-sheets]', '2');
    await page.click('[data-mr-pdf]');
    await page.waitForSelector('[data-mr-done]');
    calls = await page.evaluate(() => window.__fake.tags);
    assert.deepEqual(calls.at(-1), { ...calls.at(-1), mode: 'pdf', tags: 12, first: 'MR-000007', defaultName: 'MR tags MR-000007 to MR-000018.pdf' });
    assert.match(await page.textContent('[data-mr-done]'), /Saved: MR-000007 to MR-000018 \(C:\/Users\/lab\/Documents\//);
    const recent = await page.$$eval('[data-mr-batch]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    assert.equal(recent.length, 2);
    assert.match(recent[0], /^MR-000007 – MR-000018 Wed 2 Dec, 10:42 am · /);
    await shot(page, 'mr-tags-printed');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="mr-tags"]').count(), 0);
  },
  'technician: prints from their menu; a cancelled print records nothing; repeats need replace': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await me(page, '[data-open-mr-tags]');
    await page.waitForSelector('[data-dialog="mr-tags"]');
    await page.evaluate(() => window.__fake.tagsResult({ ok: false, code: 'cancelled' }));
    await page.click('[data-mr-print]');
    await page.waitForFunction(() => !document.querySelector('[data-mr-print]').disabled);
    assert.equal(await runs(page), 0, 'cancelled: nothing recorded');
    assert.equal(await page.locator('[data-mr-error]').count(), 0);
    await page.click('[data-mr-print]');
    await page.waitForSelector('[data-mr-done]');
    assert.equal(await runs(page), 1);
    // Back to MR-000001: every number was printed, so Print waits for "These replace lost or damaged tags".
    await page.fill('[data-mr-start]', 'MR-000001');
    assert.match(await page.textContent('[data-mr-repeats]'), /All of these numbers were printed before\..*The next new number is MR-000007/s);
    assert.ok(await page.isDisabled('[data-mr-print]'));
    assert.ok(await page.isDisabled('[data-mr-pdf]'));
    await shot(page, 'mr-tags-repeat');
    await page.check('[data-mr-replace]');
    await page.click('[data-mr-print]');
    await page.waitForSelector('[data-mr-done]');
    assert.equal(await runs(page), 2);
    assert.match(await page.textContent('[data-mr-recent] li:first-child'), /MR-000001 – MR-000006.*Alex · reprint/s);
    assert.equal(await page.inputValue('[data-mr-start]'), '7');
    // A typo is caught before anything prints.
    await page.fill('[data-mr-start]', 'abc');
    assert.match(await page.textContent('[data-mr-run]'), /Enter the first MR number/);
    assert.ok(await page.isDisabled('[data-mr-print]'));
  },
  'an open dialog follows prints from another PC until a number is typed': async ({ open, assert }) => {
    const page = await open();
    await me(page, '[data-open-mr-tags]');
    assert.equal(await page.inputValue('[data-mr-start]'), '1');
    // Another PC records MR-000001 to MR-000012.
    await page.evaluate(() => window.__fake.write('set', 'mrBatches/other', { from: 1, to: 12, prefix: 'MR-', sheets: 2, at: '2026-12-02T10:40:00.000Z', by: 'sam', reprint: false }));
    await page.waitForFunction(() => document.querySelector('[data-mr-start]').value === '13');
    assert.match(await page.textContent('[data-mr-recent]'), /MR-000001 – MR-000012/);
    await page.fill('[data-mr-start]', '40');
    await page.evaluate(() => window.__fake.write('set', 'mrBatches/more', { from: 13, to: 18, prefix: 'MR-', sheets: 1, at: '2026-12-02T10:41:00.000Z', by: 'sam', reprint: false }));
    await page.waitForFunction(() => document.querySelectorAll('[data-mr-batch]').length === 2);
    assert.equal(await page.inputValue('[data-mr-start]'), '40', 'a typed number stays');
  },
  'a failed print says so and records nothing; the TV has no tag printing': async ({ open, assert }) => {
    const page = await open();
    await me(page, '[data-open-mr-tags]');
    await page.evaluate(() => window.__fake.tagsResult({ ok: false, code: 'failed', message: 'No printer' }));
    await page.click('[data-mr-print]');
    await page.waitForSelector('[data-mr-error]');
    assert.match(await page.textContent('[data-mr-error]'), /Couldn't print \(No printer\)\. Nothing was recorded\./);
    assert.equal(await runs(page), 0);
    const tv = await open({ role: 'tv' });
    assert.equal(await tv.locator('[data-open-mr-tags]').count(), 0);
  },
  'production QR codes: their own menu item, numbers and sheet of 72; the MR tags keep theirs': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await me(page, '[data-open-prd-codes]');
    await page.waitForSelector('[data-dialog="prd-codes"]');
    assert.match(await page.textContent('[data-mr-run]'), /PRD-000001 to PRD-000072 · 72 codes on 1 sheet/);
    const box = await page.locator('.mr-preview .ps').boundingBox();
    assert.ok(Math.abs(box.width - 94.49) < 1 && Math.abs(box.height - 113.39) < 1, `preview ${box.width} × ${box.height}`);
    await shot(page, 'prd-codes-dialog');
    await page.fill('[data-mr-start]', 'MR-000001');
    assert.match(await page.textContent('[data-mr-run]'), /Enter the first PRD number/);
    await page.fill('[data-mr-start]', '1');
    await page.click('[data-mr-pdf]');
    await page.waitForSelector('[data-mr-done]');
    const call = (await page.evaluate(() => window.__fake.tags)).at(-1);
    assert.deepEqual([call.tags, call.first, call.defaultName], [72, 'PRD-000001', 'Production codes PRD-000001 to PRD-000072.pdf']);
    assert.equal(await page.evaluate(() => window.__fake.count('prdBatches')), 1);
    assert.equal(await runs(page), 0);
    await page.keyboard.press('Escape');
    await me(page, '[data-open-mr-tags]');
    assert.equal(await page.inputValue('[data-mr-start]'), '1');
  },
};
