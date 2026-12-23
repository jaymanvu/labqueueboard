import { openCard } from './menus.mjs';
// 1.16.0: "Other" tasks — Add task's Parts / Other switch, the MSC number, and how they look everywhere.
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
const until = async (fn, tries = 60) => { for (let i = 0; i < tries; i += 1) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('never happened'); };
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
async function add(page, { title, time, unit, machine, job, part }) {
  await page.click('[data-add]');
  await page.click('[data-add-kind="other"]');
  await page.fill('[data-dialog="add"] input[name="title"]', title);
  await page.fill('[data-dialog="add"] input[name="time"]', time);
  if (unit) await page.click(`[data-time-unit="${unit}"]`);
  if (machine) await page.click(`[data-dialog="add"] [data-pick-machine="${machine}"]`);
  if (job) await page.fill('[data-dialog="add"] input[name="job"]', job);
  if (part) await page.fill('[data-dialog="add"] input[name="partName"]', part);
}
const submit = async (page) => { await page.click('[data-submit]'); await page.waitForSelector('[data-dialog="add"]', { state: 'detached' }); };

export const tests = {
  'Add task has Parts and Other; Other asks only what it is, how long and where, and gives a number': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    assert.equal(await page.getAttribute('[data-add-kind="parts"]', 'aria-pressed'), 'true');
    await page.click('[data-add-kind="other"]');
    assert.equal(await page.locator('[data-dialog="add"] input[name="qty"], [data-dialog="add"] select[name="reason"]').count(), 0);
    await page.click('[data-submit]');
    assert.equal(await text(page, '[data-form-error]'), 'Enter what it is.');
    await page.click('[data-cancel-add]');
    await add(page, { title: 'Check the thread gauges', time: '1.5', unit: 'h', machine: 'CMM' });
    assert.equal(await text(page, '[data-other-number]'), 'MSC-000001');
    assert.match(await text(page, '[data-est-box]'), /1 h 30 min counts toward the CMM line/);
    await shot(page, 'other-add');
    await submit(page);
    assert.match(await text(page, '[data-added-toast]'), /^Check the thread gauges added to CMM/);
    const row = page.locator('[data-col="CMM"] article', { hasText: 'Check the thread gauges' });
    assert.match((await row.textContent()).replace(/\s+/g, ' '), /Other.*MSC-000001.*1 h 30 min/);
    assert.ok(!/\b0000\b|parts/.test(await row.textContent()), 'no job 0000 and no parts');
    await shot(page, 'other-board');
    // The next one, for a job, waiting for its machine: exact time, no "~".
    await add(page, { title: 'Fixture check', time: '20', machine: 'Unassigned', job: '2238' });
    assert.match(await text(page, '[data-job-summary]'), /2238 · Gear/);
    await submit(page);
    const un = page.locator('[data-unassigned] article', { hasText: 'Fixture check' });
    assert.equal((await un.locator('[data-est]').textContent()).trim(), '20 min');
    assert.equal((await un.locator('[data-job-tag]').textContent()).trim(), '2238');
    // A job with no CMM time would ask for one; an Other task doesn't.
    const id = await un.getAttribute('data-task');
    await openCard(page, id);
    await page.click(`[data-menu="card:${id}"] [data-choose-machine]`);
    await page.click(`[data-menu="card:${id}"] [data-move-to="Atos C"]`);
    await until(async () => (await doc(page, `tasks/${id}`)).machine === 'Atos C');
    assert.equal(await page.locator('[data-move-time]').count(), 0);
  },
  'its panel: number, time, job and title can be changed; no parts or reason; finishing it lands in History': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await add(page, { title: 'Ring gauge check', time: '30', machine: 'Atos C' });
    await submit(page);
    const row = page.locator('[data-col="Atos C"] article', { hasText: 'Ring gauge check' });
    const id = await row.getAttribute('data-task');
    await row.locator('[data-open-card]').click();
    const panel = '[data-dialog="card"]';
    assert.match(await text(page, `${panel} [data-card-mr]`), /MSC-000001/);
    assert.equal(await page.locator(`${panel} [data-card-reason]`).count(), 0);
    assert.equal(await text(page, `${panel} [data-job]`), 'None');
    assert.match(await text(page, `${panel} [data-work-text]`), /^est\. 30 min/);
    await shot(page, 'other-panel');
    await page.click(`${panel} [data-change-work]`);
    assert.equal(await page.locator('input[name="workParts"]').count(), 0);
    await page.fill('input[name="workEst"]', '');
    await page.click('[data-save-work]');
    assert.match(await text(page, '[data-work-error]'), /Enter how long/);
    await page.fill('input[name="workEst"]', '50');
    await page.click('[data-save-work]');
    await until(async () => (await doc(page, `tasks/${id}`)).estimateOverrideMin === 50);
    await page.selectOption(`${panel} [data-status]`, 'in_progress');
    await until(async () => (await doc(page, `tasks/${id}`)).status === 'in_progress');
    assert.equal(await page.locator(`${panel} input[name="partsDone"]`).count(), 0, 'no parts counter');
    await page.selectOption(`${panel} [data-status]`, 'done');
    await until(async () => (await doc(page, `tasks/${id}`)).status === 'done');
    await page.keyboard.press('Escape');
    await page.click('[data-tab="history"]');
    const h = page.locator(`[data-hrow="${id}"]`);
    assert.match((await h.textContent()).replace(/\s+/g, ' '), /Ring gauge check.*—.*Other.*Other task/);
    assert.equal(await h.locator('[data-count]').count(), 0);
    await shot(page, 'other-history');
  },
  'technicians can add them too; search, the TV and My tasks show the title; a phone fits the form': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    await add(page, { title: 'Surface plate check', time: '15', machine: 'Atos Q' });
    await page.selectOption('[data-dialog="add"] select[name="assignee"]', 'alex');
    await submit(page);
    await page.waitForSelector('[data-my] :text("Surface plate check")');
    await shot(page, 'other-mytasks');
    const phone = await open({ role: 'team' }, { width: 390, height: 844 });
    await add(phone, { title: 'Surface plate check', time: '15' });
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
    await shot(phone, 'other-phone');
    const lead = await open({ role: 'admin' });
    await add(lead, { title: 'Surface plate check', time: '15', machine: 'Atos Q' });
    await submit(lead);
    for (const q of ['surface', 'msc-000001']) {
      await lead.fill('input[type="search"], [data-search] input, .search input', q);
      await lead.waitForSelector('[data-search-results] :text("Surface plate check")');
    }
  },
  'a half-filled Other form is kept like any other': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await add(page, { title: 'Half typed', time: '5' });
    await page.keyboard.press('Escape');
    await page.click('[data-add]');
    assert.equal(await page.inputValue('[data-dialog="add"] input[name="title"]'), 'Half typed');
    await page.waitForSelector('[data-add-restored]');
  },
};
