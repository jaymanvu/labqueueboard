import { wholeBoard } from './menus.mjs';
// 1.12.0: machine owners and the Today line (?week=1: owners from this week, lines set at 8:12, the CMM's yesterday).
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
const LINE = (m) => `[data-today-line="${m}"]`;
/** The waiting cards above the line, as shown. */
const above = (page, m) => page.$eval(LINE(m), (l) => { const out = []; for (let e = l.previousElementSibling; e; e = e.previousElementSibling) if (e.matches('article.row')) out.unshift(e.dataset.task); return out; });
const rows = (page, m) => page.$$eval(`[data-col="${m}"] article.row`, (l) => l.map((e) => e.dataset.task));
const isAbove = (page, m, want) => page.waitForFunction(([s, w]) => { const l = document.querySelector(s); const out = []; for (let e = l && l.previousElementSibling; e; e = e.previousElementSibling) if (e.matches('article.row')) out.unshift(e.dataset.task); return out.join() === w; }, [LINE(m), want.join()], { timeout: 5000 });
async function drag(page, from, y, { esc = false } = {}) {
  const a = await page.locator(from).boundingBox();
  const x = a.x + Math.min(60, a.width / 2);
  await page.mouse.move(x, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(x, a.y + a.height / 2 + 8, { steps: 3 }); await page.mouse.move(x, y, { steps: 10 });
  if (esc) await page.keyboard.press('Escape');
  await page.mouse.up(); await page.waitForTimeout(250);
}
const midOf = async (page, id) => { const b = await page.locator(`[data-task="${id}"]`).boundingBox(); return b.y + b.height / 2; };

export const tests = {
  'the board shows this week’s owners and each line with when it was set': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', week: '1' });
    assert.match(await text(page, '[data-col="Atos Q"] [data-owner]'), /Sam this week$/);
    assert.match(await text(page, '[data-col="Atos C"] [data-owner]'), /Priya this week$/);
    assert.equal(await text(page, LINE('Atos Q')), 'Today · set 8:12 am');
    assert.equal(await text(page, LINE('CMM')), 'Today · last set Tue 1 Dec');
    assert.equal((await above(page, 'Atos Q')).length, 2);
    await shot(page, 'week-board');
  },
  'drag the line down and up; Esc puts it back; no task changes': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', week: '1' });
    const q = await rows(page, 'Atos Q');
    const before = await Promise.all(q.map((id) => doc(page, `tasks/${id}`)));
    const hours = await text(page, '[data-col="Atos Q"] [data-hours]');
    await drag(page, LINE('Atos Q'), await midOf(page, q[4]) + 6);
    await isAbove(page, 'Atos Q', q.slice(0, 5));
    assert.equal(await text(page, LINE('Atos Q')), 'Today · set 10:42 am');
    await drag(page, LINE('Atos Q'), await midOf(page, q[1]) - 6);
    await isAbove(page, 'Atos Q', q.slice(0, 1));
    await drag(page, LINE('Atos Q'), await midOf(page, q[5]), { esc: true });
    assert.deepEqual(await above(page, 'Atos Q'), q.slice(0, 1));
    assert.deepEqual(await rows(page, 'Atos Q'), q, 'the order is the same');
    assert.deepEqual(await Promise.all(q.map((id) => doc(page, `tasks/${id}`))), before);
    assert.equal(await text(page, '[data-col="Atos Q"] [data-hours]'), hours);
    // Far above the list it stops at the top of Waiting.
    await drag(page, LINE('Atos Q'), 80);
    await isAbove(page, 'Atos Q', []);
  },
  'never set: it sits at the top of Waiting saying what it is for, and the menu removes it': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    assert.equal(await text(page, LINE('CMM')), 'Drag down to mark today’s work');
    assert.deepEqual(await above(page, 'CMM'), []);
    const q = await rows(page, 'CMM');
    await drag(page, LINE('CMM'), await midOf(page, q[1]) + 4);
    await isAbove(page, 'CMM', q.slice(0, 2));
    await page.click('[data-col-menu="CMM"]'); await page.click('[data-clear-today="CMM"]');
    await page.waitForSelector(`${LINE('CMM')}.unset`);
  },
  'a card dropped just above the line joins today, just below it leaves; also from another machine': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', week: '1' });
    const q = await rows(page, 'Atos Q');
    const at = async (m, dy) => { const b = await page.locator(LINE(m)).boundingBox(); return b.y + b.height / 2 + dy; };
    await drag(page, `[data-task="${q[4]}"] .card-sub`, await at('Atos Q', -4));
    await isAbove(page, 'Atos Q', [q[0], q[1], q[4]]);
    await drag(page, `[data-task="${q[4]}"] .card-sub`, await at('Atos Q', 5));
    await isAbove(page, 'Atos Q', [q[0], q[1]]);
    assert.equal((await rows(page, 'Atos Q'))[2], q[4], 'it stays right under the line');
    const c = (await rows(page, 'Atos C'))[3];
    const a = await page.locator(`[data-task="${c}"] .card-sub`).boundingBox();
    const l = await page.locator(LINE('Atos Q')).boundingBox();
    await page.mouse.move(a.x + 20, a.y + 5); await page.mouse.down(); await page.mouse.move(a.x + 10, a.y - 5, { steps: 3 });
    await page.mouse.move(l.x + 80, l.y + l.height / 2 - 4, { steps: 12 }); await page.waitForTimeout(150); await page.mouse.up();
    await isAbove(page, 'Atos Q', [q[0], q[1], c]);
  },
  'a technician moves it with a finger, or with the arrow keys; without a name it only shows': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', seed: 'busy', week: '1' }, { width: 1024, height: 768 });
    assert.match(await text(page, '[data-owners-strip]'), /^You look after CMM this week Atos Q: Sam Atos C: Priya$/);
    await shot(page, 'week-mytasks');
    await wholeBoard(page);
    const q = await rows(page, 'Atos Q');
    await page.locator(LINE('Atos Q')).scrollIntoViewIfNeeded();
    const b = await page.locator(LINE('Atos Q')).boundingBox(); const to = await midOf(page, q[2]) + 5;
    await page.evaluate(([s, x, y, y2]) => {
      const ev = (t, yy) => new PointerEvent(t, { pointerType: 'touch', pointerId: 9, isPrimary: true, button: 0, clientX: x, clientY: yy, bubbles: true, cancelable: true });
      document.querySelector(s).dispatchEvent(ev('pointerdown', y));
      for (let i = 1; i <= 8; i++) window.dispatchEvent(ev('pointermove', y + ((y2 - y) * i) / 8));
      window.dispatchEvent(ev('pointerup', y2));
    }, [LINE('Atos Q'), b.x + 30, b.y + b.height / 2, to]);
    await isAbove(page, 'Atos Q', q.slice(0, 3));
    assert.equal((await doc(page, 'settings/today'))['Atos Q'].by, 'alex');
    await page.focus(LINE('Atos Q')); await page.keyboard.press('ArrowUp');
    await isAbove(page, 'Atos Q', q.slice(0, 2));
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-today-line')), 'Atos Q', 'the focus stays on it');
    assert.equal(await page.locator('button[data-owner]').count(), 0, 'owners are the lead’s to change');
    const no = await open({ role: 'team', who: '', seed: 'busy', week: '1' });
    await no.click('[data-team-view="board"]');
    assert.equal(await no.locator(`${LINE('Atos Q')}.can`).count(), 0);
  },
  'finishing the jobs above the line leaves it at the top': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', week: '1' });
    const q = await rows(page, 'Atos C');
    assert.deepEqual(await above(page, 'Atos C'), [q[0]]);
    await page.click(`[data-task="${q[0]}"] [data-open-card]`);
    await page.click('[data-dialog="card"] >> text=Mark complete');
    await page.waitForFunction((id) => !document.querySelector(`[data-col="Atos C"] article.row[data-task="${id}"]`), q[0]);
    await isAbove(page, 'Atos C', []);
    assert.equal(await text(page, LINE('Atos C')), 'Today · set 8:12 am');
  },
  'Machine owners: change one week (trading places), add, reorder and remove people': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', week: '1' });
    await page.click('[data-col="Atos Q"] [data-owner]');
    await page.waitForSelector('[data-dialog="owners"]');
    await shot(page, 'week-owners');
    const sel = (w, m) => page.$eval(`[data-owner-week="${w}"][data-owner-machine="${m}"]`, (s) => s.selectedOptions[0].textContent);
    const week = async (w) => [await sel(w, 'Atos Q'), await sel(w, 'Atos C'), await sel(w, 'CMM')].join(' ');
    assert.equal(await week('2026-11-30'), 'Sam Priya Alex');
    assert.equal(await week('2026-12-07'), 'Alex Sam Priya');
    assert.equal(await week('2026-12-14'), 'Priya Jordan Sam');
    await page.selectOption('[data-owner-week="2026-11-30"][data-owner-machine="Atos Q"]', 'priya');
    await page.waitForFunction(() => document.querySelectorAll('[data-week="2026-11-30"] .swapped').length === 2);
    assert.equal(await week('2026-11-30'), 'Priya Sam Alex');
    assert.ok(await page.$eval('.owners-scroll', (e) => e.scrollWidth <= e.clientWidth), 'all three machines fit with two changes in a row');
    assert.equal(await week('2026-12-07'), 'Alex Sam Priya');
    assert.match(await text(page, '[data-col="Atos Q"] [data-owner]'), /Priya this week/);
    await page.selectOption('[data-owner-week="2026-11-30"][data-owner-machine="Atos Q"]', 'sam');
    await page.waitForFunction(() => !document.querySelector('[data-week="2026-11-30"] .swapped'));
    await page.selectOption('[data-turn-add]', 'jordan');
    await page.waitForSelector('[data-turn="jordan"]');
    assert.equal(await week('2026-11-30'), 'Sam Priya Alex', 'adding someone leaves this week alone');
    assert.equal(await week('2026-12-07'), 'Jordan Sam Priya');
    const a = await page.locator('[data-turn="jordan"]').boundingBox(); const b = await page.locator('[data-turn="sam"]').boundingBox();
    await page.mouse.move(a.x + 40, a.y + 15); await page.mouse.down(); await page.mouse.move(b.x + 10, b.y + 15, { steps: 14 }); await page.mouse.up();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-turn]')].map((e) => e.dataset.turn).join() === 'jordan,sam,priya,alex');
    assert.equal(await week('2026-11-30'), 'Jordan Sam Priya');
    await page.focus('[data-turn="jordan"]'); await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-turn]').dataset.turn === 'sam');
    await page.click('[data-turn-remove="jordan"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-turn]').length === 3);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="owners"]').count(), 0);
  },
  'with no owners yet the lead can start from the board, and the next Monday moves on by itself': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-owner-set="CMM"]');
    for (const p of ['alex', 'sam', 'priya']) { await page.selectOption('[data-turn-add]', p); await page.waitForSelector(`[data-turn="${p}"]`); }
    await page.click('[data-close-owners]');
    assert.match(await text(page, '[data-col="Atos Q"] [data-owner]'), /Alex/);
    const tv = await open({ role: 'tv', week: '1' });
    await tv.clock.fastForward(5 * 24 * 3600 * 1000);
    await tv.waitForFunction(() => /Alex/.test((document.querySelector('[data-col="Atos Q"] [data-owner]') || {}).textContent || ''), null, { timeout: 5000 });
  },
  'the TV shows owners and lines, and says so when a line is further down': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', seed: 'busy', week: '1' }, { width: 1920, height: 1080 });
    assert.equal(await text(page, '[data-col="Atos Q"] [data-owner]'), 'Sam this week');
    assert.equal(await text(page, '[data-col="Atos Q"] [data-today-line]'), 'Today · set 8:12 am');
    await shot(page, 'week-tv');
    const lead = await open({ role: 'admin', seed: 'busy', week: '1' });
    await lead.evaluate(() => { location.hash = 'tv'; });
    await lead.waitForSelector('[data-col="CMM"] .tv-row');
    const s = await lead.$$eval('.tv-col', (cs) => cs.map((c) => { const l = c.querySelector('[data-today-line]'); const r = l.getBoundingClientRect(); const k = c.getBoundingClientRect(); return { hidden: l.hidden, note: Boolean(c.querySelector('[data-more-line]')), inside: l.hidden || r.bottom <= k.bottom }; }));
    for (const x of s) { assert.equal(x.note, x.hidden); assert.ok(x.inside); }
  },
  'the line further down than the TV has room for': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy', week: '1' });
    const q = await rows(page, 'Atos Q');
    await page.focus(LINE('Atos Q'));
    for (let i = 3; i <= 14; i++) { await page.keyboard.press('ArrowDown'); await isAbove(page, 'Atos Q', q.slice(0, i)); }
    await page.evaluate(() => { location.hash = 'tv'; });
    await page.waitForSelector('[data-col="Atos Q"] [data-more-line]');
    assert.match(await text(page, '[data-col="Atos Q"] [data-more]'), /^\+\d+ more .*Today’s line is further down$/);
    assert.ok(await page.$eval('[data-col="Atos Q"]', (c) => c.scrollHeight <= c.clientHeight + 1), 'the note fits');
    await shot(page, 'week-tv-further');
  },
};
