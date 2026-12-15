import { openCol, openCard, me, wholeBoard } from './menus.mjs';
// Clarity review round 1 (Lab Queue Board 1.2.0 after the calmer redesign): the fixes for the admin / newcomer (A1–A11)
// and technician / TV (B1–B13) findings. Clock: Wed 2 Dec 2026, 10:42 am.
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
const write = (page, op, p, data) => page.evaluate(([o, x, d]) => window.__fake.write(o, x, d), [op, p, data]);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
/** A touch screen (pointer: coarse), as on the lab's tablets. */
async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.waitForFunction(() => matchMedia('(pointer: coarse)').matches);
}

export const tests = {
  'A1: a new lab\'s empty board says what to set up, each step ticks itself off; the name chip shows a gear': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'empty', person: 'lead' });
    await page.waitForSelector('[data-setup-list]');
    // Clarity round 2 (C2A3): a first step, "Add yourself, then choose your name", until this PC's name is on the People
    // list (here the admin is 'lead', who isn't on it yet, so the name chip said "Someone"). Was ['people', 'jobs', 'hours'].
    assert.deepEqual(await page.$$eval('[data-setup-step]', (els) => els.map((e) => e.dataset.setupStep)), ['me', 'people', 'jobs', 'hours']);
    assert.equal(await page.locator('[data-setup-step][data-done]').count(), 0);
    assert.equal(await page.locator('[data-me-menu] .me-setup').count(), 1, 'a gear on the name chip');
    await shot(page, 'clarity-c1-setup-list');
    await page.click('[data-setup-go="jobs"]');
    await page.waitForSelector('[data-menu-tab="jobs"]');
    // A job added elsewhere ticks the step off.
    await write(page, 'set', 'jobs/2238', { jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4, atos: { minPerPart: 3 }, estimateFrom: {} });
    await page.click('[data-tab="board"]');
    await page.waitForSelector('[data-setup-step="jobs"][data-done]', { timeout: 10000 });
    await page.click('[data-setup-go="hours"]');
    await page.waitForSelector('[data-dialog="lab-setup"] [data-lab-hours]');
  },
  'A2: Mark complete from a card\'s menu says so with Undo and a way to Done today': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openCard(page, 'q1');
    await page.click('[data-task="q1"] [data-menu] [data-menu-status="done"]');
    await page.waitForSelector('[data-undo-toast]');
    assert.match(await text(page, '[data-undo-toast]'), /^2238 · Gear marked complete Undo Done today/);
    await page.click('[data-undo-toast] [data-undo-complete]');
    await page.waitForSelector('[data-col="Atos Q"] [data-task="q1"][data-status="in_progress"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-undo-toast]').count(), 0);
  },
  'A4: on a waiting card the drawer\'s primary button is Start; on running work it is Mark complete': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // Clarity round 2 (C2A2): Start is primary only for the first job in line on a machine with nothing running, so q1 is
    // paused first and q2 (first in line on the Atos Q) is used (was q3, which is 2nd in line behind a running q1: its Start
    // now asks first, checked in clarity-c2).
    await write(page, 'update', 'tasks/q1', { status: 'paused' });
    await page.waitForSelector('[data-task="q1"][data-status="paused"]', { timeout: 10000 });
    await page.click('[data-task="q2"] [data-open-card]');
    assert.equal(await page.getAttribute('[data-dialog="card"] .detail-actions .btn.primary', 'data-detail-status'), 'in_progress');
    assert.match(await page.getAttribute('[data-dialog="card"] [data-detail-complete]', 'class'), /ghost/);
    await page.click('[data-close-card]');
    await page.click('[data-task="c1"] [data-open-card]');
    assert.equal(await page.locator('[data-dialog="card"] .detail-actions .btn.primary[data-detail-complete]').count(), 1);
  },
  'A5: Add task says the job\'s times in plain words and mentions past runs only when they differ a lot': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // 2238 on the Atos: its last runs took twice its 3 min a part (under 3x, so they are counted).
    const rec = (id, day) => ({ taskId: id, machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'Re-check', assignee: 'alex', doneBy: 'alex',
      finishedAt: `2026-11-${day}T12:00:00Z`, estimatedMin: 24, actualMin: 48, excluded: false });
    await write(page, 'set', 'history/2026-W47', { records: { z1: rec('z1', 16), z2: rec('z2', 17), z3: rec('z3', 18), z4: rec('z4', 19) } });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '8');
    const summary = await text(page, '[data-job-summary]');
    assert.match(summary, /3 min a part · no setup/);
    assert.doesNotMatch(await text(page, '[data-dialog="add"]'), /blank \(0\)|using Entered|History:/);
    // Past runs took about twice the entered time: one quiet line, and one tap puts that time in.
    await page.waitForSelector('[data-est-history]');
    assert.match(await text(page, '[data-est-history]'), /^Past runs took about \d+× longer \(\d+ runs\) · use .+\?$/);
    await page.click('[data-use-history]');
    assert.notEqual(await page.inputValue('input[name="override"]'), '');
    await page.click('[data-cancel]');
    await me(page, '[data-tab="jobs"]');
    assert.doesNotMatch(await page.innerText('[data-job="2238"]'), /History would make|Using history|blank \(0\)/, 'the long words are behind "?"');
    assert.ok(await page.locator('[data-job="2238"] [data-switch-effect] .q').count() > 0);
  },
  'A6: Mark down now from the board starts at Breakdown, says it is done, and goes back to the board': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openCol(page, 'CMM');
    await page.click('[data-mark-down="CMM"]');
    await page.waitForSelector('[data-down-form]');
    assert.equal(await page.inputValue('select[name="downReason"]'), 'Breakdown');
    await page.click('[data-add-down]');
    await page.waitForSelector('[data-down-added]');
    assert.match(await text(page, '[data-down-added]'), /^CMM is marked down\./);
    const inView = await page.$eval('[data-down-added]', (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    assert.ok(inView, 'the confirmation is in view');
    await page.click('[data-back-to-board]');
    await page.waitForSelector('[data-col="CMM"] [data-down="CMM"] [data-end-down]');
    assert.equal(await page.getAttribute('[data-tab="board"]', 'aria-pressed'), 'true');
    assert.equal((await doc(page, 'settings/downtime')).list[0].reason, 'Breakdown');
    // Esc on the drawer opened from the board also goes back to the board.
    await openCol(page, 'Atos C');
    await page.click('[data-plan-down="Atos C"]');
    await page.waitForSelector('[data-dialog="lab-setup"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-tab="board"][aria-pressed="true"]');
  },
  'A7 B7: a running job far over its estimate is said once, in amber, on the board, the whole board and the TV': async ({ open, assert }) => {
    // Clarity round 2 (C2A1, C2B3): the separate amber "Over" chip is gone (it said the same as "over by …" beside it, at a
    // different threshold); the "over by …" time itself turns amber past 1.5x the estimate, and its tooltip says so. This
    // test used to check the chip ('Over', one flag, the TV chip's colour); it now checks the amber time in its place.
    const page = await open({ role: 'admin' });
    // q1: 2 h 12 min on a 24 min estimate.
    assert.equal(await text(page, '[data-task="q1"] [data-left]'), 'over by 1 h 48 min');
    assert.ok(await page.$eval('[data-task="q1"] [data-left]', (e) => e.classList.contains('bigover')), 'amber');
    assert.match(await page.getAttribute('[data-task="q1"] [data-left]', 'title'), /1\.5× its estimate \(36 min for this 24 min job\)/);
    assert.equal(await page.locator('[data-task="q1"] .flag').count(), 0, 'no Over chip');
    const tv = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    assert.equal(await text(tv, '[data-card="q1"] [data-left]'), 'Over by 1 h 48 min');
    assert.equal(await tv.$eval('[data-card="q1"] [data-left]', (e) => getComputedStyle(e).color), 'rgb(255, 213, 138)', 'amber');
    assert.equal(await tv.locator('[data-card="q1"] .chip.bigover').count(), 0, 'no Over chip');
    // A paused card says what is left of it. Clarity round 2 (C2A4): c2 keeps the 45 min it worked before it was paused,
    // so on its 24 min estimate it is 21 min over (was "Paused · 24 min left": the whole estimate again).
    assert.match(await text(tv, '[data-card="c2"]'), /Paused · over by 21 min/);
  },
  'A8: a machine down with no back time keeps its Calendar row text inside the row': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' }, { width: 1920, height: 1000 });
    await write(page, 'set', 'settings/downtime', { list: [{ id: 'dn1', machine: 'Atos C', from: '2026-12-02T09:00:00', to: null, reason: 'Breakdown', note: '', by: 'lead', at: '2026-12-02T09:00:00' }] });
    await page.click('[data-tab="calendar"]');
    await page.waitForSelector('[data-lane-head="Atos C"] [data-down-badge]', { timeout: 10000 });
    const fits = await page.$eval('[data-lane-head="Atos C"]', (e) => e.scrollHeight <= e.clientHeight + 1);
    assert.ok(fits, 'nothing spills out of the row head');
  },
  'A9 B13: the Calendar opens on Days (not Weeks) and remembers the zoom chosen; Show only mine is pressed in ink, not blue': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await page.click('[data-tab="calendar"]');
    assert.equal(await page.getAttribute('[data-cal-zoom="days"]', 'aria-pressed'), 'true');
    await page.click('[data-cal-zoom="weeks"]');
    assert.equal(await page.evaluate(() => { try { return localStorage.getItem('lqb-cal-zoom'); } catch { return 'weeks'; } }), 'weeks');
    const team = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
    await team.click('[data-calendar-view]');
    await team.click('[data-only-mine]');
    const bg = await team.$eval('[data-only-mine]', (e) => getComputedStyle(e).backgroundColor);
    assert.equal(bg, 'rgb(27, 33, 48)', 'near-black when pressed');
    assert.ok(await team.$$eval('[data-cal-key] > .cal-key-item', (els) => els.length) <= 5, 'a short key');
  },
  'A10: History names the Queue filter, says the period beside the count, and keeps Task List words in their column': async ({ open, assert }) => {
    const page = await open({ role: 'admin', stats: '1' });
    await page.click('[data-tab="history"]');
    assert.match(await text(page, '.filter-bar'), /Queue All queues/);
    assert.equal(await text(page, '[data-hist-period]'), '· last 12 months');
    const cell = await page.$eval('[data-item-done]', (e) => ({ fits: e.scrollWidth <= e.clientWidth + 1, span: e.colSpan }));
    assert.deepEqual(cell, { fits: true, span: 1 });
    await page.click('[data-tab="stats"]');
    assert.match(await text(page, '[data-stat="jobs"]'), /Jobs completed · last 12 weeks/);
  },
  'B1: the board, team card, drawer, TV and Calendar give the same one number for a running job with parts done': async ({ open, assert }) => {
    // Clarity round 2 (C2B2): the rate per part is used only once 2 parts (or a quarter of them) are done, and a figure
    // from it starts with "~" on every screen (only the TV had it). So the numbers here are: with 1 of 8 parts done, the
    // estimate minus the time worked, which is past zero: "over by 1 h 48 min" (the old rule said 15 h 24 min left from
    // one part); with 2 of 8 the rate, as before: 66 min a part, 6 to go = "~6 h 36 min left" (was "6 h 36 min left").
    // Each page has its own copy of the sample data folder: record the parts on each.
    const parts = (page, n) => write(page, 'update', 'tasks/q1', { partsDone: n, partsDoneBy: 'alex' });
    const wait = (page, sel, re) => page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ''), [sel, re.source], { timeout: 10000 });
    const team = await open({ role: 'team' });
    await parts(team, 1);
    await team.waitForSelector('[data-my="q1"] [data-progress="1/8"]', { timeout: 10000 });
    assert.equal(await text(team, '[data-my="q1"] [data-left]'), 'over by 1 h 48 min', 'one part is too few for a rate');
    await parts(team, 2);
    await wait(team, '[data-my="q1"] [data-left]', /~6 h 36 min left/);
    assert.equal(await text(team, '[data-my="q1"] [data-left]'), '~6 h 36 min left');
    // My tasks says quietly that the job is over, as the board does in amber (2 h 12 min > 1.5 x 24 min).
    assert.equal(await text(team, '[data-my="q1"] [data-over-note]'), 'More than 1.5× its 24 min estimate');
    await team.click('[data-my="q1"] [data-open-details]');
    assert.equal(await text(team, '[data-panel-left]'), '~6 h 36 min left');
    assert.match(await text(team, '[data-left-how]'), /Estimate 24 min · 1 h 6 min a part so far/);
    await team.click('[data-close-card]');
    await wholeBoard(team);
    assert.equal(await text(team, '[data-board] [data-row="q1"] [data-left]'), '~6 h 36 min left · over its estimate');
    assert.equal(await text(team, '[data-board] [data-row="c2"] [data-left]'), 'Paused · over by 21 min');
    const admin = await open({ role: 'admin' });
    await parts(admin, 2);
    await wait(admin, '[data-task="q1"] [data-left]', /~6 h 36 min left/);
    assert.equal(await text(admin, '[data-task="q1"] [data-left]'), '~6 h 36 min left · over its estimate');
    assert.ok(await admin.$eval('[data-task="q1"] [data-left]', (e) => e.classList.contains('bigover')), 'amber on the board');
    // A paused job keeps its time worked (C2A4): c2 worked 45 min on 24 min, the same words on every screen.
    assert.equal(await text(admin, '[data-task="c2"] [data-left]'), 'Paused · over by 21 min');
    await admin.click('[data-task="c2"] [data-open-card]');
    assert.equal(await text(admin, '[data-panel-left]'), 'over by 21 min');
    await admin.click('[data-close-card]');
    await admin.click('[data-tab="calendar"]');
    assert.match(await admin.getAttribute('[data-block="q1"]', 'title'), /~6 h 36 min left/);
    // A paused job with nothing left has no block on the timeline; the one-machine table says it.
    await admin.click('[data-cal-mode="Atos C"]');
    assert.match(await text(admin, '[data-cal-row="c2"] [data-left]'), /Paused · over by 21 min/);
    const tv = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    await parts(tv, 2);
    await wait(tv, '[data-card="q1"] [data-left]', /~6 h 36 min left/);
    assert.equal(await text(tv, '[data-card="q1"] [data-left]'), '~6 h 36 min left · over its estimate');
    assert.equal(await text(tv, '[data-card="c2"] [data-left]'), 'over by 21 min');
  },
  'B2: the team\'s whole board uses quiet rows with Now and Waiting, my rows in bold with no blue fill': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await wholeBoard(page);
    assert.deepEqual(await page.$$eval('[data-board] [data-col="Atos Q"] .sec', (els) => els.map((e) => e.textContent.trim())), ['Now', 'Waiting']);
    assert.match(await text(page, '[data-board] [data-row="q1"] [data-left]'), /over by 1 h 48 min/);
    const mine = await page.$eval('[data-board] [data-row="q3"]', (e) => ({ bg: getComputedStyle(e).backgroundColor, weight: getComputedStyle(e.querySelector('.card-open strong')).fontWeight, dir: getComputedStyle(e).flexDirection, h: e.getBoundingClientRect().height }));
    assert.equal(mine.dir, 'row', 'one line like everyone else\'s, not centred and stacked');
    assert.ok(mine.h < 70, `my row is not double height (${mine.h} px)`);
    assert.equal(mine.bg, 'rgb(255, 255, 255)', 'no blue fill');
    assert.equal(mine.weight, '700', 'bold');
    const heights = await page.$$eval('[data-board] [data-row]', (els) => els.map((e) => e.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h >= 44), `rows ${heights}`);
    assert.equal(await page.locator('[data-board] [data-row="q3"] .pos').textContent().then((s) => s.trim()), '2');
    // Nothing runs under the flag: each row's text ends where its flag, time and initial begin.
    const overlaps = await page.$$eval('[data-board] [data-row]', (els) => els.filter((e) => {
      const side = e.querySelector('.rside'); if (!side) return false;
      const edge = side.getBoundingClientRect().left;
      return [...e.querySelectorAll('.rmain > *')].some((c) => c.getBoundingClientRect().left + c.clientWidth > edge + 1);
    }).map((e) => e.dataset.row));
    assert.deepEqual(overlaps, []);
    await shot(page, 'clarity-c1-whole-board');
  },
  'B3 B12: on a touch screen the drawer\'s controls are full size, and search shows no keyboard hint or Waiting chips': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await touch(page);
    await page.click('[data-my="q1"] [data-open-details]');
    await page.waitForSelector('[data-dialog="card"]');
    const small = await page.$$eval('[data-dialog="card"] button', (els) => els.filter((e) => e.offsetParent && !e.classList.contains('toggle'))
      .map((e) => [e.textContent.trim() || e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
    assert.deepEqual(small, []);
    assert.ok(await page.$eval('[data-dialog="card"] [data-parts-plus]', (e) => e.getBoundingClientRect().height) >= 56);
    await page.click('[data-close-card]');
    assert.equal(await page.$eval('.qs-key', (e) => getComputedStyle(e).display), 'none');
    await page.fill('.qs input', '2238');
    await page.waitForSelector('[data-search-results]');
    assert.equal(await page.locator('[data-search-results] .chip.waiting').count(), 0);
    assert.ok(await page.locator('[data-search-results] .chip.in_progress').count() > 0, 'running work still stands out');
  },
  'B4: with two running and a paused job a TV column still shows two Up next rows; the paused one is one line': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', seed: 'busy' }, { width: 1920, height: 1080 });
    await write(page, 'update', 'tasks/c3', { status: 'in_progress', statusLog: [{ status: 'in_progress', at: '2026-12-02T10:00:00Z', by: 'lead' }] });
    await page.waitForSelector('[data-card="c3"]', { timeout: 10000 });
    await page.waitForTimeout(300);
    const rows = await page.$$eval('[data-col="Atos C"] .tv-row', (els) => els.filter((e) => !e.hidden).length);
    assert.ok(rows >= 2, `${rows} Up next rows`);
    const paused = await page.$eval('[data-card="c2"]', (e) => ({ h: e.getBoundingClientRect().height, lines: [...e.querySelectorAll('.tv-title')].map((t) => t.scrollWidth > t.clientWidth) }));
    assert.ok(paused.h < 80, `paused card ${paused.h} px`);
    await shot(page, 'clarity-c1-tv-two-running');
  },
  'B8: older news is not New; a fresh comment is': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    // l1's only comment is from 21 Nov: not New any more.
    assert.equal(await page.locator('[data-my="l1"] [data-unread]').count(), 0);
    await write(page, 'set', 'comments/kfresh', { taskId: 'l1', by: 'lead', at: '2026-12-02T09:00:00Z', text: 'Booked for Friday', editedAt: null });
    await page.waitForSelector('[data-my="l1"] [data-unread]', { timeout: 10000 });
    assert.equal(await text(page, '[data-my="l1"] [data-unread]'), 'New');
  },
  'B10: a read-only Due in the drawer lines up with the other values': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.click('[data-my="q1"] [data-open-details]');
    const x = await page.$eval('[data-due-readonly]', (e) => Math.round(e.getBoundingClientRect().left));
    const ref = await page.$eval('[data-dialog="card"] [data-status-text]', (e) => Math.round(e.getBoundingClientRect().left));
    assert.ok(Math.abs(x - ref) <= 2, `Due at ${x}, Status at ${ref}`);
  },
  'B11: the paperclip on a card opens the card at its Files': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await write(page, 'update', 'tasks/q3', { links: { k1: { id: 'k1', path: 'S:\\Jobs\\3071\\report.pdf', label: 'Report', addedBy: 'lead', addedAt: '2026-12-01T09:00:00Z' } } });
    await page.waitForSelector('[data-task="q3"] [data-open-files]', { timeout: 10000 });
    await page.click('[data-task="q3"] [data-open-files]');
    await page.waitForSelector('[data-dialog="card"] [data-files] [data-link="k1"]');
    await page.waitForFunction(() => { const f = document.querySelector('[data-dialog="card"] [data-files]'); const r = f.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
    assert.match(await text(page, '#card-title'), /3071 · Housing/);
  },
};
