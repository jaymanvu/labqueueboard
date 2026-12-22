// 1.8.0: the Calendar zooms smoothly (+ / −, Ctrl + wheel about the mouse, two fingers), and waiting bars are dragged
// to change their place in line.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const zoom = (page) => page.$eval('[data-cal-scroll]', (e) => Number(e.dataset.zoom));
const openCal = async (page) => { await page.click('[data-tab="calendar"]'); await page.waitForSelector('[data-cal-scroll]'); };
/** Screen x of the left edge of a day's column. */
const dayX = (page, day) => page.$eval(`[data-day="${day}"]`, (e) => e.getBoundingClientRect().left);
const lane = (page, m) => page.$$eval(`[data-lane="${m}"] [data-block]`, (els) => [...new Set(els.map((e) => e.dataset.block))]);
async function until(fn, ok, tries = 60) {
  let v;
  for (let i = 0; i < tries; i++) { v = await fn(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  return v;
}

export const tests = {
  '+ and − zoom between and past Hours, Days and Weeks, stopping at each; the zoom is remembered': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await openCal(page);
    await page.click('[data-cal-zoom="days"]');
    assert.equal(await zoom(page), 120);
    await page.click('[data-cal-zoom-in]');
    assert.equal(await zoom(page), 180);
    assert.equal(await page.locator('[data-cal-zoom][aria-pressed="true"]').count(), 0, 'between the stops none is pressed');
    assert.equal(await page.evaluate(() => localStorage.getItem('lqb-cal-zoom')), '180');
    await page.click('[data-tab="board"]');
    await page.click('[data-tab="calendar"]');
    assert.equal(await zoom(page), 180);
    const seen = [];
    for (let i = 0; i < 12 && !(await page.isDisabled('[data-cal-zoom-in]')); i++) { await page.click('[data-cal-zoom-in]'); seen.push(await zoom(page)); }
    assert.ok(seen.includes(480), `stops at Hours: ${seen}`);
    assert.equal(seen.at(-1), 1600);
    // The day in view is still named, though its column starts off screen.
    await page.$eval('[data-cal-scroll]', (e) => { e.scrollLeft = 900; });
    const seenDay = await page.$eval('[data-day="2026-12-02"] .cal-dnum', (e) => { const r = e.getBoundingClientRect(); const v = e.closest('[data-cal-scroll]').getBoundingClientRect(); return r.left >= v.left && r.right <= v.right; });
    assert.ok(seenDay, 'the date stays in sight');
    await shot(page, 'zoom-in');
    const down = [];
    for (let i = 0; i < 20 && !(await page.isDisabled('[data-cal-zoom-out]')); i++) { await page.click('[data-cal-zoom-out]'); down.push(await zoom(page)); }
    assert.ok(down.includes(480) && down.includes(120) && down.includes(30), `stops at each: ${down}`);
    assert.equal(down.at(-1), 8);
    await shot(page, 'zoom-out');
    // Zoomed out the whole 4 months fit without scrolling, and bars still never overlap.
    assert.ok(await page.$eval('[data-cal-scroll]', (e) => e.scrollWidth <= e.clientWidth + 1), 'all of it on one screen');
    const bad = await page.$$eval('[data-lane="CMM"] [data-block]', (els) => { const r = els.map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left); return r.filter((x, i) => i && x.left < r[i - 1].right - 0.5).length; });
    assert.equal(bad, 0);
    // Booked until Thu 24 Dec: the bars end about there, not weeks later.
    const over = await page.evaluate(() => Math.max(...[...document.querySelectorAll('[data-lane="CMM"] [data-block]')].map((e) => e.getBoundingClientRect().right)) - document.querySelector('[data-day="2026-12-28"]').getBoundingClientRect().left);
    assert.ok(over <= 0, `the CMM's bars run ${over}px past the week they end in`);
  },
  'Ctrl + wheel zooms about the moment under the mouse; a plain wheel does not zoom': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await openCal(page);
    await page.click('[data-cal-zoom="days"]');
    await page.$eval('[data-cal-scroll]', (e) => { e.scrollLeft = 400; });
    const x = await dayX(page, '2026-12-09');
    const box = await page.locator('[data-lane="CMM"]').boundingBox();
    await page.mouse.move(x, box.y + 10);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(100);
    assert.equal(await zoom(page), 120, 'no Ctrl, no zoom');
    const x1 = await dayX(page, '2026-12-09');
    await page.keyboard.down('Control');
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(30); }
    await page.keyboard.up('Control');
    const z = await until(() => zoom(page), (v) => v > 200);
    assert.ok(z > 200, `zoomed in: ${z}`);
    assert.ok(Math.abs((await dayX(page, '2026-12-09')) - x1) <= 2, 'the day under the mouse stayed under it');
  },
  'two fingers on a tablet zoom about the point between them': async ({ open, assert }) => {
    const page = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
    await page.click('[data-calendar-view]');
    await page.waitForSelector('[data-cal-scroll]');
    await page.click('[data-cal-zoom="days"]');
    await page.$eval('[data-cal-scroll]', (e) => { e.scrollLeft = 300; });
    const x = await dayX(page, '2026-12-08');
    await page.$eval('[data-cal-scroll]', (el, cx) => {
      const y = el.getBoundingClientRect().top + 120;
      const fire = (type, gap) => { const touches = [cx - gap / 2, cx + gap / 2].map((clientX, identifier) => new Touch({ identifier, target: el, clientX, clientY: y })); el.dispatchEvent(new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, bubbles: true, cancelable: true })); };
      fire('touchstart', 100); fire('touchmove', 150); fire('touchmove', 200);
      el.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true }));
    }, x);
    assert.equal(await zoom(page), 240, 'twice as far apart, twice as wide');
    assert.ok(Math.abs((await dayX(page, '2026-12-08')) - x) <= 2);
  },
  'drag a waiting bar to change its place in line; a click still opens its card; Esc puts it back': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await openCal(page);
    await page.click('[data-cal-zoom="days"]');
    const before = await lane(page, 'Atos C');
    const waiting = [];
    for (const id of before) { const t = await doc(page, `tasks/${id}`); if (t && t.status === 'waiting' && !t.urgent) waiting.push(id); }
    const [a, b, c] = waiting;
    const at = async (id) => { const r = await page.locator(`[data-lane="Atos C"] [data-block="${id}"]`).first().boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.x, right: r.x + r.width }; };
    // Esc.
    const pa = await at(a); const pc = await at(c);
    await page.mouse.move(pa.x, pa.y); await page.mouse.down(); await page.mouse.move(pc.right + 4, pa.y, { steps: 6 });
    assert.match(await page.textContent('.cal-ghost'), /in line/);
    await page.waitForSelector('[data-cal-drop-line]', { state: 'attached' });
    await shot(page, 'calendar-drag');
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.equal(await page.locator('.cal-ghost').count(), 0);
    assert.deepEqual(await lane(page, 'Atos C'), before);
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0);
    // Third in line to the front of the waiting jobs.
    const p3 = await at(c); const p1 = await at(a);
    await page.mouse.move(p3.x, p3.y); await page.mouse.down(); await page.mouse.move(p1.left + 1, p1.y, { steps: 6 }); await page.mouse.up();
    const now = await until(() => lane(page, 'Atos C'), (l) => l.indexOf(c) < l.indexOf(a));
    assert.ok(now.indexOf(c) < now.indexOf(a) && now.indexOf(a) < now.indexOf(b), `${now}`);
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0, 'the drag did not open it');
    await page.waitForTimeout(120);
    await page.locator(`[data-lane="Atos C"] [data-block="${c}"]`).first().click();
    await page.waitForSelector('[data-dialog="card"]');
  },
  'a running job can\'t be dragged': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await openCal(page);
    const r = await page.locator('[data-block].in_progress').first().boundingBox();
    await page.mouse.move(r.x + 5, r.y + 20); await page.mouse.down(); await page.mouse.move(r.x + 300, r.y + 20, { steps: 5 });
    assert.equal(await page.locator('.cal-ghost').count(), 0);
    await page.mouse.up();
  },
  'on a tablet: press and hold a waiting bar, then drag; a quick swipe scrolls instead': async ({ open, assert }) => {
    const page = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await page.click('[data-calendar-view]');
    await page.waitForSelector('[data-cal-scroll]');
    await page.click('[data-cal-zoom="hours"]');
    const ids = [];
    for (const id of await lane(page, 'Atos C')) { const t = await doc(page, `tasks/${id}`); if (t && t.status === 'waiting') ids.push(id); }
    const [a, , c] = ids;
    const box = (id) => page.locator(`[data-lane="Atos C"] [data-block="${id}"]`).first().boundingBox();
    const from = await box(c); const to = await box(a);
    const y = from.y + 30;
    const x = from.x + from.width / 2;
    // Hold, then drag to the front.
    await touch('touchStart', x, y);
    await page.clock.runFor(350);
    await page.waitForSelector('.cal-ghost', { state: 'attached' });
    for (let i = 1; i <= 6; i++) await touch('touchMove', x + ((to.x + 1 - x) * i) / 6, y);
    assert.match(await page.textContent('.cal-ghost'), /1st in line/);
    await touch('touchEnd');
    const now = await until(() => lane(page, 'Atos C'), (l) => l.indexOf(c) < l.indexOf(a));
    assert.ok(now.indexOf(c) < now.indexOf(a), `${now}`);
    await page.waitForTimeout(150);
    // A swipe.
    await touch('touchStart', x, y);
    for (let i = 1; i <= 6; i++) await touch('touchMove', x - i * 20, y);
    await touch('touchEnd');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.cal-ghost').count(), 0);
    assert.ok(await page.$eval('[data-cal-scroll]', (e) => e.scrollLeft) > 0, 'the swipe scrolled');
  },
};
