import { me, openCol, details, wholeBoard, myTasks, moreDetails, labSetup, closeLabSetup } from './menus.mjs';
// v1.2: machine down time, Needed by / At risk, and parts-done progress (clock: Wed 2 Dec 2026, 10:42 am).
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const write = (page, p, data) => page.evaluate(([x, d]) => window.__fake.write('update', x, d), [p, data]);
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());

export const tests = {
  'admin: mark the CMM down from the board, see it on board, TV and calendar, then end it': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openCol(page, 'CMM'); // Redesign: Mark down now… is in the column's "⋯" menu
    await page.click('[data-mark-down="CMM"]');
    await page.waitForSelector('[data-down-form]');
    assert.equal(await page.inputValue('select[name="downMachine"]'), 'CMM');
    await page.selectOption('select[name="downReason"]', 'Calibration');
    await page.fill('input[name="downBack"]', '2026-12-02T14:00');
    await page.fill('input[name="downNote"]', 'Annual calibration');
    await page.click('[data-add-down]');
    await page.waitForSelector('[data-down-machine="CMM"] [data-down-current]');
    const saved = (await doc(page, 'settings/downtime')).list[0];
    assert.deepEqual([saved.machine, saved.reason, saved.note, saved.by], ['CMM', 'Calibration', 'Annual calibration', 'lead']);
    assert.equal(new Date(saved.to).getHours(), 14);
    // Calendar: the lane is shaded and the forecast starts at 2:00 pm (261 min of work: 2:00 → 4:30 pm, then Thu 8:00 → 9:51 am).
    // Clarity round 2 (C2B3): 38 min more than before (was 223 min, 9:13 am): the sample data's on-track job m5 is on the CMM.
    assert.equal(await page.locator('[data-lane="CMM"] [data-down-window]').count(), 1);
    assert.equal(await page.getAttribute('[data-lane-head="CMM"] [data-down-badge]', 'title'), 'Down — Calibration, back 2:00 pm');
    assert.equal(await text(page, '[data-lane-head="CMM"] [data-booked-until]'), 'Booked until Thu 3 Dec, 9:51 am');
    await shot(page, 'features-down-calendar');
    await closeLabSetup(page); // pass 2: down time is in the Calendar's "Lab hours & down time" drawer
    // Board: the column says so, in plain words.
    await page.click('[data-tab="board"]');
    assert.match(await text(page, '[data-down="CMM"]'), /^Down — Calibration, back 2:00 pm · Annual calibration/);
    assert.equal(await page.locator('[data-col="CMM"][data-machine-down]').count(), 1);
    await openCol(page, 'CMM');
    assert.equal(await page.locator('[data-mark-down="CMM"]').count(), 0, 'not offered while it is down');
    await page.keyboard.press('Escape');
    await shot(page, 'features-down-board');
    // TV preview.
    await me(page, '[data-preview="tv"]');
    await page.waitForSelector('[data-tv-preview] [data-col="CMM"] .tv-down');
    assert.match(await text(page, '[data-tv-preview] [data-col="CMM"] .tv-down'), /Down — Calibration, back 2:00 pm/);
    await shot(page, 'features-down-tv');
    await page.click('[data-exit-preview]');
    // Back up: the column is normal again and the past list has it.
    await page.click('[data-end-down]');
    // 1.4.0 (pass 2, #6): it asks first, naming who marked it down.
    await page.waitForSelector('[data-end-down-confirm]');
    assert.match(await text(page, '[data-end-down-confirm]'), /CMM back up now\? Down since/);
    await page.click('[data-end-down-yes]');
    await page.waitForSelector('[data-down="CMM"]', { state: 'detached' });
    await page.click('[data-tab="calendar"]');
    await labSetup(page);
    await page.click('[data-down-past="CMM"] summary');
    assert.match(await text(page, '[data-down-past="CMM"]'), /Past down time \(1\).*Wed 2 Dec, 10:42 am – 10:42 am .* Calibration · Annual calibration/);
    // Clarity round 2 (C2B3): the sample data has one more running job on the CMM, m5 (on track: 38 min left), so the CMM forecast ends 38 min later (was 2:25 pm).
    assert.equal(await text(page, '[data-lane-head="CMM"] [data-booked-until]'), 'Booked until Wed 2 Dec, 3:03 pm');
  },
  'admin: down with no back time makes the CMM forecast unknown; a planned window is shaded and listed': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="calendar"]');
    await labSetup(page); // pass 2: down time is in the "Lab hours & down time" drawer
    await page.selectOption('select[name="downMachine"]', 'CMM');
    await page.selectOption('select[name="downReason"]', 'Other');
    await page.click('[data-add-down]');
    assert.equal(await text(page, '[data-down-error]'), 'Say what the down time is for.');
    await page.selectOption('select[name="downReason"]', 'Breakdown');
    await page.click('[data-add-down]');
    await page.waitForSelector('[data-down-machine="CMM"] [data-down-current]');
    assert.equal(await text(page, '[data-lane-head="CMM"] [data-booked-until]'), 'Finish unknown while down');
    // A planned window on the Atos Q tomorrow morning.
    await page.selectOption('select[name="downMachine"]', 'Atos Q');
    await page.click('[data-down-kind="planned"]');
    await page.fill('input[name="downFrom"]', '2026-12-03T08:00');
    await page.fill('input[name="downTo"]', '2026-12-03T12:00');
    await page.selectOption('select[name="downReason"]', 'Maintenance');
    await page.click('[data-add-down]');
    await page.waitForSelector('[data-down-machine="Atos Q"] [data-down-planned]');
    assert.match(await text(page, '[data-down-machine="Atos Q"] [data-down-planned]'), /Planned down — Maintenance, Thu 3 Dec, 8:00 am to 12:00 pm/);
    assert.equal(await page.locator('[data-lane="Atos Q"] [data-down-window]').count(), 1);
    await closeLabSetup(page);
    await page.click('[data-cal-mode="CMM"]');
    const finishes = await page.$$eval('[data-cal-row] [data-finish]', (tds) => tds.map((td) => td.textContent.trim()));
    assert.deepEqual([...new Set(finishes)], ['unknown while down']);
    await shot(page, 'features-down-unknown');
    await page.click('[data-tab="board"]');
    assert.match(await text(page, '[data-down="CMM"]'), /Down — Breakdown, back time not known/);
    assert.match(await text(page, '[data-down-ahead="Atos Q"]'), /Planned down — Maintenance, Thu 3 Dec/);
    // Setting a back time later brings the forecast back.
    await page.click('[data-tab="calendar"]');
    await labSetup(page);
    await page.click('[data-down-machine="CMM"] [data-change-back]');
    await page.fill('input[name="downBackEdit"]', '2026-12-02T13:00');
    await page.click('[data-save-back]');
    await page.waitForFunction(() => document.querySelector('[data-lane-head="CMM"] [data-booked-until]').textContent.includes('Booked until'));
  },
  'team (1.4.0): sees a machine is down, ends it, and marks a machine down now; planning and removing stay with the lead': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    const list = [{ id: 'd1', machine: 'Atos C', from: new Date(2026, 11, 2, 9).toISOString(), to: null, reason: 'Calibration', note: '', by: 'lead' }];
    await page.evaluate((l) => window.__fake.write('set', 'settings/downtime', { list: l }), list);
    await wholeBoard(page);
    await page.waitForSelector('[data-board] [data-col="Atos C"] [data-down-state]', { timeout: 10000 });
    assert.match(await text(page, '[data-board] [data-col="Atos C"] [data-down-state]'), /Down — Calibration, back time not known/);
    assert.equal(await page.locator('[data-board] [data-end-down="d1"]').count(), 1, 'End down time on the board');
    await page.click('[data-calendar-view]');
    await labSetup(page);
    await page.waitForSelector('[data-downtime]');
    assert.equal(await text(page, '[data-lane-head="Atos C"] [data-booked-until]'), 'Finish unknown while down');
    assert.equal(await page.locator('[data-downtime] [data-end-down="d1"]').count(), 1);
    assert.equal(await page.locator('[data-downtime] [data-remove-down], [data-downtime] [data-change-back]').count(), 0, 'removing and back times are the lead\'s');
    assert.equal(await page.locator('[data-down-kind="planned"]').count(), 0, 'no Planned ahead');
    assert.match(await text(page, '[data-downtime] .bh'), /Planning down time, back times and removing a mistake: ask the lab lead/);
    await page.selectOption('select[name="downMachine"]', 'CMM');
    await page.selectOption('select[name="downReason"]', 'Breakdown');
    await page.click('[data-add-down]');
    await page.waitForSelector('[data-down-added]');
    let l;
    for (let i = 0; i < 50; i++) { l = (await page.evaluate(() => window.__fake.doc('settings/downtime'))).list; if (l.length === 2) break; await page.waitForTimeout(100); }
    assert.deepEqual(l.map((e) => [e.machine, e.by]), [['Atos C', 'lead'], ['CMM', 'alex']]);
  },
  'Needed by: Add task stores it; late and at-risk tasks are flagged on board, TV, card panel and calendar': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', extraCmm: '30' });
    // Add task with Needed by and Requested by.
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Atos C"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '4');
    await moreDetails(page); // pass 2: optional fields are under "More details"
    await page.fill('input[name="neededBy"]', '2026-12-04');
    await page.fill('input[name="requestedBy"]', 'Production');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const added = await page.evaluate(() => [...document.querySelectorAll('[data-col="Atos C"] [data-task]')].map((e) => e.dataset.task).pop());
    const t = await doc(page, `tasks/${added}`);
    assert.deepEqual([t.neededBy, t.requestedBy], ['2026-12-04', 'Production']);
    assert.equal(await page.locator(`[data-task="${added}"] [data-risk]`).count(), 0, 'in time: no chip');
    // Redesign: the Needed by date itself is in the card panel (rows show at most one flag).
    await details(page, added);
    assert.match(await text(page, '[data-dialog="card"] .dd.date:has(input[name="neededBy"])'), /^Fri 4 Dec · on track, expected /);
    await page.click('[data-close-card]');
    // m4 was needed yesterday (Late); x29 is far down a long CMM queue but needed tomorrow (At risk).
    await write(page, 'tasks/m4', { neededBy: '2026-12-01' });
    await write(page, 'tasks/x29', { neededBy: '2026-12-03', requestedBy: 'Customer' });
    await page.waitForSelector('[data-task="x29"] [data-risk="risk"]', { timeout: 10000 });
    assert.equal(await text(page, '[data-task="m4"] [data-risk]'), 'Late');
    assert.equal(await text(page, '[data-task="x29"] [data-risk]'), 'At risk');
    await shot(page, 'features-risk-board');
    // Card panel: the longer words; the admin can change the date there.
    await details(page, 'x29');
    // Clarity round 1 (A3): on its own line under the date, without repeating it (was "At risk · expected …, needed Thu 3 Dec").
    assert.match(await text(page, '[data-risk-line]'), /^At risk: expected \w{3} \d+ Dec$/);
    assert.equal(await page.inputValue('[data-dialog="card"] input[name="requestedBy"]'), 'Customer');
    await page.fill('[data-dialog="card"] input[name="neededBy"]', '2027-03-01');
    await page.press('[data-dialog="card"] input[name="neededBy"]', 'Enter');
    await page.waitForSelector('[data-risk-line]', { state: 'detached' });
    assert.equal((await doc(page, 'tasks/x29')).neededBy, '2027-03-01');
    await page.fill('[data-dialog="card"] input[name="neededBy"]', '2026-12-03');
    await page.press('[data-dialog="card"] input[name="neededBy"]', 'Enter');
    await page.waitForSelector('[data-risk-line]');
    await page.click('[data-close-card]');
    // Calendar: outlined blocks and a chip in the one-machine table.
    await page.click('[data-tab="calendar"]');
    assert.match(await page.getAttribute('[data-lane="CMM"] [data-block="m4"]', 'class'), /risk late/);
    assert.match(await page.getAttribute('[data-lane="CMM"] [data-block="x29"]', 'class'), /risk/);
    await page.click('[data-cal-mode="CMM"]');
    assert.equal(await text(page, '[data-cal-row="m4"] [data-risk]'), 'Late');
    assert.match(await text(page, '[data-cal-row="x29"] [data-needed-cell]'), /Needed by Thu 3 Dec · for Customer/);
    await shot(page, 'features-risk-calendar');
    // TV.
    await me(page, '[data-preview="tv"]');
    // Clarity round 2 (C2B3): the sample CMM now has two running cards (m5, on track, was added), so on the TV m4 is under
    // "+1 more", which names it (C2B7); it used to be a visible row with the Late chip.
    await page.waitForSelector('[data-tv-preview] [data-col="CMM"] [data-more-late]');
    assert.equal(await text(page, '[data-tv-preview] [data-col="CMM"] [data-more-late]'), '1 late: 1513 Lever');
    assert.equal(await page.locator('[data-tv-preview] [data-row="m4"] [data-risk="late"]').count(), 1, 'the row keeps its chip');
  },
  'a team member (1.4.0) sees Needed by and Requested by and can change them': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await write(page, 'tasks/q1', { neededBy: '2026-12-01', requestedBy: 'Engineer' });
    await page.waitForSelector('[data-my="q1"] [data-risk="late"]', { timeout: 10000 });
    await page.click('[data-my="q1"] [data-open-details]');
    assert.equal(await page.locator('[data-dialog="card"] input[name="neededBy"]').count(), 1);
    assert.equal(await page.inputValue('[data-dialog="card"] input[name="requestedBy"]'), 'Engineer');
    await page.fill('[data-dialog="card"] input[name="requestedBy"]', 'Quality');
    await page.press('[data-dialog="card"] input[name="requestedBy"]', 'Enter');
    let r;
    for (let i = 0; i < 50 && r !== 'Quality'; i++) { r = (await page.evaluate(() => window.__fake.doc('tasks/q1'))).requestedBy; if (r !== 'Quality') await page.waitForTimeout(100); }
    assert.equal(r, 'Quality');
  },
  'parts done: the person running it taps +1 / −1 and sets a number; time left follows; others see the bar': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }); // Alex: q1 (Atos Q) is running
    const box = '[data-my="q1"] [data-progress-edit]';
    await page.waitForSelector(box);
    await page.click(`${box} [data-parts-plus]`);
    await page.waitForSelector(`${box}[data-progress="1/8"]`);
    await page.click(`${box} [data-parts-plus]`);
    await page.waitForSelector(`${box}[data-progress="2/8"]`);
    await page.click(`${box} [data-parts-minus]`);
    await page.waitForSelector(`${box}[data-progress="1/8"]`);
    await page.fill(`${box} input[name="partsDone"]`, '6');
    await page.press(`${box} input[name="partsDone"]`, 'Enter');
    await page.waitForSelector(`${box}[data-progress="6/8"]`);
    const t = await doc(page, 'tasks/q1');
    assert.deepEqual([t.partsDone, t.partsDoneBy], [6, 'alex']);
    // Clarity round 1 (B1): 6 of 8 done in 2 h 12 min is 22 min a part, so 2 to go is 44 min left; one number, no
    // "over by" beside it (was "6 min left" from the 24 min estimate).
    // Clarity round 2 (C2B2): from the rate per part, so with "~" on every screen (was '44 min left').
    assert.equal(await text(page, '[data-my="q1"] [data-left]'), '~44 min left');
    await shot(page, 'features-progress-team');
    // Someone else's running job is not in My tasks, but since 1.4.0 Alex can record its parts from its panel (covering).
    assert.equal(await page.locator('[data-my="m1"]').count(), 0);
    await wholeBoard(page);
    await page.click('[data-board] [data-task="m1"] .card-open');
    assert.equal(await page.locator('[data-dialog="card"] [data-progress-edit]').count(), 1);
    await page.click('[data-close-card]');
    // The whole board shows the bar on the running row.
    assert.equal(await page.locator('[data-board] [data-task="q1"] [data-progress="6/8"]').count(), 1);
    await myTasks(page);
    // Calendar: the block carries the progress.
    await page.click('[data-calendar-view]');
    assert.equal(await page.locator('[data-lane="Atos Q"] [data-block="q1"] [data-block-progress]').count(), 1);
  },
  'parts done: the admin sets it on any running card; the TV shows the bar': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    // Redesign: the board card shows the bar; −/+ and the number are in the card panel.
    await details(page, 'm1');
    const box = '[data-dialog="card"] [data-progress-edit]';
    await page.click(`${box} [data-parts-plus]`);
    await page.waitForSelector(`${box}[data-progress="1/2"]`);
    assert.equal((await doc(page, 'tasks/m1')).partsDoneBy, 'lead');
    await page.click('[data-close-card]');
    await page.waitForSelector('[data-task="m1"] [data-progress="1/2"]');
    // Not on a waiting card.
    await details(page, 'm2');
    assert.equal(await page.locator('[data-dialog="card"] [data-progress-edit]').count(), 0);
    await page.click('[data-close-card]');
    // CMM: m1 took 2 h 12 min for its first part, so its last one is 132 min (B1: was half its 70 min estimate, 35),
    // then 68 + 95 + 60: 355 min. Clarity round 2: one part of two is a half, enough for the rate (C2B2), and the sample CMM
    // has the on-track m5 too (C2B3): + 38 = 393 min (was 5 h 55 min).
    assert.match(await text(page, '[data-col="CMM"] [data-hours]'), /6 h 33 min left/);
    await me(page, '[data-preview="tv"]');
    await page.waitForSelector('[data-tv-preview] [data-card="m1"] [data-progress="1/2"]');
    await shot(page, 'features-progress-tv');
  },
};
