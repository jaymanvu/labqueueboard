import { me, openCard, openCol, labSetup, wholeBoard } from './menus.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
// Usability pass 2 (1.3.0): the new technician rights and the calendar, tried on a tablet.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
async function until(fn, ok, tries = 50) {
  let v;
  for (let i = 0; i < tries; i++) { v = await fn(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  return v;
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const tests = {
  '#1 Start… from a card menu opens the question at once; a technician starting unassigned work takes it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    await openCard(page, 'c3');
    await page.click('[data-menu="card:c3"] [data-menu-status="in_progress"]');
    await page.waitForSelector('[data-start-confirm]', { timeout: 1000 }); // no wait for the next redraw
    assert.match(await text(page, '[data-start-confirm]'), /Atos C is already running/);
    assert.equal(await text(page, '[data-start-yes]'), 'Start and take it');
    await page.click('[data-start-yes]');
    const d = await until(() => doc(page, 'tasks/c3'), (x) => x.status === 'in_progress');
    assert.deepEqual([d.status, d.assignee], ['in_progress', 'alex']);
  },
  '#2 with no name chosen, a change asks for the name, says nothing was saved, and stays on the board': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    await wholeBoard(page);
    await openCard(page, 'q4');
    await page.click('[data-menu="card:q4"] [data-urgent]');
    await page.waitForSelector('[data-who-dialog]');
    assert.match(await text(page, '[data-who-dialog]'), /Nothing was saved yet: choose your name, then do it again\./);
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
    assert.equal(await page.getAttribute('[data-team-view="board"]', 'aria-pressed'), 'true', 'still on the Whole board');
    await openCard(page, 'q4');
    await page.click('[data-menu="card:q4"] [data-urgent]');
    assert.equal(await until(() => doc(page, 'tasks/q4').then((x) => x.urgent), (u) => u === true), true);
  },
  '#3 the shared-PC name reset puts Add task away, and gives it back to the same person': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.click('[data-add]');
    await page.waitForSelector('[data-dialog="add"]');
    await page.fill('input[name="job"]', '2238');
    await page.clock.fastForward('15:00');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    assert.match(await text(page, '[data-who-switch]'), /Who are you\?/);
    await page.click('[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-dialog="add"]');
    assert.equal(await page.inputValue('input[name="job"]'), '2238');
  },
  '#4 the panel names who gave the job to its person': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    await openCard(page, 'm3');
    await page.click('[data-menu="card:m3"] [data-assign-menu]');
    await page.click('[data-menu="card:m3"] [data-assign-to="priya"]');
    await until(() => doc(page, 'tasks/m3').then((x) => x.assignee), (a) => a === 'priya');
    await page.click('[data-board] [data-task="m3"] [data-open-card]');
    assert.match(await text(page, '[data-assigned-date]'), /^since 2 Dec by Alex$/);
  },
  '#5 on a touch screen, Label short jobs never overlaps two labels': async ({ assert }) => {
    // A touch tablet context of its own (the harness's pages have a mouse).
    const fake = pathToFileURL(path.join(root, 'test/out/fake.js')).href;
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.addInitScript({ path: fileURLToPath(fake) });
    await page.clock.install({ time: new Date('2026-12-02T10:42:00') });
    await page.goto(`${pathToFileURL(path.join(root, 'dist/index.html')).href}?role=team&seed=busy`);
    await page.waitForSelector('[data-ready]');
    await page.tap('[data-who-switch]'); await page.tap('[data-who="alex"]');
    await page.tap('[data-calendar-view]');
    await page.tap('[data-cal-zoom="days"]');
    await page.tap('[data-cal-expanded]');
    const overlaps = await page.evaluate(() => {
      const b = [...document.querySelectorAll('[data-callout]')].map((c) => c.getBoundingClientRect());
      let n = 0;
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (b[i].left < b[j].right - 1 && b[j].left < b[i].right - 1 && b[i].top < b[j].bottom - 1 && b[j].top < b[i].bottom - 1) n++;
      return { n, count: b.length, h: b[0] ? b[0].height : 0 };
    });
    await browser.close();
    assert.ok(overlaps.count > 5 && overlaps.h >= 30, `callouts ${overlaps.count}, ${overlaps.h}px tall`);
    assert.equal(overlaps.n, 0, 'no two labels overlap');
  },
  '#7 a technician sees where an added task went, with Show it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '4');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-added-toast]');
    assert.match(await text(page, '[data-added-toast]'), /2238 · Gear added to Atos Q · \d+(st|nd|rd|th) in line/);
    await page.click('[data-show-added]');
    await page.waitForSelector('[data-board] .just-added');
  },
  '#8 on a 1024 px tablet the job number of a waiting row is never cut': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await wholeBoard(page);
    // The number itself, and the button around it (which clips), both have room for it.
    const cut = await page.$$eval('[data-board] .t-jn', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > e.closest('.card-open').getBoundingClientRect().right + 0.5).map((e) => e.textContent));
    assert.deepEqual(cut, []);
    assert.ok(await page.locator('[data-board] .t-jn').count() > 5);
  },
  '#9 the Status drop-down asks before finishing a job nobody started': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    await page.click('[data-board] [data-task="m3"] [data-open-card]');
    await page.selectOption('[data-dialog="card"] select[data-status]', 'done');
    await page.waitForSelector('[data-complete-confirm]');
    assert.equal((await doc(page, 'tasks/m3')).status, 'waiting', 'nothing saved yet');
  },
  '#10 Mark down now from the board, then close: back on the board': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    await openCol(page, 'CMM');
    await page.click('[data-mark-down="CMM"]');
    await page.waitForSelector('[data-dialog="lab-setup"]');
    await page.click('[data-close-lab-setup]');
    await page.waitForSelector('[data-board]');
    assert.equal(await page.locator('[data-calendar]').count(), 0, 'not left in the Calendar');
  },
  '#11 a technician\'s menu says who can delete, and the role picker says what a team member does': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    await openCard(page, 'q2');
    assert.match(await text(page, '[data-menu="card:q2"]'), /Delete: the lab lead, or whoever added it/);
    assert.equal(await page.locator('[data-menu="card:q2"] [data-delete]').count(), 0);
    const pick = await open({ role: 'none' });
    await pick.waitForSelector('[data-role="team"]');
    assert.match(await text(pick, '[data-role="team"]'), /Run the queue/);
  },
  '#13 a card menu with no room below opens upward': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await wholeBoard(page);
    const id = await page.$$eval('[data-board] [data-task]', (els) => els.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0].dataset.task);
    await page.locator(`[data-board] [data-task="${id}"]`).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await openCard(page, id);
    const r = await page.$eval(`[data-menu="card:${id}"]`, (m) => m.getBoundingClientRect().bottom);
    assert.ok(r <= 768, `menu bottom ${Math.round(r)}`);
  },
  '#14 "Label short jobs" is a plain toggle, off (with the reason) while Show only mine is on': async ({ open, assert }) => {
    const page = await open({ role: 'team', seed: 'busy' });
    await page.click('[data-calendar-view]');
    assert.equal(await text(page, '[data-cal-expanded]'), 'Label short jobs');
    await page.click('[data-only-mine]');
    assert.equal(await page.isDisabled('[data-cal-expanded]'), true);
    assert.match(await page.getAttribute('[data-cal-expanded]', 'title'), /Show only mine already writes each job number/);
  },
};
