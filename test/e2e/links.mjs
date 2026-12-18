import { wholeBoard } from './menus.mjs';
// File links in the card panel: add by pasting or Browse, Open / Show in folder through window.lab
// (the fake records the calls), "File not found", bad paths refused, remove, the paperclip count, who may
// add, and links kept in History.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const calls = (page) => page.evaluate(() => window.__fake.links.calls);
const linksOf = async (page, id) => Object.values((await doc(page, `tasks/${id}`)).links || {}).filter(Boolean);
const openBoardCard = async (page, id) => {
  await page.click(`[data-task="${id}"] [data-open-card]`);
  await page.waitForSelector('[data-dialog="card"] [data-files]');
};
const GOM = 'S:\\Jobs\\2238\\GOM report 2238.pdf';
const CAD = '\\\\lab-server\\metrology\\2238\\CAD';

export const tests = {
  'admin: paste a path with a label, browse for a folder, open, show, file not found, remove': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await page.$('[data-task="q1"] [data-link-count]'), null, 'no paperclip without links');
    await openBoardCard(page, 'q1');
    assert.match(await page.textContent('[data-files]'), /No files linked/);
    // A bad path is refused in plain words, and nothing is saved.
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', 'report.pdf');
    await page.click('[data-link-save]');
    assert.match(await page.textContent('[data-link-form-error]'), /full path/);
    await page.fill('input[name="linkPath"]', 'https://example.com/report.pdf');
    await page.click('[data-link-save]');
    assert.match(await page.textContent('[data-link-form-error]'), /web address/);
    // Pasted with the quotes Windows adds ("Copy as path").
    await page.fill('input[name="linkPath"]', `"${GOM}"`);
    await page.fill('input[name="linkLabel"]', 'GOM report');
    await page.press('input[name="linkLabel"]', 'Enter');
    await page.waitForSelector('[data-link] >> text=GOM report');
    let links = await linksOf(page, 'q1');
    assert.deepEqual(links.map((l) => [l.path, l.label, l.addedBy]), [[GOM, 'GOM report', 'lead']]);
    // Browse for a folder (the app's dialog): the path box is filled, the label is optional.
    await page.click('[data-link-new]');
    await page.click('[data-link-browse="folder"]');
    await page.waitForFunction((p) => document.querySelector('input[name="linkPath"]').value === p, CAD);
    await page.click('[data-link-save]');
    await page.waitForFunction(() => document.querySelectorAll('[data-link]').length === 2);
    assert.match(await page.textContent('[data-link]:nth-child(2) [data-link-name]'), /^CAD$/);
    // The same file again is refused.
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', GOM.toLowerCase());
    await page.click('[data-link-save]');
    assert.match(await page.textContent('[data-link-form-error]'), /already linked/);
    await page.click('[data-link-cancel]');
    // Open and Show in folder go to the app with the stored path.
    await page.click('[data-link]:nth-child(1) [data-link-open]');
    await page.click('[data-link]:nth-child(2) [data-link-menu]'); // Redesign: Show in folder is in the file's "⋯" menu
    await page.click('[data-link]:nth-child(2) [data-link-show]');
    await page.waitForFunction(() => window.__fake.links.calls.length >= 3);
    assert.deepEqual(await calls(page), [['pick', 'folder'], ['open', GOM], ['show', CAD]]);
    assert.equal(await page.$('[data-link-error]'), null);
    // A file that has gone: "File not found" in plain words, under that link.
    await page.evaluate((p) => window.__fake.setMissing(p), GOM);
    await page.click('[data-link]:nth-child(1) [data-link-open]');
    await page.waitForSelector('[data-link]:nth-child(1) [data-link-error]');
    assert.match(await page.textContent('[data-link-error]'), /File not found/);
    await shot(page, 'links-panel');
    // The board card shows a paperclip count.
    await page.click('[data-close-card]');
    assert.match(await page.textContent('[data-task="q1"] [data-link-count]'), /2/);
    // Remove asks first; Cancel keeps it.
    await openBoardCard(page, 'q1');
    await page.click('[data-link]:nth-child(2) [data-link-menu]'); // Redesign: Remove link… is in the file's "⋯" menu
    await page.click('[data-link]:nth-child(2) [data-link-remove]');
    await page.waitForSelector('[data-link-remove-confirm]');
    await page.click('[data-link-remove-no]');
    assert.equal(await page.$('[data-link-remove-confirm]'), null);
    await page.click('[data-link]:nth-child(2) [data-link-menu]');
    await page.click('[data-link]:nth-child(2) [data-link-remove]');
    await page.click('[data-link-remove-yes]');
    await page.waitForFunction(() => document.querySelectorAll('[data-link]').length === 1);
    links = await linksOf(page, 'q1');
    assert.deepEqual(links.map((l) => l.path), [GOM]);
    await page.click('[data-close-card]');
    assert.match(await page.textContent('[data-task="q1"] [data-link-count]'), /1/);
  },
  'admin: Esc closes the add-link form first, then the panel': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l1"] [data-open-card]');
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', 'S:\\half');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-link-add]', { state: 'detached' });
    assert.ok(await page.$('[data-dialog="card"]'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
  },
  'team: adds a link on their own card; since 1.3.0 on someone else\'s too': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: 'alex' });
    await page.click('[data-my="q1"] [data-open-details]');
    await page.waitForSelector('[data-dialog="card"] [data-files]');
    await page.click('[data-link-new]');
    await page.click('[data-link-browse="file"]');
    await page.waitForFunction((p) => document.querySelector('input[name="linkPath"]').value === p, GOM);
    await page.fill('input[name="linkLabel"]', 'Inspection sheet');
    await page.click('[data-link-save]');
    await page.waitForSelector('[data-link] >> text=Inspection sheet');
    assert.deepEqual((await linksOf(page, 'q1')).map((l) => l.addedBy), ['alex']);
    await shot(page, 'links-team');
    await page.click('[data-close-card]');
    assert.match(await page.textContent('[data-my="q1"] [data-link-count]'), /1/);
    // m1 is Priya's: since 1.3.0 Alex can add and remove links on it too (covering), and Open works.
    await page.evaluate(() => window.__fake.write('update', 'tasks/m1', { links: { x1: { path: 'S:\\Jobs\\3071\\CAD.step', label: '', addedBy: 'lead', addedAt: '2026-12-02T08:00:00Z' } } }));
    await wholeBoard(page);
    await page.click('[data-board] [data-task="m1"] .card-open');
    await page.waitForSelector('[data-dialog="card"] [data-link]');
    assert.ok(await page.$('[data-link-new]'));
    await page.click('[data-link-menu]');
    await page.waitForSelector('[data-link-show]');
    assert.ok(await page.$('[data-link-remove]'), 'Remove in the file menu');
    await page.keyboard.press('Escape');
    await page.click('[data-link-open]');
    await page.waitForFunction(() => window.__fake.links.calls.some((c) => c[0] === 'open'));
    assert.deepEqual((await calls(page)).at(-1), ['open', 'S:\\Jobs\\3071\\CAD.step']);
  },
  'History keeps the links of a finished task, and they still open': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openBoardCard(page, 'q1');
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', GOM);
    await page.click('[data-link-save]');
    await page.waitForSelector('[data-link]');
    await page.click('[data-detail-complete]');
    await page.click('[data-close-card]').catch(() => {});
    await page.click('[data-tab="history"]');
    await page.click('[data-hrow="q1"] [data-open-history]');
    await page.waitForSelector('[data-dialog="history-card"] [data-link]');
    assert.equal(await page.$('[data-dialog="history-card"] [data-link-new]'), null, 'read-only in History');
    await page.click('[data-dialog="history-card"] [data-link-menu]');
    await page.click('[data-dialog="history-card"] [data-link-show]');
    await page.waitForFunction(() => window.__fake.links.calls.some((c) => c[0] === 'show'));
    assert.deepEqual((await calls(page)).at(-1), ['show', GOM]);
    await shot(page, 'links-history');
  },
};
