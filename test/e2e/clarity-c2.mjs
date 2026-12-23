import { openCard, wholeBoard } from './menus.mjs';
// Clarity review round 2 (Lab Queue Board 1.2.0): the fixes for the admin (C2A1–C2A12) and technician / TV (C2B1–C2B12)
// findings. Clock: Wed 2 Dec 2026, 10:42 am. The shared time-left rule (C2B2, C2A4) is also in clarity-c1's B1 test.
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
const write = (page, op, p, data) => page.evaluate(([o, x, d]) => window.__fake.write(o, x, d), [op, p, data]);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);

export const tests = {
  'C2A1 C2B3: no Over chip; a big overrun is the amber "over by" time with the threshold in its tooltip; the on-track job is plain': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await page.locator('[data-col] [data-big-over].flag, [data-col] .flag[data-big-over]').count(), 0, 'no Over chip anywhere');
    assert.equal(await text(page, '[data-task="m1"] [data-left]'), 'over by 1 h 2 min');
    assert.ok(await page.$eval('[data-task="m1"] [data-left]', (e) => e.classList.contains('bigover')));
    assert.equal(await page.$eval('[data-task="m1"] [data-left]', (e) => getComputedStyle(e).color), 'rgb(122, 74, 0)', 'amber');
    assert.match(await page.getAttribute('[data-task="m1"] [data-left]', 'title'), /amber once the job has worked more than 1\.5× its estimate/);
    // The sample data's on-track running job: plain, no amber.
    assert.equal(await text(page, '[data-task="m5"] [data-left]'), '38 min left');
    assert.ok(!(await page.$eval('[data-task="m5"] [data-left]', (e) => e.classList.contains('bigover'))));
    await shot(page, 'clarity-c2-board');
    const team = await open({ role: 'team' });
    await wholeBoard(team);
    assert.equal(await team.locator('[data-board] .flag[data-big-over], [data-board] [data-big-over]:not([data-left])').count(), 0, 'no Over chip on the whole board');
    assert.ok(await team.$eval('[data-board] [data-task="q1"] [data-left]', (e) => e.classList.contains('bigover')));
    assert.ok(!(await team.$eval('[data-board] [data-task="m5"] [data-left]', (e) => e.classList.contains('bigover'))));
  },
  'C2A2: Start on a busy machine or a job not first in line is the quiet button and asks first, naming both': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q3"] [data-open-card]');
    const start = '[data-dialog="card"] [data-detail-status="in_progress"]';
    assert.match(await page.getAttribute(start, 'class'), /ghost/);
    assert.equal(await page.locator('[data-dialog="card"] .detail-actions .btn.primary').count(), 0, 'no primary button');
    await page.click(start);
    await page.waitForSelector('[data-start-confirm]');
    assert.equal(await text(page, '[data-start-confirm] > span'), 'Start 3071 · Housing now? Atos Q is already running 2238 · Gear (Alex), and this job is 2nd in line.');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-start-yes')), true, 'the focus is on the confirm');
    await page.click('[data-start-no]');
    assert.equal(await page.locator('[data-start-confirm]').count(), 0);
    await page.click(start);
    await page.click('[data-start-yes]');
    await page.waitForSelector('[data-task="q3"][data-status="in_progress"]', { timeout: 10000 });
    await page.click('[data-close-card]');
    // From the card's "⋯" the same question opens in the card panel.
    await openCard(page, 'q4');
    assert.equal(await text(page, '[data-task="q4"] [data-menu] [data-menu-status="in_progress"]'), 'Start…');
    await page.click('[data-task="q4"] [data-menu] [data-menu-status="in_progress"]');
    await page.waitForSelector('[data-dialog="card"] [data-start-confirm]');
    assert.match(await text(page, '[data-start-confirm]'), /already running 2238 · Gear \(Alex\) and 3071 · Housing \(Alex\), and this job is 2nd in line/);
  },
  'C2A3: the set-up list: add yourself, one person ticks People, "These hours are right" is remembered, the hours drawer goes back to the board': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'empty', person: 'lead' });
    await page.waitForSelector('[data-setup-list]');
    assert.doesNotMatch(await text(page, '[data-setup-list]'), /\bThen\b/);
    assert.match(await text(page, '[data-setup-step="hours"]'), /Mon–Fri 8:00 am – 4:30 pm/);
    await shot(page, 'clarity-c2-setup');
    // Lab hours from the list: closing the drawer goes back to the board.
    await page.click('[data-setup-go="hours"]');
    await page.waitForSelector('[data-dialog="lab-setup"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-tab="board"][aria-pressed="true"]');
    await page.click('[data-setup-hours-ok]');
    await page.waitForSelector('[data-setup-step="hours"][data-done]', { timeout: 10000 });
    assert.equal((await doc(page, 'settings/app')).labHoursOk, true, 'remembered in settings');
    // Yourself: the name picker, where you can add your name.
    await page.click('[data-setup-go="me"]');
    await page.fill('[data-who-dialog] input[name="newName"]', 'Lee');
    await page.click('[data-add-me]');
    await page.waitForSelector('[data-setup-step="me"][data-done]', { timeout: 10000 });
    assert.match(await text(page, '[data-me-menu]'), /Lee/, 'no longer "Someone"');
    assert.equal(await page.locator('[data-setup-step="people"][data-done]').count(), 0, 'you alone are not "the people who use the lab"');
    // One person added ticks People.
    await write(page, 'set', 'people/alex', { label: 'Alex', active: true });
    await page.waitForSelector('[data-setup-step="people"][data-done]', { timeout: 10000 });
  },
  'C2A5: Add task says before adding whether a Needed by date is at risk, and after adding where the task went': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '8');
    await page.click('[data-more-details]');
    await page.fill('input[name="neededBy"]', '2026-12-04');
    await page.waitForSelector('[data-needed-preview="risk"]');
    assert.match(await text(page, '[data-needed-preview]'), /^At risk: expected \w{3} \d+ \w{3} at the end of the CMM line\./);
    await page.fill('input[name="neededBy"]', '2027-03-01');
    await page.waitForSelector('[data-needed-preview="ok"]');
    assert.match(await text(page, '[data-needed-preview]'), /^On track: at the end of the CMM line it is expected \w{3} \d+ \w{3}\.$/);
    await page.click('[data-submit]');
    await page.waitForSelector('[data-added-toast]');
    assert.match(await text(page, '[data-added-toast]'), /^2238 · Gear added to CMM · 26th in line Show it/);
    await page.click('[data-show-added]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.closest('[data-col] [data-task]'));
    const id = await page.evaluate(() => document.activeElement.closest('[data-task]').dataset.task);
    const inView = await page.$eval(`[data-task="${id}"]`, (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    assert.ok(inView, 'the new row is scrolled into view');
  },
  'C2A6: the name chip\'s gear is a gear, and its tooltip is on the button': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.match(await page.getAttribute('[data-me-menu]', 'title'), /Lab setup \(Job library, People & reasons, Settings\)/);
    assert.equal(await page.getAttribute('[data-me-menu] .me-setup', 'title'), null, 'no tooltip on the hidden icon');
    assert.equal(await page.locator('[data-me-menu] .me-setup svg path').count(), 1, 'a gear outline, not rays');
  },
  'C2A7: a Now card opens from anywhere on it, not only its title': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q1"] .meta');
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await text(page, '#card-title'), /2238 · Gear/);
  },
  'C2A8: at 1280 px a waiting row\'s second line is cut before the Urgent flag, never under it': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' }, { width: 1280, height: 720 });
    const rows = await page.$$eval('[data-col] article.row', (els) => els.map((el) => {
      const f = el.querySelector('.flag'); const m = el.querySelector('.meta');
      return f && m ? [el.dataset.task, m.getBoundingClientRect().right <= f.getBoundingClientRect().left + 1] : null;
    }).filter(Boolean));
    assert.ok(rows.length > 0);
    assert.deepEqual(rows.filter(([, ok]) => !ok), []);
  },
  'C2A9: the board\'s column heads stay in sight while it scrolls': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await page.evaluate(() => scrollTo(0, 800));
    await page.waitForFunction(() => scrollY > 500);
    const top = await page.$eval('[data-col="CMM"] .col-head', (e) => Math.round(e.getBoundingClientRect().top));
    assert.equal(top, 60, 'just under the header');
  },
  'C2A10: Unassigned is a faint person outline, not an empty circle like the Task List\'s Mark complete': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const av = await page.$eval('[data-task="q2"] .av.none', (e) => ({ border: getComputedStyle(e).borderStyle, icon: Boolean(e.querySelector('svg')), name: e.textContent.trim() }));
    assert.deepEqual(av, { border: 'none', icon: true, name: 'No one' });
  },
  'C2A11: the Calendar names weekdays with three letters, never one': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="calendar"]');
    const labels = await page.$$eval('.cal-dnum', (els) => els.map((e) => e.textContent.trim()));
    assert.ok(labels.includes('Wed 2'), labels.join(','));
    assert.ok(!labels.some((l) => /^[SMTWF] \d/.test(l)), 'no one-letter weekdays');
  },
  'C2A12: nothing said twice for an empty queue, and no "0 overdue"': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    for (const id of ['c1', 'c2', 'c3']) await write(page, 'update', `tasks/${id}`, { machine: 'CMM' });
    await page.waitForSelector('[data-col="Atos C"] [data-free]', { timeout: 10000 });
    assert.equal(await text(page, '[data-col="Atos C"] [data-hours]'), 'Free');
    assert.equal(await text(page, '[data-col="Atos C"] [data-counts]'), '');
    assert.equal(await text(page, '[data-col="Atos C"] .empty'), 'Nothing queued.');
    await page.click('[data-tab="tasklist"]');
    await page.waitForSelector('[data-tab="tasklist"][aria-pressed="true"]');
    assert.doesNotMatch(await text(page, 'body'), /\b0 overdue/);
  },
  // C2B1, changed by the owner after round 2: technicians start, pause and resume their own machine jobs. Paused work's
  // big button is Resume (Mark complete stays quiet); Start asks first on a busy machine; completing a job that hasn't
  // been started still asks first (shared-tablet safety).
  'C2B1: a technician resumes, pauses and starts their own jobs; Start asks first on a busy machine': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: 'jordan' }, { width: 1024, height: 768 });
    assert.equal(await page.locator('[data-lead-starts]').count(), 0, 'no "lab lead starts" line any more');
    assert.match(await page.getAttribute('[data-my="c2"] [data-my-resume]', 'class'), /primary/, 'paused: Resume is the big button');
    assert.doesNotMatch(await page.getAttribute('[data-my="c2"] [data-complete]', 'class'), /primary/);
    assert.match(await page.getAttribute('[data-my="c1"] [data-complete]', 'class'), /primary/, 'running work keeps Mark complete');
    const pause = await page.locator('[data-my="c1"] [data-my-pause]').boundingBox();
    assert.ok(pause.height >= 48, 'Pause is a full-size touch target');
    await shot(page, 'clarity-c2-team-paused');
    // Pause the running one, resume the paused one, from My tasks.
    await page.click('[data-my="c1"] [data-my-pause]');
    await page.waitForSelector('[data-my="c1"] [data-my-resume]', { timeout: 10000 });
    assert.equal((await doc(page, 'tasks/c1')).status, 'paused');
    assert.equal((await doc(page, 'tasks/c1')).statusLog.at(-1).by, 'jordan');
    await page.click('[data-my="c2"] [data-my-resume]');
    await page.waitForSelector('[data-my="c2"] [data-my-pause]', { timeout: 10000 });
    assert.equal((await doc(page, 'tasks/c2')).status, 'in_progress');
    // The panel offers the same: Resume first on paused work.
    await page.click('[data-my="c1"] [data-open-details]');
    assert.match(await text(page, '[data-dialog="card"] [data-detail-status="in_progress"]'), /Resume/);
    assert.match(await page.getAttribute('[data-dialog="card"] [data-detail-complete]', 'class'), /ghost/);
    await page.click('[data-close-card]');
    // A waiting job on a machine that is running something: Start is quiet and asks first, naming the running job.
    await write(page, 'update', 'tasks/c3', { assignee: 'jordan' });
    await page.waitForSelector('[data-my="c3"]', { timeout: 10000 });
    await page.click('[data-my="c3"] [data-open-details]');
    const start = '[data-dialog="card"] [data-detail-status="in_progress"]';
    assert.match(await page.getAttribute(start, 'class'), /ghost/);
    await page.click(start);
    await page.waitForSelector('[data-start-confirm]');
    assert.match(await text(page, '[data-start-confirm]'), /Atos C is already running 1513 · Lever \(Jordan\)/);
    await page.click('[data-start-no]');
    assert.equal((await doc(page, 'tasks/c3')).status, 'waiting', 'Cancel starts nothing');
    // Completing it still asks first.
    await page.click('[data-dialog="card"] [data-complete-waiting]');
    await page.waitForSelector('[data-complete-confirm]');
    await page.click('[data-complete-no]');
    await page.click(start);
    await page.click('[data-start-yes]');
    let st;
    for (let i = 0; i < 50 && st !== 'in_progress'; i++) { st = (await doc(page, 'tasks/c3')).status; if (st !== 'in_progress') await page.waitForTimeout(200); }
    assert.equal(st, 'in_progress', 'Start anyway starts it');
  },
  'C2B4: My tasks says once that a running job is stopped by its machine being down': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: 'priya' }, { width: 1024, height: 768 });
    await write(page, 'set', 'settings/downtime', { list: [{ id: 'dx', machine: 'CMM', from: '2026-12-02T09:30:00Z', to: null, reason: 'Breakdown', note: '', by: 'lead', at: '2026-12-02T09:30:00Z' }] });
    await page.waitForSelector('[data-my="m1"] [data-stopped]', { timeout: 10000 });
    assert.equal(await text(page, '[data-my="m1"] [data-my-head]'), 'Stopped on CMM');
    // m1 (70 min) ran 8:30–9:30 before the CMM went down: 10 min left, and it stands still while down.
    assert.equal(await text(page, '[data-my="m1"] [data-left]'), '10 min left');
    const card = await text(page, '[data-my="m1"]');
    assert.doesNotMatch(card, /Running now|Stopped — machine down/);
    assert.equal((card.match(/CMM down/g) || []).length, 1, 'the reason once');
  },
  'C2B5: New is never on running or paused work, and goes once its row has been on screen for a few seconds, for that person only': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    assert.equal(await page.locator('[data-my="q1"] [data-unread]').count(), 0, 'running: no New');
    await page.waitForSelector('[data-my="q3"] [data-unread]');
    await page.clock.runFor(4500);
    await page.waitForSelector('[data-my="q3"] [data-unread]', { state: 'detached', timeout: 10000 });
    assert.ok((await doc(page, 'seen/alex')).tasks.q3, 'seen by Alex');
    assert.equal(await doc(page, 'seen/sam'), null, 'not by anyone else');
  },
  'C2B6 (1.4.0): a technician\'s drawer has no long help line, and Comments start on screen': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.click('[data-my="q1"] [data-open-details]');
    const body = await text(page, '[data-dialog="card"]');
    assert.doesNotMatch(body, /Not recorded yet/);
    // Comments come straight after the fields for a team member, so the comment box starts on screen.
    const top = await page.$eval('[data-dialog="card"] [name="comment"]', (e) => e.getBoundingClientRect().top);
    assert.ok(top < 768, `the comment box starts on screen (${Math.round(top)} px)`);
    // The empty dates they may now set are one tap away.
    assert.match(await text(page, '[data-more-fields]'), /More: Needed by, Requested by, Due, Urgent, parts & time, Task List link/);
    await page.click('[data-more-fields]');
    assert.equal(await page.locator('[data-dialog="card"] [data-change-work]').count(), 1);
    for (const n of ['neededBy', 'requestedBy', 'dueDate']) assert.equal(await page.locator(`[data-dialog="card"] input[name="${n}"]`).count(), 1, n);
  },
  'C2B7 C2B9 C2B10: the TV names a hidden at-risk job, uses whole hours, keeps paused names and Booked until on one line': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', seed: 'busy' }, { width: 1366, height: 768 });
    await write(page, 'update', 'tasks/b-CMM-10', { neededBy: '2026-12-04' });
    await page.waitForSelector('[data-col="CMM"] [data-more-risk]', { timeout: 10000 });
    assert.match(await text(page, '[data-col="CMM"] [data-more-risk]'), /^1 at risk: \d+ \w+$/);
    assert.doesNotMatch(await text(page, '.tv'), /\d+\.\d h/, 'no decimal hours');
    const paused = await page.$eval('[data-card="c2"] .tv-title', (e) => e.scrollWidth <= e.clientWidth);
    assert.ok(paused, 'the paused job\'s name is not cut');
    const until = await page.$$eval('[data-booked-until]', (els) => els.map((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().height < 60));
    assert.deepEqual(until, [true, true, true]);
    // Booked until is the figure; the hours beside the machine are quieter (smaller).
    const size = (sel) => page.$eval(sel, (e) => parseFloat(getComputedStyle(e).fontSize));
    assert.ok(await size('[data-col="CMM"] [data-hours]') < await size('[data-col="CMM"] [data-booked-until]'));
    await shot(page, 'clarity-c2-tv');
  },
  'C2B11: Switch person is one tap away on the tablet, beside the name': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    assert.equal(await text(page, '[data-team-head] [data-switch-now]'), 'Not you? Switch');
    await page.click('[data-switch-now]');
    await page.click('[data-who="jordan"]');
    await page.waitForFunction(() => /Jordan/.test(document.querySelector('[data-me-menu]').textContent));
  },
  'C2B12: completing a running job with fewer parts recorded sets parts done to the full count; Undo puts it back': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="q1"] [data-complete]');
    await page.waitForSelector('[data-my="q1"] [data-undo]');
    assert.equal((await doc(page, 'tasks/q1')).partsDone, 8);
    await page.click('[data-my="q1"] [data-undo]');
    await page.waitForSelector('[data-my="q1"] [data-complete]', { timeout: 10000 });
    assert.equal((await doc(page, 'tasks/q1')).partsDone ?? null, null);
  },
};
