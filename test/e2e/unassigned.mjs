import { openCard, wholeBoard } from './menus.mjs';
// 1.5.0: the Unassigned bucket — machine tasks with no machine yet (?unassigned=1 adds five; job 5120 has no times).
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
async function until(fn, ok, tries = 50) {
  let v;
  for (let i = 0; i < tries; i++) { v = await fn(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  return v;
}

export const tests = {
  'the board shows Unassigned above the machines, with the total, "~" estimates and how to route them': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', unassigned: '1' });
    await page.waitForSelector('[data-unassigned]');
    assert.match(await text(page, '[data-unassigned] [data-hours]'), /^5 tasks · ~\d+ h \d+ min · 1 with no estimate$/);
    assert.match(await text(page, '[data-unassigned-how]'), /drag a task onto a machine, or use its ⋯ → Choose a machine/);
    assert.match(await text(page, '[data-task="u2"] [data-est]'), /^~1 h 4 min$/, 'the longest of its times (Clip: Atos only)');
    assert.equal(await text(page, '[data-task="u4"] [data-est]'), '—', 'no machine times yet');
    for (const m of ['Atos Q', 'Atos C', 'CMM']) assert.equal(await page.locator(`[data-col="${m}"] [data-task^="u"]`).count(), 0, `not on ${m}`);
    await shot(page, 'unassigned-board');
    // Its menu starts with Choose a machine…, and has no Start.
    await openCard(page, 'u2');
    assert.equal(await page.locator('[data-menu="card:u2"] [data-menu-status]').count(), 0);
    await page.click('[data-menu="card:u2"] [data-choose-machine]');
    await page.click('[data-menu="card:u2"] [data-move-to="Atos Q"]');
    assert.equal(await until(() => doc(page, 'tasks/u2').then((d) => d.machine), (m) => m === 'Atos Q'), 'Atos Q');
    await page.waitForSelector('[data-col="Atos Q"] [data-task="u2"]');
  },
  'the panel offers one button per machine; a job with no time there asks for it on the board': async ({ open, assert }) => {
    const page = await open({ role: 'team', unassigned: '1' });
    await wholeBoard(page);
    await page.click('[data-board] [data-task="u4"] [data-open-card]');
    assert.equal(await text(page, '[data-dialog="card"] [data-status-block] .status-line'), 'Waiting for a machine');
    assert.match(await text(page, '[data-route-note]'), /No machine yet\. Choose one to start it/);
    await page.click('[data-more-fields]'); // on a tablet the work line is behind "More: …"
    assert.match(await text(page, '[data-work-text]'), /no estimate yet/);
    await page.click('[data-route-to="CMM"]');
    // 5120 has no CMM time: the board asks for it where the card will land.
    await page.waitForSelector('[data-col="CMM"] [data-move-time]');
    assert.match(await text(page, '[data-move-time]'), /Job 5120 \(Bezel\) has no CMM time yet/);
    await page.fill('[data-col="CMM"] [data-move-time] input[name="moveTpp"]', '10');
    await page.click('[data-col="CMM"] [data-move-time] [data-confirm-move]');
    const d = await until(() => doc(page, 'tasks/u4'), (x) => x.machine === 'CMM');
    assert.equal(d.machine, 'CMM');
    assert.equal((await doc(page, 'jobs/5120')).cmm.minPerPart, 10);
  },
  'Add task: "Decide later" adds to Unassigned without machine times': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Unassigned"]');
    await page.fill('input[name="job"]', '7001');
    await page.fill('input[name="partName"]', 'Hinge');
    await page.fill('input[name="cavities"]', '2');
    await page.fill('input[name="qty"]', '6');
    assert.equal(await page.locator('[data-dialog="add"] input[name="tpp"]').count(), 0, 'no time per part asked yet');
    assert.equal(await text(page, '[data-submit]'), 'Add to Unassigned');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-unassigned]');
    assert.match(await text(page, '[data-added-toast]'), /7001 · Hinge added to Unassigned/);
    const id = await page.$eval('[data-unassigned] [data-task]', (e) => e.dataset.task);
    assert.equal((await doc(page, `tasks/${id}`)).machine, 'Unassigned');
  },
  'a waiting task can go back to Unassigned from its menu': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openCard(page, 'q4');
    await page.click('[data-menu="card:q4"] [data-machine-menu]');
    await page.click('[data-menu="card:q4"] [data-move-to="Unassigned"]');
    await page.waitForSelector('[data-unassigned] [data-task="q4"]');
  },
  'the Calendar has an Unassigned row: one bar as long as the total; a tap goes to the board': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', unassigned: '1' });
    await page.click('[data-tab="calendar"]');
    assert.deepEqual(await page.$$eval('[data-lane]', (els) => els.map((e) => e.dataset.lane)), ['Atos Q', 'Atos C', 'CMM', 'Unassigned', 'Task List']);
    assert.match(await text(page, '[data-lane-head="Unassigned"]'), /Unassigned 5 tasks · ~\d+ h \d+ min · 1 with no estimate/);
    assert.ok(await page.locator('[data-unassigned-bar]').count() >= 1);
    assert.match(await page.getAttribute('[data-unassigned-bar]', 'title'), /as if one person did it all from now/);
    await shot(page, 'unassigned-calendar');
    await page.click('[data-unassigned-bar]');
    await page.waitForSelector('[data-tab="board"][aria-pressed="true"]');
    await page.waitForSelector('[data-unassigned]');
  },
  'the TV says how much is unassigned': async ({ open, assert }) => {
    const page = await open({ role: 'tv', unassigned: '1' }, { width: 1920, height: 1080 });
    assert.match(await text(page, '[data-tv-unassigned]'), /^5 unassigned \(~\d+ h( \d+ min)?\)$/);
  },
};
