import { labSetup, closeLabSetup } from './menus.mjs';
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
    assert.deepEqual(lanes, ['Atos Q', 'Atos C', 'CMM', 'Unassigned', 'Task List']); // 1.5.0: Unassigned (no machine yet)
    // CMM: m1 running and already over its estimate (0 min left; was a made-up 5 min before r2 #4) + m5 38 + m2 68 + m3 95 + m4 60 = 261 min from 10:42.
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later (was 2:25 pm, 3 h 43 min left, blocks m1, m2, m3, m4).
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 3:03 pm');
    assert.match(await page.textContent('[data-lane-head="CMM"] [data-work]'), /4 h 21 min left/);
    const order = await page.$$eval('[data-lane="CMM"] [data-block]', (els) => [...new Set(els.map((e) => e.dataset.block))]);
    assert.deepEqual(order, ['m1', 'm5', 'm2', 'm3', 'm4']);
    assert.match(await page.getAttribute('[data-block="m2"]', 'class'), /urgent/);
    assert.match(await page.getAttribute('[data-block="m1"]', 'class'), /in_progress/);
    assert.match(await page.getAttribute('[data-lane="Atos C"] [data-block="c2"]', 'class'), /paused/);
    // Task List lane: l1 overdue (red, shown on today), l2 due today, l3 has no due date.
    assert.match(await page.textContent('[data-tl-summary]'), /3 to do · 1 without a due date/);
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
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later: m5 is 2nd and m2 starts after it (were rows m1, m2, m3, m4; m2 2nd, 10:42 am – 11:50 am; m4 ends 2:25 pm).
    assert.deepEqual(rows, ['m1', 'm5', 'm2', 'm3', 'm4']);
    const cells = (id) => page.$$eval(`[data-cal-row="${id}"] td`, (tds) => tds.map((td) => td.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(await cells('m2'), ['3', '2238 · Gear Urgent', 'No one', '1 h 8 min', 'Wed 2 Dec, 11:20 am', 'Wed 2 Dec, 12:28 pm']);
    assert.match((await cells('m1'))[3], /1 h 10 min \(over by 1 h 2 min\)/); // r2 #4: was "(5 min left)"
    assert.match((await cells('m5'))[3], /1 h \(38 min left\)/);
    assert.equal((await cells('m4'))[5], 'Wed 2 Dec, 3:03 pm');
    await shot(page, 'calendar-cmm');
    await page.click('[data-cal-mode="Atos Q"]');
    assert.deepEqual(await page.$$eval('[data-cal-row]', (els) => els.map((e) => e.dataset.calRow)), ['q1', 'q2', 'q3', 'q4']);
    await page.click('[data-cal-row="q3"] .card-open');
    await page.waitForSelector('[data-dialog="card"] >> text=3071 · Housing');
    await page.click('[data-dialog="card"] [aria-label="Close"]');
    await page.click('[data-cal-mode="all"]');
    assert.equal(await page.locator('[data-cal-table]').count(), 0);
    assert.equal(await page.locator('[data-lane]').count(), 5); // 1.5.0: with Unassigned
  },
  'admin: a longer shift for the CMM moves its Booked until date; removing it moves it back': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', extraCmm: '6' }); // 553 min of CMM work from 10:42
    await page.click('[data-tab="calendar"]');
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later (was 11:25 am here and below; 7:55 pm with the long shift; Fri 11:25 am with Thursday closed).
    assert.equal(await until(page, 'CMM'), 'Booked until Thu 3 Dec, 12:03 pm');
    const atosQ = await until(page, 'Atos Q');
    await labSetup(page); // pass 2: lab hours and schedule changes are in the "Lab hours & down time" drawer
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
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 8:33 pm');
    assert.equal(await until(page, 'Atos Q'), atosQ, 'other machines keep their date');
    assert.match(await page.textContent('[data-change]'), /Wed 2 Dec 2026 · CMM · 6:00 am – 10:00 pm · Long shift/);
    assert.equal(await page.locator('[data-day="2026-12-02"][data-changed] [data-day-note]').textContent(), 'Long shift');
    const saved = await doc(page, 'settings/hours');
    assert.deepEqual(saved.changes.map(({ id, ...c }) => c), [{ from: '2026-12-02', to: '2026-12-02', machines: ['CMM'], start: '06:00', end: '22:00', closed: false, note: 'Long shift' }]);
    assert.equal(saved.week[1].start, '08:00');
    await shot(page, 'calendar-long-shift');
    await page.click('[data-remove-change]');
    await page.click('[data-confirm-remove]'); // r2 #9: Remove asks first
    await page.waitForFunction(() => !document.querySelector('[data-change]'));
    assert.equal(await until(page, 'CMM'), 'Booked until Thu 3 Dec, 12:03 pm');
    // A closed Thursday for every machine pushes it to Friday.
    await page.fill('input[name="chFrom"]', '2026-12-03');
    await page.click('[data-ch-kind="closed"]');
    await page.fill('input[name="chNote"]', 'Stocktake');
    await page.click('[data-add-change]');
    await page.waitForSelector('[data-change]');
    assert.equal(await until(page, 'CMM'), 'Booked until Fri 4 Dec, 12:03 pm');
    assert.match(await page.textContent('[data-change]'), /All machines · Closed · Stocktake/);
    assert.equal(await page.locator('[data-day="2026-12-03"].off').count(), 1);
  },
  'admin: changing the normal weekly hours moves the forecast': async ({ open, assert }) => {
    const page = await open({ role: 'admin', extraCmm: '6' });
    await page.click('[data-tab="calendar"]');
    await labSetup(page);
    await page.uncheck('[data-week-open="4"]'); // Thursday off
    await page.fill('input[name="end3"]', '17:30'); // Wednesday to 17:30
    await page.click('[data-save-week]');
    await page.waitForSelector('[data-week-msg]');
    // Wed 10:42-17:30 = 408 min, then Thu off, Fri 08:00 + 183 min.
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later (was Fri 08:00 + 145 min, 10:25 am).
    assert.equal(await until(page, 'CMM'), 'Booked until Fri 4 Dec, 11:03 am');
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
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later (was 2:25 pm).
    assert.equal(await until(page, 'CMM'), 'Booked until Wed 2 Dec, 3:03 pm');
    await labSetup(page); // pass 2: read-only, in the "Lab hours & down time" drawer
    await page.waitForSelector('[data-lab-hours]');
    assert.equal(await page.locator('[data-add-change], [data-save-week], [data-remove-change], [data-lab-hours] input, [data-unattended] input').count(), 0);
    assert.equal((await page.textContent('[data-lab-hours] dd[data-week-day="1"]')).trim(), '8:00 am – 4:30 pm'); // r2 #33: 12-hour clock
    assert.equal((await page.textContent('[data-lab-hours] dd[data-week-day="6"]')).trim(), 'Off');
    await closeLabSetup(page);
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

const box = (page, sel) => page.locator(sel).first().boundingBox();

tests['r2 #3 #4: colour key, an hour scale in Hours zoom, and running jobs drawn from now, wide enough to see and click'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin' }, { width: 1024, height: 768 });
  await page.click('[data-tab="calendar"]');
  await page.waitForSelector('[data-calendar]');
  const key = (await page.textContent('[data-cal-key]')).replace(/\s+/g, ' ');
  for (const k of ['In progress', 'Over its estimate', 'Paused', 'Urgent', 'Waiting', 'No estimate', 'Closed', 'Overdue', 'Due today', 'Due later']) assert.ok(key.includes(k), `key has ${k}`);
  assert.match(await page.textContent('[data-pick-hint]'), /Pick a machine above for each task's start and finish times/);
  await page.click('[data-cal-zoom="hours"]');
  const labels = await page.$$eval('[data-hour-label]', (els) => els.slice(0, 8).map((e) => e.textContent.trim()));
  assert.deepEqual(labels, ['8 am', '9 am', '10 am', '11 am', '12 pm', '1 pm', '2 pm', '3 pm']);
  const nowX = (await box(page, '[data-now]')).x;
  for (const id of ['q1', 'c1', 'm1']) {
    const b = await box(page, `[data-block="${id}"]`);
    assert.ok(b.width >= 24, `${id} is ${b.width}px wide`);
    assert.ok(b.x >= nowX - 1, `${id} starts at the now line`);
    assert.match(await page.getAttribute(`[data-block="${id}"]`, 'class'), /in_progress/);
  }
  // The three running jobs started at 8:30 are past their estimates in the sample data: marked over, with no made-up time
  // left. Clarity round 2 (C2B3): the sample data also has m5 on the CMM, on track; m1 and m5 both start at now, so they
  // are drawn side by side (m1 used to be the only running job there, and the click below needs it not covered).
  assert.equal(await page.locator('[data-block="m1"][data-over]').count(), 1);
  assert.equal(await page.locator('[data-block="m5"][data-over]').count(), 0);
  const [m1, m5] = [await box(page, '[data-block="m1"]'), await box(page, '[data-block="m5"]')];
  assert.ok(m5.x >= m1.x + m1.width - 1, 'side by side, not one over the other');
  assert.match(await page.getAttribute('[data-block="m1"]', 'title'), /over by 1 h 2 min/);
  await shot(page, 'calendar-hours-key-tablet');
  await page.click('[data-block="m1"]'); // not covered by the next block
  await page.waitForSelector('[data-dialog="card"] >> text=3071 · Housing');
  await page.click('[data-dialog="card"] [aria-label="Close"]');
  await page.click('[data-cal-zoom="days"]');
  assert.ok(await page.locator('[data-hour-scale] .cal-tick').count() > 0, 'Days zoom has hour ticks');
  await page.click('[data-cal-zoom="weeks"]');
  assert.equal(await page.locator('[data-hour-scale]').count(), 0);
};

tests['r2 #27: a job that runs over several days is labelled on each day it is wide enough'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin', seed: 'busy' });
  await page.click('[data-tab="calendar"]');
  for (const zoom of ['hours', 'days']) {
    await page.click(`[data-cal-zoom="${zoom}"]`);
    const blank = await page.$$eval('.cal-block:not(.noest)', (els) => els.filter((e) => e.getBoundingClientRect().width - (parseFloat(e.style.paddingLeft) || 0) >= 50 && !e.querySelector('.cal-job')).length);
    assert.equal(blank, 0, `${zoom}: every block with 50 px or more (1.4.0: room for the whole job number) showing has a label`);
    const repeated = await page.$$eval('[data-lane] .cal-block', (els) => {
      const n = new Map();
      for (const e of els) if (e.querySelector('.cal-job')) n.set(e.dataset.block, (n.get(e.dataset.block) || 0) + 1);
      return [...n.values()].filter((k) => k > 1).length;
    });
    assert.ok(repeated > 0, `${zoom}: some job carries its label on more than one day`);
  }
  await shot(page, 'calendar-busy-days');
};

tests['r2 #14 #27: a team member sees their own jobs outlined and can show only theirs'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'team', who: 'alex', seed: 'busy' });
  await page.click('[data-calendar-view]');
  await page.waitForSelector('[data-calendar]');
  assert.match(await page.textContent('[data-cal-key]'), /Yours/);
  const mine = await page.$$eval('[data-lane] [data-block][data-mine]', (els) => [...new Set(els.map((e) => e.dataset.block))]);
  assert.ok(mine.length >= 10, `Alex's blocks are marked (${mine.length})`);
  assert.ok(await page.$$eval('[data-block][data-mine]', (els) => els.every((e) => /Alex \(you\)/.test(e.title))));
  assert.ok(await page.$eval('[data-block][data-mine]', (e) => getComputedStyle(e).boxShadow !== 'none'), 'outlined');
  const others = await page.locator('[data-lane] [data-block]:not([data-mine])').count();
  assert.ok(others > 0);
  await page.click('[data-only-mine]');
  assert.equal(await page.getAttribute('[data-only-mine]', 'aria-pressed'), 'true');
  assert.equal(await page.locator('[data-lane] [data-block]:not([data-mine])').count(), 0, 'only mine');
  assert.ok(await page.locator('[data-lane] [data-block][data-mine]').count() > 0);
  assert.equal(await page.locator('[data-marker]:not([data-mine])').count(), 0, 'only my Task List items');
  assert.match(await page.textContent('[data-tl-summary]'), /^3 of yours to do/);
  await shot(page, 'calendar-team-only-mine');
  await page.click('[data-cal-mode="CMM"]');
  const rows = await page.$$eval('[data-cal-row]', (els) => els.map((e) => e.hasAttribute('data-mine')));
  assert.ok(rows.length > 0 && rows.every(Boolean), 'the table lists only mine too');
  await page.click('[data-only-mine]');
  assert.ok(await page.locator('[data-cal-row]:not([data-mine])').count() > 0);
  assert.ok(await page.locator('[data-cal-row].mine').count() > 0, 'mine highlighted in the table');
  // The admin's Calendar View has no "mine" toggle.
  const admin = await open({ role: 'admin' });
  await admin.click('[data-tab="calendar"]');
  assert.equal(await admin.locator('[data-only-mine], [data-block][data-mine]').count(), 0);
};

