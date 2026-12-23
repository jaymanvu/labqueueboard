import { wholeBoard } from './menus.mjs';
// 1.13.0: colored job numbers, Reason on every card, Task List items linked to machine jobs, and the finished items (?links=1).
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.locator(sel).first().textContent()).replace(/\s+/g, ' ').trim();
const colorOf = (page, sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);
const until = async (page, p, fn, arg) => { let d; for (let i = 0; i < 50; i += 1) { d = await doc(page, p); if (d && fn(d, arg)) return d; await page.waitForTimeout(100); } throw new Error(`never: ${p} ${JSON.stringify(d)}`); };
const PANEL = '[data-dialog="card"]';

export const tests = {
  'each job number has its own color, the same everywhere, and it is saved once': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', links: '1' });
    await until(page, 'settings/colors', (d) => d && Object.keys(d).length >= 5);
    const all = await page.$$eval('article .jtag', (els) => els.map((e) => [e.textContent.trim(), getComputedStyle(e).backgroundColor]));
    const by = new Map(all);
    assert.ok(by.size >= 5, [...by.keys()].join());
    for (const [jn, c] of all) assert.equal(by.get(jn), c);
    assert.equal(new Set(by.values()).size, by.size, 'no two jobs share a color');
    assert.match(await text(page, 'article.row [data-open-card]'), /^\d{4} · \w/);
    await shot(page, 'links-board');
    await page.click('[data-tab="tasklist"]');
    assert.equal(await colorOf(page, '[data-item="k1"] .jtag'), by.get('2238'));
    assert.equal(await text(page, '[data-item="k1"] [data-open-card]'), '2238 PPAP reports', 'the number is not said twice');
    assert.equal(await page.locator('[data-item="l1"] .jtag').count(), 0, 'odd jobs have no tag');
    assert.equal(await text(page, '[data-item="k1"] [data-item-reason-chip]'), 'Reports');
    assert.equal(await text(page, '[data-item="k4"] [data-item-reason-chip]'), 'Fixture design');
    await shot(page, 'links-tasklist');
  },
  'a job’s color is changed by hand in the Job library': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await until(page, 'settings/colors', (d) => d && d['2238']);
    await page.click('[data-me-menu]'); await page.click('[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-edit-job]');
    const free = page.locator('[data-swatch][aria-label="Not used yet"][aria-pressed="false"]').nth(3);
    const want = await free.getAttribute('data-swatch');
    await free.click();
    await shot(page, 'links-color');
    await page.click('[data-save-job]');
    await until(page, 'settings/colors', (d, c) => d['2238'] === c, want);
    await page.waitForSelector('[data-dialog="job"]', { state: 'detached' });
    const rgb = await page.evaluate((c) => { const d = document.createElement('i'); d.style.color = c; return d.style.color; }, want);
    assert.equal(await colorOf(page, '[data-job="2238"] .jtag'), rgb);
    // A new job is shown the color it will get, and gets it.
    await page.click('[data-add-job]');
    await page.fill('input[name="newJobNumber"]', '7777'); await page.fill('input[name="partName"]', 'Cap'); await page.fill('input[name="cavities"]', '2'); await page.fill('input[name="partsPerShot"]', '2');
    const shown = await colorOf(page, '[data-color-now]');
    await page.click('[data-save-job]');
    await page.waitForSelector('[data-job="7777"]');
    assert.equal(await colorOf(page, '[data-job="7777"] .jtag'), shown);
  },
  'Reason is its own drop-down on a machine job, with Other in your own words': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await page.click('[data-task="q3"] [data-open-card]');
    await page.selectOption('[data-card-reason]', 'Re-check');
    await until(page, 'tasks/q3', (d) => d.reason === 'Re-check');
    await page.selectOption('[data-card-reason]', { label: 'Other…' });
    await page.fill('input[name="cardReasonOther"]', 'Second opinion'); await page.press('input[name="cardReasonOther"]', 'Enter');
    await until(page, 'tasks/q3', (d) => d.reason === 'Other' && d.reasonOther === 'Second opinion');
    await page.waitForFunction(() => document.querySelector('[data-reason-text]')?.textContent === 'Second opinion');
    await page.selectOption('[data-card-reason]', { label: 'Other: change the words…' });
    assert.equal(await page.inputValue('input[name="cardReasonOther"]'), 'Second opinion');
    await page.click('[data-cancel-reason]');
    assert.match(await text(page, '[data-work-text]'), /^4 parts · est\./);
    assert.match(await text(page, '[data-links-row]'), /Capability report \(Alex, to do\)/);
    await shot(page, 'links-reason');
  },
  'a technician changes a Reason without opening “More”': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', links: '1' }, { width: 1024, height: 768 });
    await wholeBoard(page);
    await page.click('[data-board] [data-task="q3"] [data-open-card]');
    await page.selectOption('[data-card-reason]', 'Tool change');
    await until(page, 'tasks/q3', (d) => d.reason === 'Tool change');
    await shot(page, 'links-reason-tech');
    assert.ok(await page.locator('[data-more-fields]').isVisible());
  },
  'links open both ways, and finishing one leaves the other': async ({ open, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await page.click('[data-tab="tasklist"]');
    assert.match(await text(page, '[data-item="k2"] .ref-link'), /^Atos Q, \w+ in line$/);
    await page.click('[data-item="k2"] .ref-link');
    assert.match(await text(page, `${PANEL} h2`), /^3071 · /);
    await page.click(`${PANEL} [data-open-ref="k2"]`);
    assert.match(await text(page, `${PANEL} h2`), /^3071 Capability report$/);
    await page.click(`${PANEL} [data-detail-complete]`);
    await until(page, 'tasks/k2', (d) => d.status === 'done');
    assert.equal((await doc(page, 'tasks/q3')).status, 'waiting');
  },
  'link and unlink from either side; the same job number comes first': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', links: '1' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="k3"] [data-open-card]');
    await page.click(`${PANEL} [data-link-card]`);
    const first = await page.$$eval('[data-pick-link] .jtag', (e) => e.map((x) => x.textContent));
    assert.equal(first[0], '2894');
    await shot(page, 'links-picker');
    await page.fill('input[name="linkSearch"]', '2238 cmm');
    assert.ok((await page.$$eval('[data-pick-link] .jtag', (e) => e.map((x) => x.textContent))).every((x) => x === '2238'));
    const id = await page.locator('[data-pick-link]').first().getAttribute('data-pick-link');
    await page.click('[data-pick-link]');
    await until(page, 'tasks/k3', (d, x) => d.linkedJobs && d.linkedJobs[x], id);
    await page.click(`${PANEL} [data-open-ref="${id}"]`);
    await page.click(`${PANEL} [data-unlink="k3"]`);
    await until(page, 'tasks/k3', (d, x) => !d.linkedJobs || !d.linkedJobs[x], id);
    await page.click(`${PANEL} [data-link-card]`);
    await page.click('[data-pick-link="k1"]');
    await until(page, 'tasks/k1', (d, x) => d.linkedJobs[x], id);
    assert.equal(await page.locator(`${PANEL} [data-open-ref="k1"]`).count(), 1);
  },
  'Add item: a reason, and a linked job that fills in the job number': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await page.click('[data-tab="tasklist"]'); await page.click('[data-add]');
    await page.fill('input[name="title"]', 'Fixture check');
    await page.click('[data-link-job]'); await page.fill('input[name="linkSearch"]', '3071'); await page.click('[data-pick-link="q3"]');
    assert.equal(await page.inputValue('input[name="jobNumber"]'), '3071');
    await page.click('[data-pick-reason="Other"]'); await page.click('[data-submit-item]');
    assert.match(await text(page, '[data-form-error]'), /Describe the reason/);
    await page.click('[data-pick-reason="Follow-up"]');
    await shot(page, 'links-add');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
    const row = page.locator('[data-item]', { hasText: 'Fixture check' });
    assert.match((await row.textContent()).replace(/\s+/g, ' '), /3071 Fixture check.*Follow-up.*Atos Q/);
  },
  'Finished: search and filter everyone’s items, and open one': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await page.click('[data-tab="tasklist"]'); await page.click('[data-tl-view="finished"]');
    const ids = () => page.$$eval('[data-finished-list] [data-hrow]', (e) => e.map((x) => x.dataset.hrow));
    const mine = async () => (await ids()).filter((x) => /^d\d$/.test(x));
    assert.deepEqual(await mine(), ['d1', 'd2', 'd3'], 'the last 30 days');
    assert.equal(await text(page, '[data-hrow="d2"] [data-due-words]'), '2 days late');
    assert.equal(await text(page, '[data-hrow="d1"] [data-due-words]'), 'on time');
    assert.equal(await text(page, '[data-hrow="d3"] [data-due-words]'), 'no due date');
    assert.equal(await text(page, '[data-hrow="d1"] .ref-link'), 'CMM · First article');
    await shot(page, 'links-finished');
    await page.selectOption('select[name="fPeriod"]', ''); assert.ok((await mine()).includes('d4'));
    await page.selectOption('select[name="fReason"]', 'Reports'); assert.deepEqual(await mine(), ['d1', 'd2']);
    await page.selectOption('select[name="fWho"]', 'priya'); assert.deepEqual(await mine(), ['d2']);
    await page.click('[data-clear-finished]');
    await page.fill('input[name="fSearch"]', '2238'); assert.deepEqual(await mine(), ['d1']);
    await page.click('[data-hrow="d1"] [data-open-finished]');
    assert.equal(await text(page, '[data-dialog="history-card"] [data-history-reason]'), 'Reports');
    await page.click('[data-dialog="history-card"] [data-open-ref="hm1"]');
    assert.match(await text(page, '[data-dialog="history-card"] h2'), /^2238 · /);
    assert.match(await text(page, '[data-dialog="history-card"] [data-links-row]'), /PPAP reports \(Alex, done\)/);
  },
  'a technician finds only their own finished items': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', links: '1' }, { width: 1024, height: 768 });
    await page.click('[data-open-finished-list]');
    const ids = await page.$$eval('[data-my-finished] [data-hrow]', (e) => e.map((x) => x.dataset.hrow));
    assert.ok(ids.includes('d1') && ids.includes('d3') && !ids.includes('d2'));
    assert.equal(await page.locator('select[name="fWho"]').count(), 0);
    await shot(page, 'links-finished-tech');
    await page.click('[data-close-finished]');
    await page.waitForSelector('[data-my]');
  },
  'the Task List has its own Reason list': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', links: '1' });
    await page.click('[data-me-menu]'); await page.click('[data-tab="people"]');
    await page.fill('input[name="newItemReason"]', 'Training'); await page.press('input[name="newItemReason"]', 'Enter');
    await until(page, 'settings/itemReasons', (d) => d && d.list.join() === 'Reports,Programming,Follow-up,Training');
    assert.equal(await page.locator('[data-reason="Training"]').count(), 0);
    await shot(page, 'links-reasons');
  },
  'the TV shows the colored numbers': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', seed: 'busy', links: '1' }, { width: 1920, height: 1080 });
    assert.ok(await page.locator('.tv-row-name .jtag').count() > 5);
    assert.match(await text(page, '[data-tv-title]'), /^\d{4} · \w/);
    await shot(page, 'links-tv');
  },
};
