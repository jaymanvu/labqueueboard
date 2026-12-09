// Calendar View: the forecast timeline, one-machine table and the lab hours (clock: Wed 2 Dec 2026, 10:42).
const until = (page, lane) => page.locator(`[data-lane-head="${lane}"] [data-booked-until]`).textContent().then((s) => s.trim());
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const noSideScroll = async (page, assert, width) => {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(sw <= width, `page scrollWidth ${sw} > ${width}`);
};

export const tests = {
  'admin: all machines timeline, Task List lane and a block opens its card': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="calendar"]');
    await page.waitForSelector('[data-calendar]');
    const lanes = await page.$$eval('[data-lane]', (els) => els.map((e) => e.dataset.lane));
    assert.deepEqual(lanes, ['Atos Q', 'Atos C', 'CMM', 'Task List']);
    // CMM: m1 running (5 min left) + m2 68 + m3 95 + m4 60 = 228 min from 10:42.
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 2:30 pm');
    assert.match(await page.textContent('[data-lane-head="CMM"] [data-work]'), /3\.8 h of work/);
    const order = await page.$$eval('[data-lane="CMM"] [data-block]', (els) => [...new Set(els.map((e) => e.dataset.block))]);
    assert.deepEqual(order, ['m1', 'm2', 'm3', 'm4']);
    assert.match(await page.getAttribute('[data-block="m2"]', 'class'), /urgent/);
    assert.match(await page.getAttribute('[data-block="m1"]', 'class'), /in_progress/);
    assert.match(await page.getAttribute('[data-lane="Atos C"] [data-block="c2"]', 'class'), /paused/);
    // Task List lane: l1 overdue (red, shown on today), l2 due today, l3 has no due date.
    assert.match(await page.textContent('[data-tl-summary]'), /3 open · 1 without a due date/);
    assert.equal(await page.locator('[data-marker="l1"][data-overdue]').count(), 1);
    assert.equal(await page.locator('[data-marker="l2"]').count(), 1);
    assert.equal(await page.locator('[data-marker="l3"]').count(), 0);
    assert.equal(await page.locator('[data-day="2026-12-05"].off').count(), 1, 'Saturday greyed');
    assert.equal(await page.locator('[data-day]').count(), 122);
    assert.equal(await page.locator('[data-now]').count(), 1);
    await shot(page, 'calendar-all');
    await page.click('[data-block="m2"]');
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await page.textContent('[data-dialog="card"]'), /2238 · Gear/);
    await page.click('[data-dialog="card"] [aria-label="Close"]');
    await page.click('[data-marker="l1"]');
    await page.waitForSelector('[data-dialog="card"] >> text=Calibrate height gauge');
  },
  'admin: one machine shows a taller lane and the task table': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="calendar"]');
    await page.click('[data-cal-mode="CMM"]');
    assert.deepEqual(await page.$$eval('[data-lane]', (els) => els.map((e) => e.dataset.lane)), ['CMM']);
    const rows = await page.$$eval('[data-cal-row]', (els) => els.map((e) => e.dataset.calRow));
    assert.deepEqual(rows, ['m1', 'm2', 'm3', 'm4']);
    const cells = (id) => page.$$eval(`[data-cal-row="${id}"] td`, (tds) => tds.map((td) => td.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(await cells('m2'), ['2', '2238 · Gear Urgent', 'Open', '1 h 8 min', 'Wed 2 Dec, 10:47 am', 'Wed 2 Dec, 11:55 am']);
    assert.match((await cells('m1'))[3], /1 h 10 min \(5 min left\)/);
    assert.equal((await cells('m4'))[5], 'Wed 2 Dec, 2:30 pm');
    await shot(page, 'calendar-cmm');
    await page.click('[data-cal-mode="Atos Q"]');
    assert.deepEqual(await page.$$eval('[data-cal-row]', (els) => els.map((e) => e.dataset.calRow)), ['q1', 'q2', 'q3', 'q4']);
    await page.click('[data-cal-row="q3"] .card-open');
    await page.waitForSelector('[data-dialog="card"] >> text=3071 · Housing');
    await page.click('[data-dialog="card"] [aria-label="Close"]');
    await page.click('[data-cal-mode="all"]');
    assert.equal(await page.locator('[data-cal-table]').count(), 0);
    assert.equal(await page.locator('[data-lane]').count(), 4);
  },
  'admin: a longer shift for the CMM moves its Booked until date; removing it moves it back': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', extraCmm: '6' }); // 558 min of CMM work from 10:42
    await page.click('[data-tab="calendar"]');
    assert.equal(await until(page, 'CMM'), 'Booked until Thu 3 Dec, 11:30 am');
    const atosQ = await until(page, 'Atos Q');
    await page.fill('input[name="chFrom"]', '2026-12-02');
    await page.uncheck('input[name="chAll"]');
    await page.click('[data-add-change]');
    assert.equal((await page.textContent('[data-change-error]')).trim(), 'Pick which machines this is for.');
    await page.check('[data-ch-machine="CMM"]');
    await page.fill('input[name="chStart"]', '06:00');
    await page.fill('input[name="chEnd"]', '22:00');
    await page.fill('input[name="chNote"]', 'Long shift');
    await page.click('[data-add-change]');
    await page.waitForSelector('[data-change]');
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 8:00 pm');
    assert.equal(await until(page, 'Atos Q'), atosQ, 'other machines keep their date');
    assert.match(await page.textContent('[data-change]'), /Wed 2 Dec 2026 · CMM · 06:00–22:00 · Long shift/);
    assert.equal(await page.locator('[data-day="2026-12-02"][data-changed] [data-day-note]').textContent(), 'Long shift');
    const saved = await doc(page, 'settings/hours');
    assert.deepEqual(saved.changes.map(({ id, ...c }) => c), [{ from: '2026-12-02', to: '2026-12-02', machines: ['CMM'], start: '06:00', end: '22:00', closed: false, note: 'Long shift' }]);
    assert.equal(saved.week[1].start, '08:00');
    await shot(page, 'calendar-long-shift');
    await page.click('[data-remove-change]');
    await page.waitForFunction(() => !document.querySelector('[data-change]'));
    assert.equal(await until(page, 'CMM'), 'Booked until Thu 3 Dec, 11:30 am');
    // A closed Thursday for every machine pushes it to Friday.
    await page.fill('input[name="chFrom"]', '2026-12-03');
    await page.click('[data-ch-kind="closed"]');
    await page.fill('input[name="chNote"]', 'Stocktake');
    await page.click('[data-add-change]');
    await page.waitForSelector('[data-change]');
    assert.equal(await until(page, 'CMM'), 'Booked until Fri 4 Dec, 11:30 am');
    assert.match(await page.textContent('[data-change]'), /All machines · Closed · Stocktake/);
    assert.equal(await page.locator('[data-day="2026-12-03"].off').count(), 1);
  },
  'admin: changing the normal weekly hours moves the forecast': async ({ open, assert }) => {
    const page = await open({ role: 'admin', extraCmm: '6' });
    await page.click('[data-tab="calendar"]');
    await page.uncheck('[data-week-open="4"]'); // Thursday off
    await page.fill('input[name="end3"]', '17:30'); // Wednesday to 17:30
    await page.click('[data-save-week]');
    await page.waitForSelector('[data-week-msg]');
    // Wed 10:42-17:30 = 408 min, then Thu off, Fri 08:00 + 150 min.
    assert.equal(await until(page, 'CMM'), 'Booked until Fri 4 Dec, 10:30 am');
    const saved = await doc(page, 'settings/hours');
    assert.equal(saved.week[4] ?? null, null);
    assert.deepEqual(saved.week[3], { start: '08:00', end: '17:30' });
    await page.fill('input[name="end3"]', '07:00');
    await page.click('[data-save-week]');
    assert.equal((await page.textContent('[data-week-msg]')).trim(), 'On Wednesday the end time must be after the start time.');
  },
  'team: Calendar View is read-only and opens cards': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-calendar-view]');
    await page.waitForSelector('[data-calendar]');
    assert.equal(await page.locator('[data-my]').count(), 0);
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 2:30 pm');
    assert.equal(await page.locator('[data-add-change], [data-save-week], [data-remove-change], [data-lab-hours] input').count(), 0);
    assert.equal((await page.textContent('[data-lab-hours] dd[data-week-day="1"]')).trim(), '08:00–16:30');
    assert.equal((await page.textContent('[data-lab-hours] dd[data-week-day="6"]')).trim(), 'Off');
    await page.click('[data-cal-mode="Atos C"]');
    assert.deepEqual(await page.$$eval('[data-cal-row]', (els) => els.map((e) => e.dataset.calRow)), ['c1', 'c2', 'c3']);
    await page.click('[data-block="c3"]');
    await page.waitForSelector('[data-dialog="card"] >> text=2238 · Gear');
    await page.click('[data-dialog="card"] [aria-label="Close"]');
    await page.click('[data-calendar-view]');
    await page.waitForSelector('[data-my]');
  },
  'tablet and laptop sizes: no sideways page scroll; the TV has no Calendar View': async ({ open, shot, assert }) => {
    for (const viewport of [{ width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      const page = await open({ role: 'admin' }, viewport);
      await page.click('[data-tab="calendar"]');
      await page.waitForSelector('[data-calendar]');
      await noSideScroll(page, assert, viewport.width);
      const box = await page.locator('[data-cal-scroll]').boundingBox();
      assert.ok(box.width > 300 && box.x + box.width <= viewport.width, `timeline ${JSON.stringify(box)}`);
      await page.click('[data-cal-mode="CMM"]');
      await noSideScroll(page, assert, viewport.width);
      const team = await open({ role: 'team' }, viewport);
      await team.click('[data-calendar-view]');
      await noSideScroll(team, assert, viewport.width);
      if (viewport.width === 1024) await shot(team, 'calendar-team-tablet');
    }
    const tv = await open({ role: 'tv' });
    assert.equal(await tv.locator('[data-calendar-view], [data-tab="calendar"], [data-calendar]').count(), 0);
  },
};