tests['r2 #2: unsaved weekly hours say so and can be discarded; leaving the tab asks first (1.4.0)'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin', seed: 'busy' });
  await page.click('[data-tab="calendar"]');
  const before = await until(page, 'CMM');
  await labSetup(page);
  assert.equal(await page.isDisabled('[data-save-week]'), true, 'nothing to save yet');
  assert.equal(await page.locator('[data-week-unsaved]').count(), 0);
  await page.uncheck('[data-week-open="5"]');
  await page.fill('input[name="start1"]', '07:00');
  assert.match(await page.textContent('[data-week-unsaved]'), /Unsaved changes/);
  assert.equal(await page.isDisabled('[data-save-week]'), false);
  await shot(page, 'calendar-week-unsaved');
  await page.click('[data-discard-week]');
  assert.equal(await page.isChecked('[data-week-open="5"]'), true);
  assert.equal(await page.inputValue('input[name="start1"]'), '08:00');
  assert.equal(await page.locator('[data-week-unsaved]').count(), 0);
  // Changed again, then left for another tab: back on the Calendar View it shows the saved hours.
  await page.uncheck('[data-week-open="5"]');
  // Pass 2: closing the drawer keeps the draft (still marked unsaved); 1.4.0: leaving the Calendar View asks, and Discard drops it.
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-dialog="lab-setup"]', { state: 'detached' });
  await labSetup(page);
  assert.equal(await page.isChecked('[data-week-open="5"]'), false, 'kept while still on the Calendar View');
  assert.match(await page.textContent('[data-week-unsaved]'), /Unsaved changes/);
  await closeLabSetup(page);
  await page.click('[data-tab="history"]');
  await page.click('[data-ask-discard]');
  await page.waitForSelector('[data-tab="history"][aria-pressed="true"]');
  await page.click('[data-tab="calendar"]');
  await labSetup(page);
  assert.equal(await page.isChecked('[data-week-open="5"]'), true, 'the draft was dropped');
  assert.equal(await page.locator('[data-week-unsaved]').count(), 0);
  assert.equal(await until(page, 'CMM'), before);
  // Putting a field back the way it was is not a change.
  await page.fill('input[name="start1"]', '07:00');
  await page.fill('input[name="start1"]', '08:00');
  assert.equal(await page.locator('[data-week-unsaved]').count(), 0);
};

