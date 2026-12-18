import { me } from './menus.mjs';
// User review n2 (lab lead / new admin, and a shared tablet + the TV over a day): At risk / Late counts and the
// search words, the down machine's header, the Job library's accuracy and switch, Add job, Stats down time in lab
// hours, friendly backup dates and this PC's copies, the shots line, reasons down, the name on shared tablets,
// drafts kept, the time worked while a machine is down, pop-ups for whoever picks their name, parts typed
// without Enter, "Show only mine" on a down machine, and the TV's planned down time and Booked until.
const write = (page, p, data) => page.evaluate(([x, d]) => window.__fake.write('update', x, d), [p, data]);
const setDoc = (page, p, data) => page.evaluate(([x, d]) => window.__fake.write('set', x, d), [p, data]);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
const downNow = (machine, from = '2026-12-02T09:00:00', extra = []) => ({ list: [
  { id: 'dn1', machine, from, to: null, reason: 'Breakdown', note: 'Probe crash', by: 'lead', at: from }, ...extra,
] });

export const tests = {
  'L1 L2: each admin column counts its At risk / Late jobs and can show only those; search finds "at risk" and "late"': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await write(page, 'tasks/b-CMM-10', { neededBy: '2026-12-03' });
    await write(page, 'tasks/b-CMM-2', { neededBy: '2026-12-01' });
    await page.waitForSelector('[data-risk-filter="CMM"]', { timeout: 10000 });
    assert.equal(await text(page, '[data-risk-filter="CMM"]'), '1 late · 1 at risk'); // redesign: Late first, in red; At risk in amber
    assert.equal(await page.locator('[data-risk-filter="Atos Q"]').count(), 0, 'nothing flagged there: no button');
    const all = await page.locator('[data-col="CMM"] [data-task]').count();
    await page.click('[data-risk-filter="CMM"]');
    assert.deepEqual(await page.$$eval('[data-col="CMM"] [data-task]', (els) => els.map((e) => e.dataset.task).sort()), ['b-CMM-10', 'b-CMM-2']);
    assert.match(await text(page, '[data-risk-only]'), new RegExp(`Show all ${all}$`));
    await shot(page, 'review-n2-risk-filter');
    await page.click('[data-risk-all]');
    assert.equal(await page.locator('[data-col="CMM"] [data-task]').count(), all);
    // Quick search: "at risk" and "late".
    await page.fill('input[name="quickSearch"]', 'at risk');
    await page.waitForSelector('[data-result-group="board"] [data-result="b-CMM-10"]');
    await page.fill('input[name="quickSearch"]', 'late');
    await page.waitForSelector('[data-result-group="board"] [data-result="b-CMM-2"]');
    await page.keyboard.press('Escape');
    // L2: a machine down with no back time says so in the admin header too (as the TV and the calendar do).
    await setDoc(page, 'settings/downtime', downNow('CMM'));
    await page.waitForSelector('[data-col="CMM"][data-machine-down]', { timeout: 10000 });
    assert.match(await text(page, '[data-col="CMM"] [data-hours]'), /^Finish unknown · \d+(\.\d)? h of work$/);
    assert.match(await text(page, '[data-col="Atos Q"] [data-hours]'), / left$/);
  },
  'L3 L4 L6: the Job library says what the History switch would do, offers the history time, and has Add job and a filter': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="jobs"]');
    const cmm = page.locator('[data-job="2238"] [data-group="cmm"]');
    assert.equal(await cmm.locator('[data-hist]').getAttribute('title'), 'Median difference between the time each of the last tasks took and the estimate it had (+ = took longer), the same measure as on the Stats page');
    assert.equal((await cmm.locator('[data-switch-effect]').textContent()).replace(/\s+/g, ' ').trim().split(' Update')[0],
      'History would make estimates about 1.18× the entered time (median of the last 4 tasks) and change the queued work: CMM +12 min.');
    await cmm.locator('[data-from="history"]').click();
    await page.waitForFunction(() => /^Using history/.test(document.querySelector('[data-job="2238"] [data-group="cmm"] [data-switch-effect]').textContent.trim()));
    assert.match(await cmm.locator('[data-switch-effect]').textContent(), /Entered would change the queued work: CMM −12 min\./);
    await shot(page, 'review-n2-jobs-effect');
    // Put the history time in as the entered time.
    assert.match(await cmm.locator('[data-adopt-history]').textContent(), /^Update entered time to 14\.1 min\/part…$/);
    await cmm.locator('[data-adopt-history]').click();
    // 1.3.0 (pass 1, #10): it says what changes and asks first.
    assert.match(await cmm.locator('[data-adopt-confirm]').textContent(), /Change 2238 from .* to 14\.1 min a part \(setup stays as it is\)\? Queued work: CMM/);
    await cmm.locator('[data-adopt-yes]').click();
    // Clarity round 1 (A5): "14.1 min a part · 20 min setup" (was "14.1 min/part · setup 20 min").
    await page.waitForFunction(() => /14\.1 min a part · 20 min setup/.test(document.querySelector('[data-job="2238"] [data-group="cmm"] .g-times').textContent));
    // Add job: the same form as Edit, plus the job number (letters allowed); the filter finds it.
    assert.match(await text(page, '[data-jobs-how]'), /added from Add task/);
    await page.click('[data-add-job]');
    await page.fill('input[name="newJobNumber"]', '2238');
    assert.match(await text(page, '[data-dialog="job"] .form-error'), /Job 2238 is already in the Job library/);
    await page.fill('input[name="newJobNumber"]', 'A77');
    await page.fill('[data-dialog="job"] input[name="partName"]', 'Cap');
    await page.fill('[data-dialog="job"] input[name="cavities"]', '2');
    await page.fill('[data-dialog="job"] input[name="partsPerShot"]', '2');
    await page.fill('[data-dialog="job"] input[name="atosTpp"]', '4');
    await page.click('[data-dialog="job"] [data-save-job]');
    await page.waitForSelector('[data-job="A77"]');
    const saved = await doc(page, 'jobs/A77');
    assert.equal(saved.partName, 'Cap');
    assert.equal(saved.atos.minPerPart, 4);
    await page.fill('input[name="jobFilter"]', 'cap');
    assert.deepEqual(await page.$$eval('[data-job]', (els) => els.map((e) => e.dataset.job)), ['A77']);
    await page.fill('input[name="jobFilter"]', 'zzz');
    await page.waitForSelector('[data-no-job-match]');
  },
  'L5: Stats charts down time in lab working hours; clock hours stay in the tables, labelled': async ({ open, assert }) => {
    const page = await open({ role: 'admin', stats: '1' });
    await page.click('[data-tab="stats"]');
    await page.selectOption('select[name="statsWeeks"]', '26');
    await page.waitForFunction(() => document.querySelectorAll('[data-stats-weeks] tbody tr').length === 26);
    assert.equal(await text(page, '[data-stat="down"] strong'), '34 h');
    assert.match(await text(page, '[data-stat="down"] span'), /clock hours/);
    assert.equal(await text(page, '[data-stat="down-lab"] strong'), '18.5 h', 'the Atos C breakdown over a night counts 12.5 working hours, not 28');
    assert.match(await page.getAttribute('[data-chart="hours"] svg', 'aria-label'), /line: down time per week in lab working hours/);
    assert.match(await text(page, '[data-stats-machines] thead'), /Down time, lab hours\s*Down time, clock hours/);
    assert.equal(await text(page, '[data-stats-row="Atos C"] [data-down-lab]'), '12.5 h');
  },
  'L7 L8 L9: restore lists friendly dates and this PC\'s copies; the shots line; reasons move down too': async ({ open, assert }) => {
    const page = await open({ role: 'admin', backup: '1', localBackups: '1' });
    await me(page, '[data-tab="settings"]');
    await page.waitForSelector('[data-restore="board-2026-12-01.json"]');
    const label = (name) => page.$eval(`[data-restore="${name}"]`, (b) => b.closest('.list-row').querySelector('[data-backup-label]').textContent.trim());
    assert.equal(await label('board-2026-12-01.json'), 'Tue 1 Dec 2026 · daily copy', 'no file time known');
    assert.match(await label('board-2026-12-02.json'), /^Wed 2 Dec 2026, \d{1,2}:\d\d [ap]m · daily copy$/, 'today\'s copy, with the time it was made');
    await page.waitForSelector('[data-local-backups]');
    assert.match(await text(page, '[data-local-dir]'), /last 14 daily copies this admin PC keeps.*AppData/);
    assert.match(await text(page, '[data-local-backups]'), /^Mon 30 Nov 2026, 7:05 am · daily copy/);
    await page.click('[data-restore-local="board-2026-11-30.json"]');
    await page.waitForSelector('[data-restore-confirm]');
    await page.click('[data-cancel-import]');
    // L8: 8 parts of a 16-cavity job is not "0.5 shots".
    await page.click('[data-tab="board"]');
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '4410');
    await page.fill('input[name="qty"]', '8');
    assert.equal(await text(page, '[data-parts-line]'), '8 of 16 cavities (1 shot)');
    await page.fill('input[name="qty"]', '32');
    assert.equal(await text(page, '[data-parts-line]'), '= 2 shots at 16 per shot');
    await page.click('[data-cancel]');
    // L9
    await me(page, '[data-tab="people"]');
    assert.equal(await page.locator('[data-reason="Re-check"] [data-reason-down]').isDisabled(), true);
    await page.click('[data-reason="First article"] [data-reason-down]');
    await page.waitForFunction(() => document.querySelector('[data-reason]').dataset.reason === 'Tool change');
    assert.deepEqual(await page.$$eval('[data-reason]', (els) => els.map((e) => e.dataset.reason)).then((a) => a.slice(0, 2)), ['Tool change', 'First article']);
  },
  'T1 T2: on a shared tablet the panel says whose name things are saved under, and "Not you? Switch" keeps the card for the next person': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
    assert.equal(await text(page, '[data-my-name]'), '— Alex');
    // T2: scrolled down, the name stays in sight at the top.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const head = await page.$eval('[data-team-head]', (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    assert.ok(Math.abs(head.top) < 2 && head.bottom > 20, JSON.stringify(head));
    assert.match(await text(page, '[data-me-menu]'), /Using this PC: Alex/);
    await shot(page, 'review-n2-team-scrolled');
    await page.evaluate(() => window.scrollTo(0, 0));
    // T1
    await page.click('[data-my="q3"] [data-open-details]');
    assert.equal(await text(page, '[data-panel-who]'), 'Using this PC: Alex · Not you? Switch');
    // Clarity round 1 (B9): the one "Using this PC" line sits in the sticky header, so it is in sight beside every
    // action however far the drawer is scrolled (it was repeated as "Commenting as Alex" by the comment box).
    await page.$eval('[data-dialog="card"]', (d) => { d.scrollTop = d.scrollHeight; });
    const who = await page.$eval('[data-panel-who]', (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    assert.ok(who, 'the name stays in view at the bottom of the drawer');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Alex: fixture is on the bench');
    await shot(page, 'review-n2-panel-who');
    await page.click('[data-panel-switch]');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
    await page.waitForSelector('[data-dialog="card"]');
    assert.equal(await text(page, '[data-panel-who]'), 'Using this PC: Sam · Not you? Switch');
    assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), '', 'Alex\'s words are not in Sam\'s box');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Sam: I will run it after lunch');
    await page.click('[data-add-comment]');
    await page.waitForSelector('[data-dialog="card"] .comment >> text=Sam: I will run it after lunch');
    assert.match(await page.textContent('[data-dialog="card"] .comment:last-child .comment-head'), /^Sam/);
    // Alex comes back: his unsent words are still his.
    await page.keyboard.press('Escape');
    await me(page, '[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.click('[data-my="q3"] [data-open-details]');
    assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), 'Alex: fixture is on the bench');
  },
  'T3: a tap beside the panel or the Add item form keeps them open while something is typed; Esc and Close keep a draft': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.click('[data-my="q3"] [data-open-details]');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Half written');
    await page.mouse.click(4, 400); // the edge of the screen, outside the panel
    await page.waitForSelector('[data-dialog="card"] [data-keep-open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    await page.click('[data-my="q3"] [data-open-details]');
    assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), 'Half written', 'kept as a draft');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', '');
    await page.mouse.click(4, 400);
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' }); // nothing typed: closes as before
    // Add item.
    await page.click('[data-add-own]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Clean the probe rack');
    await page.mouse.click(4, 400);
    await page.waitForSelector('[data-dialog="item"] [data-keep-open]');
    await page.click('[data-dialog="item"] [aria-label="Close"]');
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
    await page.click('[data-add-own]');
    assert.equal(await page.inputValue('[data-dialog="item"] input[name="title"]'), 'Clean the probe rack');
    await page.waitForSelector('[data-item-restored]');
    await page.click('[data-cancel-item]');
    await page.click('[data-add-own]');
    assert.equal(await page.inputValue('[data-dialog="item"] input[name="title"]'), '', 'Cancel throws it away');
  },
  'T4: while its machine is down a running job says "Stopped — machine down" and its time stands still (board, team, TV)': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await setDoc(page, 'settings/downtime', downNow('CMM'));
    // m1 (3071 · Housing, 2 parts on the CMM: 70 min) ran 8:30–9:00 before the CMM went down.
    await page.waitForSelector('[data-task="m1"] [data-left][data-stopped]', { timeout: 10000 });
    assert.equal(await text(page, '[data-task="m1"] [data-left]'), 'Stopped — machine down · 40 min left');
    await page.clock.runFor(20 * 60000);
    assert.equal(await text(page, '[data-task="m1"] [data-left]'), 'Stopped — machine down · 40 min left', 'does not run over while down');
    await shot(page, 'review-n2-stopped-board');
    const tv = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    await setDoc(tv, 'settings/downtime', downNow('CMM'));
    await tv.waitForSelector('[data-card="m1"] [data-left][data-stopped]', { timeout: 10000 });
    // Clarity round 1 (B5): on the TV "Stopped" is the card's chip (grey, in place of In progress) and the time is plain;
    // red is kept for the Down box and Finish unknown (was "Stopped — machine down · 40 min left" in red).
    assert.equal(await text(tv, '[data-card="m1"] [data-left]'), '40 min left');
    assert.equal(await text(tv, '[data-card="m1"] [data-stopped-chip]'), 'Stopped');
    assert.equal(await tv.locator('[data-card="m1"] .chip.in_progress').count(), 0);
    // Alex's own running job on a down Atos Q: My tasks says it too.
    const team = await open({ role: 'team' });
    await setDoc(team, 'settings/downtime', downNow('Atos Q'));
    await team.waitForSelector('[data-my="q1"] [data-left][data-stopped]', { timeout: 10000 });
    // Clarity round 2 (C2B4): My tasks says it once, in the card's head ("Stopped on Atos Q", with the red down line under
    // it), and the time beside the title is just the time (was 'Stopped — machine down · over by 6 min' there, which with
    // "Running now on Atos Q" and the down line said it three times).
    assert.equal(await text(team, '[data-my="q1"] [data-my-head]'), 'Stopped on Atos Q');
    assert.equal(await text(team, '[data-my="q1"] [data-left]'), 'over by 6 min');
  },
  'T6: a comment made while nobody was signed in pops up when that person picks their name': async ({ open, assert }) => {
    const page = await open({ role: 'team', notify: '1', who: '' });
    await page.waitForTimeout(3500);
    const at = await page.evaluate(() => new Date().toISOString());
    await setDoc(page, 'comments/n2c', { taskId: 'm3', by: 'lead', at, text: 'Use the new fixture.', editedAt: null });
    await page.waitForTimeout(3500);
    assert.deepEqual(await page.evaluate(() => window.__fake.notes), [], 'nobody to tell yet');
    await page.click('[data-who-switch]');
    await page.click('[data-who="sam"]');
    await page.waitForFunction(() => window.__fake.notes.length >= 1, null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.__fake.notes[0].title), 'New comment from Lead');
  },
  'T7: a parts-done number typed without Enter is saved after a short pause': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.fill('[data-my="q1"] input[name="partsDone"]', '6');
    await page.clock.runFor(2000);
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')).partsDone === 6, null, { timeout: 10000 });
    assert.equal((await doc(page, 'tasks/q1')).partsDoneBy, 'alex');
  },
  'T8 T9 T10: "Show only mine" on a machine down with no back time counts my waiting jobs; the TV keeps planned down time and the time on one line': async ({ open, shot, assert }) => {
    const planned = { id: 'dp1', machine: 'Atos Q', from: '2026-12-03T13:00:00', to: '2026-12-03T15:00:00', reason: 'Maintenance', note: '', by: 'lead', at: '2026-12-01T08:00:00' };
    const team = await open({ role: 'team' });
    await setDoc(team, 'settings/downtime', downNow('Atos Q', '2026-12-02T09:00:00', [planned]));
    await write(team, 'tasks/q3', { neededBy: '2026-12-04' });
    await team.click('[data-calendar-view]');
    await team.click('[data-only-mine]');
    await team.waitForSelector('[data-down-waiting="Atos Q"]', { timeout: 10000 });
    // n4 L3: counted as the board counts them (was "2 of yours waiting · 1 at risk").
    assert.equal(await text(team, '[data-down-waiting="Atos Q"]'), 'Yours: 1 running · 1 waiting · 1 at risk · List them');
    await shot(team, 'review-n2-cal-mine-down');
    await team.click('[data-down-list="Atos Q"]');
    await team.waitForSelector('[data-cal-table] [data-cal-row="q3"]');
    const tv = await open({ role: 'tv' }, { width: 1366, height: 768 });
    await setDoc(tv, 'settings/downtime', downNow('Atos Q', '2026-12-02T09:00:00', [planned]));
    await tv.waitForSelector('[data-col="Atos Q"] .tv-down', { timeout: 10000 });
    assert.equal(await tv.locator('[data-col="Atos Q"] [data-planned-down="dp1"]').count(), 1, 'planned down time still shows under the red line');
    assert.equal(await tv.$eval('[data-col="CMM"] [data-booked-until] [data-clock]', (e) => getComputedStyle(e).whiteSpace), 'nowrap');
    await shot(tv, 'review-n2-tv-down-planned');
  },
};
