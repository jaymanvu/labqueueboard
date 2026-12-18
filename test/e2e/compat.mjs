import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { me, details, wholeBoard, openItem, card } from './menus.mjs';
// Old data on every screen: a data folder written by each release (test/fixtures/compat) opened in the
// current app, as the lead, a technician on a tablet and the TV. Any page error fails the test (run.mjs).
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/compat');
const load = (v) => JSON.parse(readFileSync(path.join(dir, `lqb-${v}.json`), 'utf8'));
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);

const tests = {};
const versions = readdirSync(dir).map((f) => /^lqb-(.*)\.json$/.exec(f)?.[1]).filter(Boolean).sort();
for (const version of versions) {
  const fx = load(version);
  const board = fx.shown.tasks.filter((t) => t.machine !== 'Task List');
  const items = fx.shown.tasks.filter((t) => t.machine === 'Task List');

  tests[`${version} data: the lead sees it on every screen and can work on it`] = async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', fixture: version });
    for (const t of board) await page.waitForSelector(`[data-task="${t.id}"]`);
    for (const t of board) {
      await details(page, t.id);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    }
    await shot(page, `compat-${version}-board`);
    await page.click('[data-tab="tasklist"]');
    for (const t of items) {
      await page.waitForSelector(`[data-item="${t.id}"]`);
      assert.match(await page.textContent(`[data-item="${t.id}"]`), new RegExp(t.title.slice(0, 12)));
    }
    await openItem(page, items[0].id);
    await page.keyboard.press('Escape');
    await page.click('[data-tab="calendar"]'); await page.waitForSelector('[data-calendar]');
    await page.click('[data-tab="history"]'); await page.waitForSelector('[data-hist-summary]');
    assert.ok(Number(await page.textContent('[data-hist-summary] strong')) >= 1, 'finished work from the old version is in History');
    await page.click('[data-tab="stats"]'); await page.waitForSelector('[data-stats]');
    await shot(page, `compat-${version}-stats`);
    for (const tab of ['jobs', 'people', 'settings']) { await me(page, `[data-tab="${tab}"]`); await page.waitForTimeout(50); }
    // A save on old data keeps what the old version wrote.
    await page.click('[data-tab="board"]');
    const id = fx.shown.ids.waitOpen;
    const before = await doc(page, `tasks/${id}`);
    await card(page, id, '[data-urgent]');
    for (let i = 0; i < 50 && (await doc(page, `tasks/${id}`)).urgent === before.urgent; i += 1) await page.waitForTimeout(50);
    const after = await doc(page, `tasks/${id}`);
    assert.equal(after.urgent, !before.urgent);
    for (const k of Object.keys(before)) if (!/^urgent/.test(k)) assert.deepEqual(after[k], before[k], `field ${k}`);
  };

  tests[`${version} data: a technician's tablet and the TV show it`] = async ({ open, assert }) => {
    const tablet = await open({ role: 'team', who: 'alex', fixture: version });
    const mine = await tablet.textContent('[data-my-tasks]');
    assert.ok(mine.length > 0);
    await wholeBoard(tablet);
    const whole = `${await tablet.textContent('[data-board]')} ${await tablet.textContent('[data-team-tasklist]')}`;
    for (const t of board) assert.ok(whole.includes(t.jobNumber), `${t.jobNumber} on the whole board`);
    for (const t of items) assert.ok(whole.includes(t.title), `${t.title} on the whole board`);
    const tv = await open({ role: 'tv', fixture: version });
    await tv.waitForSelector('[data-tv-title]');
    assert.match(await tv.textContent('body'), /Gear|Lever|Clip/);
  };
}
export { tests };