tests['r2 #9: a schedule change that is already over is refused; Remove asks first'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin' });
  await page.click('[data-tab="calendar"]');
  await labSetup(page);
  await page.fill('input[name="chFrom"]', '2026-10-12');
  await page.click('[data-add-change]');
  assert.equal((await page.textContent('[data-change-error]')).trim(), 'That date has passed, so it would not change anything. Check the dates.');
  assert.equal(await page.locator('[data-change]').count(), 0);
  assert.equal((await page.evaluate(() => window.__fake.doc('settings/hours'))), null, 'nothing saved');
  await page.fill('input[name="chFrom"]', '2026-12-24');
  await page.fill('input[name="chTo"]', '2027-01-01');
  await page.click('[data-ch-kind="closed"]');
  await page.fill('input[name="chNote"]', 'Christmas shutdown');
  await page.click('[data-add-change]');
  await page.waitForSelector('[data-change]');
  await page.click('[data-remove-change]');
  assert.match(await page.textContent('[data-confirm-remove-change]'), /Remove this change\?/);
  await shot(page, 'calendar-remove-confirm');
  await page.click('[data-cancel-remove]');
  assert.equal(await page.locator('[data-change]').count(), 1, 'Cancel keeps it');
  await page.click('[data-remove-change]');
  await page.click('[data-confirm-remove]');
  await page.waitForFunction(() => !document.querySelector('[data-change]'));
};

