import { me, openMe, card, openCard, assign, moveTo, openCol, details, closeLabSetup } from './menus.mjs';
const waitingIds = (page, machine) => page.$$eval(`[data-col="${machine}"] article[data-task][data-status="waiting"]`, (els) => els.map((e) => e.dataset.task));
const taskCount = (page) => page.evaluate(() => window.__fake.count('tasks'));
async function openAdd(page) {
  await page.click('[data-add]');
  await page.waitForSelector('[data-dialog="add"]');
}

export const tests = {
  'add a CMM task for a known job': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await shot(page, 'admin-board');
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '8');
    assert.equal((await page.textContent('[data-est-text]')).trim(), '1 h 56 min');
    assert.equal((await page.textContent('[data-est-math]')).trim(), '20 min setup + 8 parts × 12 min');
    await shot(page, 'admin-add-known');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const last = page.locator('[data-col="CMM"] article[data-task][data-status="waiting"]').last();
    assert.match(await last.textContent(), /2238 · Gear[\s\S]*8 parts/);
  },
  'job without a CMM time asks only for that time': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '4410');
    assert.equal(await page.locator('[data-new-job]').count(), 0);
    assert.equal(await page.locator('[data-missing] input').count(), 2);
    await page.fill('input[name="qty"]', '4');
    // Add stays clickable and says what is missing (it used to be greyed out with no message).
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /minutes per part/);
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1);
    await page.fill('[data-missing] input[name="tpp"]', '6');
    await shot(page, 'admin-add-missing');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const job = await page.evaluate(() => window.__fake.doc('jobs/4410'));
    assert.deepEqual(job.cmm, { minPerPart: 6 });
  },
  'a new job needs part name and cavities; blank setup is saved as none': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2240');
    await page.fill('input[name="qty"]', '4');
    await page.fill('[data-new-job] input[name="tpp"]', '10');
    assert.equal(await page.getAttribute('[data-new-job] input[name="partName"]', 'placeholder'), 'required');
    assert.equal(await page.getAttribute('[data-new-job] input[name="cavities"]', 'placeholder'), 'required');
    // Add is never greyed out: a click names the first missing field.
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /part name/);
    await page.fill('[data-new-job] input[name="partName"]', 'Cover');
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /cavities/);
    assert.equal(await page.evaluate(() => window.__fake.doc('jobs/2240')), null, 'nothing saved yet');
    await page.fill('[data-new-job] input[name="cavities"]', '2');
    assert.equal(await page.isDisabled('[data-submit]'), false);
    await shot(page, 'admin-add-new');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const job = await page.evaluate(() => window.__fake.doc('jobs/2240'));
    assert.equal(job.partName, 'Cover');
    assert.equal(job.partsPerShot, 2);
    assert.deepEqual(job.cmm, { minPerPart: 10 });
  },
  'bad quantities block Add with a message': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const before = await taskCount(page);
    await openAdd(page);
    await page.fill('input[name="job"]', '2238');
    for (const bad of ['0', '', '2.5']) {
      await page.fill('input[name="qty"]', bad);
      assert.match(await page.textContent('[data-form-error]'), /whole number/);
      await page.click('[data-submit]');
      assert.equal(await page.locator('[data-dialog="add"]').count(), 1, `still open for "${bad}"`);
    }
    assert.equal(await taskCount(page), before);
  },
  'shots convert to parts and an override sets the card estimate': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '3');
    await page.click('[data-unit="shots"]');
    assert.equal((await page.textContent('[data-parts-line]')).trim(), '= 12 parts');
    await page.fill('input[name="override"]', '90');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const last = page.locator('[data-col="Atos Q"] article[data-task][data-status="waiting"]').last();
    assert.equal((await last.locator('[data-est]').textContent()).trim(), '1 h 30 min');
    const job = await page.evaluate(() => window.__fake.doc('jobs/2238'));
    assert.deepEqual(job.atos, { minPerPart: 3 });
  },
  // Redesign: Move up / Move down / Mark urgent are in the card's "⋯" menu (Move up / down keep it open to press again).
  'urgent, move buttons and drag reorder the queue': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    await card(page, 'q3', '[data-down]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q4', 'q3']);
    await card(page, 'q3', '[data-up]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    await page.keyboard.press('Escape');
    await page.dragAndDrop('[data-task="q4"]', '[data-task="q3"]', { targetPosition: { x: 60, y: 6 } }); // onto the top of q3
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q4', 'q3']);
    await card(page, 'q3', '[data-urgent]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    assert.equal(await page.getAttribute('[data-task="q3"]', 'data-urgent'), 'true');
    await openCard(page, 'q3');
    assert.equal(await page.getAttribute('[data-task="q3"] [data-menu] [data-urgent]', 'aria-checked'), 'true', 'the menu says it is urgent');
    assert.equal((await page.textContent('[data-task="q3"] [data-menu] [data-urgent]')).trim(), 'Remove urgent');
  },
  // Redesign: the Status drop-down is in the card panel (the board card has Start / Pause / Mark complete in its menu).
  'Done moves a card to Done today and Reopen brings it back': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await details(page, 'm3');
    await page.selectOption('[data-dialog="card"] select[data-status]', 'done');
    await page.click('[data-close-card]');
    assert.equal(await page.locator('[data-col="CMM"] article[data-task="m3"]').count(), 0);
    assert.match(await page.textContent('[data-col="CMM"] [data-done]'), /2894 · Bracket/);
    await page.click('[data-col="CMM"] [data-done-task="m3"] [data-reopen]');
    assert.equal(await page.locator('[data-col="CMM"] article[data-task="m3"]').count(), 1);
  },
  // Redesign: Assign to… and Delete… are in the card's "⋯" menu; Delete still asks first.
  'assign and delete with an in-page confirmation': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await assign(page, 'q4', 'sam');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q4')).assignee === 'sam');
    await card(page, 'q4', '[data-delete]');
    assert.equal(await page.locator('[data-task="q4"]').count(), 1);
    await page.click('[data-task="q4"] [data-confirm-delete]');
    assert.equal(await page.locator('[data-task="q4"]').count(), 0);
  },
  'phone width stacks columns with no sideways scroll': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' }, { width: 390, height: 844 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
    await shot(page, 'admin-phone');
  },

  // ---- Redesign: the header, the board's quiet columns and the "⋯" menus ----
  'header: five tabs, one search box, Add task, and a "<name> ▾" menu with everything else': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.deepEqual(await page.$$eval('[data-admin-head] .tabs [data-tab]', (els) => els.map((e) => e.textContent.trim())), ['Board', 'Task List', 'Calendar', 'History', 'Stats']);
    assert.equal(await page.locator('input[name="quickSearch"]').count(), 1);
    assert.equal(await page.locator('[data-add]').count(), 1);
    for (const sel of ['[data-tab="jobs"]', '[data-tab="people"]', '[data-tab="settings"]', '[data-preview]', '[data-open-pc]', '[data-lock]', '[data-who-switch]', '[data-backup]']) {
      assert.equal(await page.locator(sel).count(), 0, `${sel} is in the menu, not on the page`);
    }
    // The menu button is named, says it opens a menu, and opens with the keyboard (focus on the first item).
    assert.match(await page.getAttribute('[data-me-menu]', 'aria-label'), /^You: Lead\./);
    assert.equal(await page.getAttribute('[data-me-menu]', 'aria-haspopup'), 'menu');
    await page.focus('[data-me-menu]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-menu="me"]');
    assert.equal(await page.getAttribute('[data-me-menu]', 'aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), 'jobs', 'focus on the first item');
    assert.deepEqual(await page.$$eval('[data-menu="me"] [role="menuitem"], [data-menu="me"] [role="menuitemradio"]', (els) => els.map((e) => e.querySelector('.mi-label').textContent.trim())),
      ['Job library', 'People & reasons', 'Settings', 'Job folders…', 'Machine owners…', 'Print MR tags…', 'Print production QR codes…', 'Tag photos…', 'TV screen', 'Team view', 'Switch person…', 'This PC…', 'Lock']);
    assert.match(await page.textContent('[data-menu="me"] [data-backup]'), /Backup today/);
    await shot(page, 'redesign-me-menu');
    // Arrow keys move; Esc closes and gives the focus back to the button.
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), 'people');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => 'lock' in document.activeElement.dataset), true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-menu="me"]', { state: 'detached' });
    assert.equal(await page.evaluate(() => 'meMenu' in document.activeElement.dataset), true, 'focus back on the menu button');
    // A click outside closes it; an item goes to its page, shown as the current tab.
    await openMe(page);
    await page.mouse.click(8, 400); // the empty margin beside the board
    await page.waitForSelector('[data-menu="me"]', { state: 'detached' });
    await me(page, '[data-tab="people"]');
    await page.waitForSelector('[data-person="alex"]');
    assert.equal((await page.textContent('[data-menu-tab="people"]')).trim(), 'People & reasons');
    await me(page, '[data-tab="jobs"]');
    await page.waitForSelector('[data-job="2238"]');
    await page.click('[data-tab="board"]');
    await page.waitForSelector('[data-col="CMM"]');
  },
  'board: quiet columns with Now and Waiting, one-line rows, at most one flag': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.evaluate(() => window.__fake.write('update', 'tasks/m2', { neededBy: '2026-12-01' })); // m2 is urgent too
    await page.waitForSelector('[data-task="m2"] [data-risk="late"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-task="m2"] .flag').count(), 1, 'Late, not also Urgent');
    assert.equal(await page.locator('[data-task="q2"] .flag.urgent').count(), 1, 'an urgent job says Urgent');
    assert.equal(await text(page, '[data-col="CMM"] [data-risk-filter="CMM"]'), '1 late');
    assert.deepEqual(await page.$$eval('[data-col="Atos C"] .sec', (els) => els.map((e) => e.textContent.trim())), ['Now', 'Waiting']);
    assert.equal(await page.locator('[data-col="Atos C"] .now-card').count(), 2, 'running and paused');
    // Clarity round 2 (C2A4): a paused card says what is left of it first, as the TV and the panel do, then since when
    // (was "Paused since 9:15 am … 24 min", the whole estimate). c2 worked 45 min on 24 before it was paused.
    assert.match(await text(page, '[data-task="c2"] .state'), /^Paused · over by 21 min · since 9:15 am/);
    // A waiting row: place, job · part, parts · reason, time, who; no drop-downs or buttons on show.
    assert.equal(await text(page, '[data-task="q3"] .pos'), '2');
    assert.match(await text(page, '[data-task="q3"] .card-sub'), /^4 parts · Process change$/);
    assert.equal(await page.locator('[data-col] select, [data-col] input').count(), 0);
    const h = await page.$eval('[data-task="q3"]', (e) => e.getBoundingClientRect().height);
    assert.ok(h >= 48 && h <= 64, `one line (${h}px)`);
    // The menu button shows on hover or keyboard focus; the drag grip on hover.
    const shown = () => page.$eval('[data-task="q3"] [data-card-menu]', (e) => getComputedStyle(e).opacity);
    assert.equal(await shown(), '0');
    await page.hover('[data-task="q3"]');
    assert.equal(await shown(), '1');
    assert.equal(await page.isVisible('[data-task="q3"] .grip'), true);
    await shot(page, 'redesign-board');
  },
  'card "⋯" menu: keyboard, Start, Assign to…, Move to machine…, Move to top, Alt+↑/↓': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await page.getAttribute('[data-task="q4"] [data-card-menu]', 'aria-label'), '4410 · Clip: actions');
    await page.focus('[data-task="q4"] [data-card-menu]');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('[data-menu="card:q4"]');
    assert.equal(await page.evaluate(() => 'openDetails' in document.activeElement.dataset), true, 'focus on Open details');
    assert.deepEqual(await page.$$eval('[data-menu="card:q4"] .mi-label', (els) => els.map((e) => e.textContent.trim())),
      // Clarity round 2 (C2A2): "Start…" — the Atos Q is already running q1, so Start asks first (was 'Start').
      ['Open details', 'Start…', 'Assign to…', 'Mark urgent', 'Move up', 'Move down', 'Move to top (below urgent)', 'Move to machine…', 'Delete…']);
    await shot(page, 'redesign-card-menu');
    // Move to top: above q3 (not above the urgent q2), then the menu stays open.
    await page.click('[data-task="q4"] [data-move-top]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task][data-status="waiting"]')].map((e) => e.dataset.task).join() === 'q2,q4,q3');
    assert.equal(await page.isDisabled('[data-task="q4"] [data-move-top]'), true, 'already at the top of its group');
    // Esc closes and the focus goes back to the menu button.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-menu="card:q4"]', { state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.cardMenu), 'q4');
    // Alt+↓ moves it back down, with the focus where it was.
    await page.keyboard.press('Alt+ArrowDown');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task][data-status="waiting"]')].map((e) => e.dataset.task).join() === 'q2,q3,q4');
    assert.equal(await page.evaluate(() => document.activeElement.closest('[data-task]').dataset.task), 'q4');
    await page.keyboard.press('Alt+ArrowUp');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task][data-status="waiting"]')].map((e) => e.dataset.task).join() === 'q2,q4,q3');
    // Assign to…: a list of people, the current one ticked; Back returns.
    await card(page, 'q3', '[data-assign-menu]');
    assert.equal(await page.getAttribute('[data-task="q3"] [data-assign-to="alex"]', 'aria-checked'), 'true');
    await page.click('[data-task="q3"] [data-menu-back]');
    await page.waitForSelector('[data-task="q3"] [data-assign-menu]');
    await page.keyboard.press('Escape');
    await assign(page, 'q3', 'priya');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q3')).assignee === 'priya');
    assert.equal(await page.getAttribute('[data-task="q3"] .rside .av', 'title'), 'Priya');
    // Move to machine…
    await moveTo(page, 'q3', 'Atos C');
    await page.waitForSelector('[data-col="Atos C"] [data-task="q3"]');
    // Start puts it in the Now section. Clarity round 2 (C2A2): the Atos C is already running c1, so Start… opens the card
    // panel and asks first (it used to start straight away); Start anyway starts it.
    await card(page, 'q3', '[data-menu-status="in_progress"]');
    await page.waitForSelector('[data-dialog="card"] [data-start-confirm]');
    await page.click('[data-start-yes]');
    await page.click('[data-close-card]');
    await page.waitForSelector('[data-col="Atos C"] .now-card[data-task="q3"]');
    assert.equal((await page.evaluate(() => window.__fake.doc('tasks/q3'))).status, 'in_progress');
    // On a running card the menu offers Pause and Mark complete instead.
    await openCard(page, 'q3');
    assert.deepEqual(await page.$$eval('[data-menu="card:q3"] [data-menu-status]', (els) => els.map((e) => e.dataset.menuStatus)), ['paused', 'done']);
  },
  'column "⋯" menu: Mark down now…, Plan down time…, Open in Calendar, Show only late / at risk; End down time on the red strip': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openCol(page, 'CMM');
    assert.deepEqual(await page.$$eval('[data-menu="col:CMM"] .mi-label', (els) => els.map((e) => e.textContent.trim())), ['Mark down now…', 'Plan down time…', 'Open in Calendar', 'Machine owners…', 'Show only late / at risk']);
    assert.equal(await page.isDisabled('[data-menu="col:CMM"] [data-risk-menu]'), true, 'nothing late or at risk');
    await shot(page, 'redesign-col-menu');
    await page.click('[data-plan-down="CMM"]');
    await page.waitForSelector('[data-down-form]');
    assert.equal(await page.inputValue('select[name="downMachine"]'), 'CMM');
    assert.equal(await page.getAttribute('[data-down-kind="planned"]', 'aria-pressed'), 'true');
    await closeLabSetup(page); // pass 2: the down time form is in the Calendar's "Lab hours & down time" drawer
    await page.click('[data-tab="board"]');
    await openCol(page, 'Atos C');
    await page.click('[data-open-cal="Atos C"]');
    await page.waitForSelector('[data-calendar][data-cal-mode-now="Atos C"]');
    await page.click('[data-tab="board"]');
    // Show only late / at risk, from the menu or the coloured count.
    await page.evaluate(() => window.__fake.write('update', 'tasks/m4', { neededBy: '2026-12-01' }));
    await page.waitForSelector('[data-risk-filter="CMM"]', { timeout: 10000 });
    await openCol(page, 'CMM');
    await page.click('[data-risk-menu="CMM"]');
    assert.deepEqual(await page.$$eval('[data-col="CMM"] [data-task]', (els) => els.map((e) => e.dataset.task)), ['m4']);
    assert.equal(await page.getAttribute('[data-risk-filter="CMM"]', 'aria-pressed'), 'true');
    await page.click('[data-risk-filter="CMM"]');
    assert.ok(await page.locator('[data-col="CMM"] [data-task]').count() > 1);
    // Down: a red strip with End down time, and Mark down now… leaves the menu.
    await openCol(page, 'CMM');
    await page.click('[data-mark-down="CMM"]');
    await page.waitForSelector('[data-down-form]');
    await page.fill('[data-down-form] input[name="downNote"]', 'Probe').catch(() => {});
    await page.click('[data-add-down]');
    await closeLabSetup(page);
    await page.click('[data-tab="board"]');
    await page.waitForSelector('[data-col="CMM"] [data-down="CMM"] [data-end-down]');
    await openCol(page, 'CMM');
    assert.equal(await page.locator('[data-mark-down="CMM"]').count(), 0, 'already down');
    await page.keyboard.press('Escape');
    await page.click('[data-col="CMM"] [data-end-down]');
    await page.click('[data-col="CMM"] [data-end-down-yes]');
    await page.waitForSelector('[data-down="CMM"]', { state: 'detached', timeout: 10000 });
  },
};
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
