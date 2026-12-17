import { card, details, me, moveTo } from './menus.mjs';
// Browser checks for the deferred minor findings (#9, #11, #12, #16, #17).
const job = (page, id) => page.evaluate((i) => window.__fake.doc(`jobs/${i}`), id);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);

export const tests = {
  '#9 a failing fold is shown in the admin header': async ({ open, assert }) => {
    const page = await open({ role: 'admin', doneYesterday: '1', denyWrites: 'history/' });
    await page.waitForSelector('[data-fold-error]');
    assert.match(await page.textContent('[data-fold-error]'), /Couldn't move finished tasks into history/);
  },
  '#11 saving the job editor keeps a switch made meanwhile, and a cleared setup is saved as blank': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-edit-job]');
    await page.evaluate(() => window.__fake.write('update', 'jobs/2238', { estimateFrom: { cmm: 'history' } }));
    await page.fill('[data-dialog="job"] input[name="cmmSetup"]', '');
    await page.click('[data-save-job]');
    await page.waitForSelector('[data-dialog="job"]', { state: 'detached' });
    const j = await job(page, '2238');
    assert.equal(j.estimateFrom.cmm, 'history');
    assert.ok(!j.cmm.setupMin, 'setup cleared');
    assert.equal(j.cmm.minPerPart, 12);
  },
  '#11 Add task saving a missing machine time keeps other job changes': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '4410');
    await page.fill('input[name="qty"]', '4');
    await page.fill('[data-missing] input[name="tpp"]', '6');
    await page.evaluate(() => window.__fake.write('update', 'jobs/4410', { partName: 'Clip B' }));
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const j = await job(page, '4410');
    assert.equal(j.partName, 'Clip B');
    assert.equal(j.cmm.minPerPart, 6);
  },
  'a save while the data folder is unreachable is refused with a clear message': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-banner]', { timeout: 10000 });
    await card(page, 'q4', '[data-urgent]'); // Redesign: Mark urgent is in the card's "⋯" menu
    await page.waitForSelector('[data-toast]');
    assert.match(await page.textContent('[data-toast]'), /data folder can't be reached/);
  },
  '#16 moving a task to a machine with no time asks for it first': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await moveTo(page, 'q4', 'CMM'); // Redesign: Move to machine… is in the card's "⋯" menu
    await page.waitForSelector('[data-task="q4"] [data-move-time]');
    // r2 #6 (changed): the card waits in the column it is going to, marked as not moved yet, with the cursor in the time box.
    assert.equal(await page.locator('[data-col="CMM"] [data-task="q4"][data-pending]').count(), 1, 'shown where it is going');
    assert.equal(await page.locator('[data-col="Atos Q"] [data-task="q4"]').count(), 0);
    assert.equal(await doc(page, 'tasks/q4').then((t) => t.machine), 'Atos Q', 'not moved yet');
    await page.waitForFunction(() => document.activeElement && document.activeElement.name === 'moveTpp');
    await shot(page, 'admin-move-time');
    await page.fill('[data-task="q4"] [data-move-time] input[name="moveTpp"]', '6');
    await page.click('[data-task="q4"] [data-confirm-move]');
    await page.waitForSelector('[data-col="CMM"] [data-task="q4"][data-drag]');
    assert.equal(await page.locator('[data-pending]').count(), 0);
    assert.equal((await job(page, '4410')).cmm.minPerPart, 6);
    assert.equal((await page.textContent('[data-col="CMM"] [data-task="q4"] [data-est]')).trim(), '3 h 12 min');
  },
  '#16 cancelling the move leaves the task where it was': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // Redesign: the Machine drop-down is in the card panel; asking for the time closes the panel and asks on the board.
    await details(page, 'q4');
    await page.selectOption('[data-dialog="card"] select[data-machine]', 'CMM');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    await page.click('[data-task="q4"] [data-cancel-move]');
    assert.equal(await page.locator('[data-task="q4"] [data-move-time]').count(), 0);
    assert.equal(await page.locator('[data-col="Atos Q"] [data-task="q4"]').count(), 1, 'back in its own column');
    assert.equal(await page.locator('[data-col="CMM"] [data-task="q4"]').count(), 0);
    await details(page, 'q4');
    assert.equal(await page.inputValue('[data-dialog="card"] select[data-machine]'), 'Atos Q', 'the drop-down shows what is saved');
  },
  '#17 admin can preview the TV and a team member\'s view': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', taskList: '0' });
    await me(page, '[data-preview="tv"]');
    await page.waitForSelector('.tv');
    await page.click('[data-exit-preview]');
    await page.waitForSelector('[data-tab="board"]');
    await me(page, '[data-preview="team"]');
    await page.selectOption('[data-preview-person]', 'alex');
    const mine = await page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    assert.deepEqual(mine, ['q1', 'q3']);
    assert.equal(await page.locator('[data-complete]').count(), 0, 'preview is read-only');
    await shot(page, 'admin-preview-team');
    await page.click('[data-exit-preview]');
    await page.waitForSelector('[data-tab="board"]');
  },
  '#17 the History job filter accepts letters': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="history"]');
    assert.notEqual(await page.getAttribute('input[name="hJob"]', 'inputmode'), 'numeric');
  },
};