tests['1.4.0: closed days are thin strips; Expanded names every short job in a callout joined by a line, never overlapping'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin', seed: 'busy' });
  await page.click('[data-tab="calendar"]');
  await page.click('[data-cal-zoom="days"]');
  const w = (d) => page.$eval(`[data-day="${d}"]`, (e) => e.getBoundingClientRect().width);
  assert.ok(await w('2026-12-05') < 24, 'Saturday is a thin strip');
  assert.ok(await w('2026-12-07') >= 100, 'Monday keeps its width');
  assert.equal(await page.locator('[data-callout]').count(), 0, 'no callouts until Expanded');
  await page.click('[data-cal-expanded]');
  assert.equal(await page.getAttribute('[data-cal-expanded]', 'aria-pressed'), 'true');
  // Every block too narrow for its job number has a callout with the job number in it.
  const res = await page.evaluate(() => {
    // A job over several days is named on its pieces wide enough for a label; one with no such piece needs a callout.
    const all = [...document.querySelectorAll('[data-lane] .cal-block:not(.noest)')];
    const labelled = new Set(all.filter((b) => b.querySelector('.cal-job')).map((b) => b.dataset.block));
    const unnamed = [...new Set(all.map((b) => b.dataset.block))].filter((id) => !labelled.has(id));
    const missing = unnamed.filter((id) => !document.querySelector(`[data-callout="${id}"]`));
    const boxes = [...document.querySelectorAll('[data-callout]')].map((c) => ({ id: c.dataset.callout, lane: c.closest('[data-lane]').dataset.lane, r: c.getBoundingClientRect() }));
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r; const b = boxes[j].r;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push([boxes[i].id, boxes[j].id]);
    }
    return { n: boxes.length, missing, overlaps, lines: document.querySelectorAll('.cal-leader').length };
  });
  assert.ok(res.n > 5, `callouts: ${res.n}`);
  assert.deepEqual(res.missing, [], 'every short job has its callout');
  assert.deepEqual(res.overlaps, [], 'no two callouts overlap');
  assert.equal(res.lines, res.n, 'one line each');
  await shot(page, 'calendar-expanded');
  // A tap on a callout opens that job.
  const id = await page.getAttribute('[data-callout]', 'data-callout');
  await page.click(`[data-callout="${id}"]`);
  await page.waitForSelector('[data-dialog="card"]');
  await page.keyboard.press('Escape');
  // Remembered on this PC.
  await page.click('[data-tab="board"]');
  await page.click('[data-tab="calendar"]');
  assert.equal(await page.getAttribute('[data-cal-expanded]', 'aria-pressed'), 'true');
};

tests['1.4.0: no two bars in a lane ever overlap, at every zoom, with or without labels for short jobs'] = async ({ open, assert }) => {
  const page = await open({ role: 'admin', seed: 'busy' });
  await page.click('[data-tab="calendar"]');
  // CMM has two jobs running at once in the sample (one already over its estimate): they sit side by side.
  for (const zoom of ['hours', 'days', 'weeks']) {
    for (const labels of [false, true]) {
      await page.click(`[data-cal-zoom="${zoom}"]`);
      const pressed = (await page.getAttribute('[data-cal-expanded]', 'aria-pressed')) === 'true';
      if (pressed !== labels) await page.click('[data-cal-expanded]');
      const bad = await page.evaluate(() => {
        const out = [];
        for (const lane of document.querySelectorAll('[data-lane]')) {
          const r = [...lane.querySelectorAll(':scope > .cal-block')].map((b) => ({ id: b.dataset.block, l: b.offsetLeft, r: b.offsetLeft + b.offsetWidth })).sort((a, b) => a.l - b.l);
          for (let i = 1; i < r.length; i++) if (r[i].l < r[i - 1].r - 0.5) out.push(`${lane.dataset.lane}: ${r[i - 1].id} / ${r[i].id}`);
        }
        return out;
      });
      assert.deepEqual(bad, [], `${zoom}${labels ? ' with labels' : ''}`);
    }
  }
  // The timeline gets the width: the machine column is narrow.
  assert.ok(await page.$eval('.cal-heads', (e) => e.getBoundingClientRect().width) <= 152);
};
