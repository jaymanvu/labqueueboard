import { openItem, item, showDone, labSetup, openCol, me, moreDetails } from './menus.mjs';
// Redesign pass 2: the controls that moved behind a "⋯", a toggle or a drawer on the Task List, Calendar, History,
// Stats, Settings and Add task screens are all still there, by mouse and by keyboard, with names and focus handling.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const focused = (page) => page.evaluate(() => { const a = document.activeElement; return a ? [...a.attributes].map((x) => x.name).filter((n) => n.startsWith('data-')).join(' ') : ''; });

export const tests = {
  'Task List rows: one flag, a round Mark complete, and a "⋯" menu with every action': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    // At most one flag per row; the status and the built-in job are still read out.
    const flags = await page.$$eval('[data-item]', (els) => els.map((e) => e.querySelectorAll('.flag').length));
    assert.ok(flags.every((n) => n <= 1), `flags per row ${flags}`);
    assert.equal((await page.textContent('[data-item="l3"] .chip')).trim(), 'To do');
    assert.equal(await page.getAttribute('[data-item="l1"] [data-item-complete]', 'aria-label'), 'Mark Calibrate height gauge complete');
    // The menu: named for its item, opened from the keyboard (↓) with the focus on its first item.
    assert.equal(await page.getAttribute('[data-item="l1"] [data-item-menu]', 'aria-label'), 'Calibrate height gauge: actions');
    await page.focus('[data-item="l1"] [data-item-menu]');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('[data-menu="item:l1"]');
    assert.match(await focused(page), /data-open-details/);
    const labels = await page.$$eval('[data-menu="item:l1"] .mi-label', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(labels, ['Open details', 'Start', 'Assign to…', 'Move up', 'Move down', 'Delete…']);
    await shot(page, 'redesign2-tasklist-menu');
    // Esc closes it and gives the focus back to the "⋯".
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-menu="item:l1"]', { state: 'detached' });
    assert.match(await focused(page), /data-item-menu/);
    // Move down from the menu keeps the menu open; Alt+↑ on the row moves it back.
    const order = () => page.$$eval('[data-tl-group="alex"] [data-item]', (els) => els.map((e) => e.dataset.item));
    const start = await order();
    await item(page, start[0], '[data-down]');
    await page.waitForFunction((id) => [...document.querySelectorAll('[data-tl-group="alex"] [data-item]')][1]?.dataset.item === id, start[0]);
    assert.equal(await page.locator(`[data-menu="item:${start[0]}"]`).count(), 1, 'Move down keeps the menu open');
    await page.keyboard.press('Escape');
    await page.focus(`[data-item="${start[0]}"] [data-open-card]`);
    await page.keyboard.press('Alt+ArrowUp');
    await page.waitForFunction((ids) => [...document.querySelectorAll('[data-tl-group="alex"] [data-item]')].map((e) => e.dataset.item).join() === ids, start.join());
    // Start, then Pause, from the menu.
    await item(page, 'l1', '[data-menu-status="in_progress"]');
    await page.waitForFunction(() => document.querySelector('[data-item="l1"]').dataset.status === 'in_progress');
    assert.match(await page.textContent('[data-item="l1"] .state-word'), /In progress/);
    await item(page, 'l1', '[data-menu-status="paused"]');
    await page.waitForFunction(() => document.querySelector('[data-item="l1"]').dataset.status === 'paused');
    // Assign to… → Jordan moves the row to Jordan's column.
    await item(page, 'l2', '[data-assign-menu]');
    await page.click('[data-item="l2"] [data-assign-to="jordan"]');
    await page.waitForSelector('[data-tl-group="jordan"] [data-item="l2"]');
    // Delete… asks first, inside the menu; Cancel keeps it, Delete item removes it.
    await item(page, 'l3', '[data-delete]');
    assert.match(await page.textContent('[data-menu="item:l3"] [role="alertdialog"]'), /Delete this item\?/);
    await page.click('[data-menu="item:l3"] [data-confirm-cancel]');
    assert.equal(await page.locator('[data-item="l3"]').count(), 1);
    await item(page, 'l3', '[data-delete]');
    await page.click('[data-menu="item:l3"] [data-confirm-delete]');
    await page.waitForSelector('[data-item="l3"]', { state: 'detached' });
    // Sorted by due date, Move up / Move down are off and say why.
    await page.check('[data-sort-due]');
    await openItem(page, 'l1');
    assert.equal(await page.isDisabled('[data-menu="item:l1"] [data-up]'), true);
    assert.equal(await page.isDisabled('[data-menu="item:l1"] [data-down]'), true);
    assert.match(await page.textContent('[data-menu="item:l1"] [data-up]'), /Off while sorted by due date/);
  },
  'Task List: each person\'s Done list is folded until opened, and Reopen still works': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l2"] [data-item-complete]');
    const toggle = '[data-tl-group="alex"] [data-done-toggle]';
    await page.waitForSelector(toggle);
    assert.equal(await page.getAttribute(toggle, 'aria-expanded'), 'false');
    assert.match(await page.textContent(toggle), /Done\s*1/);
    assert.equal(await page.locator('[data-done-item="l2"]').count(), 0, 'folded');
    await page.focus(toggle);
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute(toggle, 'aria-expanded'), 'true');
    await page.click('[data-done-item="l2"] [data-reopen]');
    await page.waitForSelector('[data-tl-group="alex"] [data-item="l2"]');
    assert.equal((await doc(page, 'tasks/l2')).status, 'waiting');
  },
  'Calendar: "Lab hours & down time" is a drawer; Esc closes it and the focus goes back': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await page.click('[data-tab="calendar"]');
    // The page itself is the timeline, its key and the button; nothing about lab hours below it.
    assert.equal(await page.locator('[data-lab-hours], [data-downtime]').count(), 0);
    assert.equal(await page.getAttribute('[data-lab-setup]', 'aria-expanded'), 'false');
    // The short key; the rest is behind "More" (and still read out).
    assert.equal(await page.isVisible('[data-cal-key] >> text=Over its estimate'), false);
    await page.click('[data-cal-key-more] summary');
    assert.equal(await page.isVisible('[data-cal-key] >> text=Over its estimate'), true);
    // Blocks in All machines carry the job number only (names in the tooltip).
    assert.equal(await page.locator('[data-lane] .cal-who').count(), 0);
    // Open from the keyboard: the focus goes into the drawer (its title), Tab stays inside, Esc closes it.
    await page.focus('[data-lab-setup]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="lab-setup"]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'lab-setup-title');
    for (const sel of ['[data-downtime]', '[data-lab-hours]', '[data-unattended]', '[data-schedule-changes]', '[data-down-form]', '[data-add-change-form]']) {
      assert.equal(await page.locator(`[data-dialog="lab-setup"] ${sel}`).count(), 1, `${sel} in the drawer`);
    }
    for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('[data-dialog="lab-setup"]'))), 'Tab stays in the drawer');
    // The section links bring each part into view below the drawer's header.
    await page.click('[data-go-changes]');
    await page.waitForFunction(() => {
      const h = document.querySelector('[data-dialog="lab-setup"] .dh').getBoundingClientRect().bottom;
      const t = document.querySelector('[data-schedule-changes] h4').getBoundingClientRect().top;
      return t >= h - 1 && t < innerHeight - 60;
    });
    await shot(page, 'redesign2-lab-drawer');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="lab-setup"]', { state: 'detached' });
    assert.match(await focused(page), /data-lab-setup/);
    // A machine that is down shows on the button.
    await page.evaluate(() => window.__fake.write('set', 'settings/downtime', { list: [{ id: 'dn1', machine: 'CMM', from: '2026-12-02T10:00:00', to: null, reason: 'Breakdown', note: '', by: 'lead', at: '2026-12-02T10:00:00' }] }));
    await page.waitForSelector('[data-lab-setup] [data-down-count]', { timeout: 10000 });
    assert.match(await page.textContent('[data-down-count]'), /1 down/);
    // A click beside the drawer closes it too.
    await labSetup(page);
    await page.mouse.click(40, 500);
    await page.waitForSelector('[data-dialog="lab-setup"]', { state: 'detached' });
  },
  'Calendar: a column\'s "Plan down time…" opens the drawer on the form; the team marks down now but cannot plan or change the hours': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openCol(page, 'Atos C');
    await page.click('[data-plan-down="Atos C"]');
    await page.waitForSelector('[data-dialog="lab-setup"] [data-down-form]');
    assert.equal(await page.evaluate(() => document.activeElement.name), 'downMachine');
    assert.equal(await page.inputValue('select[name="downMachine"]'), 'Atos C');
    const team = await open({ role: 'team' });
    await team.click('[data-calendar-view]');
    await labSetup(team);
    assert.equal(await team.locator('[data-dialog="lab-setup"] [data-add-down]').count(), 1, 'Mark down now (1.4.0)');
    assert.equal(await team.locator('[data-dialog="lab-setup"] [data-down-kind], [data-dialog="lab-setup"] [data-add-change-form], [data-dialog="lab-setup"] [data-remove-down]').count(), 0, 'no planning, hours or removing');
    await team.keyboard.press('Escape');
    await team.waitForSelector('[data-dialog="lab-setup"]', { state: 'detached' });
    assert.equal(await team.locator('[data-calendar]').count(), 1, 'Esc closes only the drawer');
  },
  'History: one quiet marker per row; the Count switch shows on hover or focus and is named': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="history"]');
    const counted = page.locator('tr[data-hrow="h01"]');
    await counted.waitFor();
    // A counted record says nothing visible (screen readers hear "Counted"); the switch is hidden until hover/focus.
    assert.equal(await counted.locator('.sr-only', { hasText: 'Counted' }).count(), 1);
    const btn = counted.locator('[data-count]');
    assert.equal(await btn.evaluate((e) => getComputedStyle(e).opacity), '0');
    await btn.focus();
    assert.equal(await btn.evaluate((e) => getComputedStyle(e).opacity), '1');
    assert.match(await btn.getAttribute('aria-label'), /^Don’t count /);
    // The filters are one compact bar; Clear puts them back.
    await page.fill('input[name="hJob"]', '2238');
    await page.click('[data-clear-filters]');
    assert.equal(await page.inputValue('input[name="hJob"]'), '');
    assert.equal(await page.locator('[data-clear-filters]').count(), 0);
  },
  'Stats: a summary first; "Show details" and "How these are worked out" fold the rest': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', stats: '1' });
    await page.click('[data-tab="stats"]');
    await page.waitForSelector('[data-stats]');
    const shown = await page.$$eval('[data-stats-totals] [data-stat]', (els) => els.map((e) => e.dataset.stat));
    assert.deepEqual(shown, ['jobs', 'parts', 'hours', 'wait', 'within', 'down-lab']);
    assert.equal(await page.isVisible('[data-chart="jobs"]'), true, 'one chart in the summary');
    assert.equal(await page.isVisible('[data-chart="hours"]'), false);
    assert.equal(await page.isVisible('[data-stats-weeks]'), false);
    assert.equal(await page.isVisible('[data-stats-footnote]'), false);
    const details = '[data-stats-details]';
    assert.equal(await page.getAttribute(details, 'aria-expanded'), 'false');
    await page.focus(details);
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute(details, 'aria-expanded'), 'true');
    for (const sel of ['[data-chart="hours"]', '[data-chart="accuracy"]', '[data-stats-machines]', '[data-stats-weeks]', '[data-stats-tasklist]', '[data-stat="down"]', '[data-stat="flow"]', '[data-stat="accuracy"]']) {
      assert.equal(await page.isVisible(sel), true, `${sel} shown`);
    }
    await page.click('[data-stats-how]');
    assert.equal(await page.getAttribute('[data-stats-how]', 'aria-expanded'), 'true');
    assert.equal(await page.isVisible('[data-stats-footnote]'), true);
    await shot(page, 'redesign2-stats-details');
    await page.click(details);
    assert.equal(await page.isVisible('[data-chart="hours"]'), false, 'folds again');
  },
  'Add task: optional fields under "More details", opened by keyboard; it stays open while one is filled in': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    const more = '[data-dialog="add"] [data-more-details]';
    assert.equal(await page.getAttribute(more, 'aria-expanded'), 'false');
    for (const name of ['dueDate', 'neededBy', 'requestedBy', 'description']) {
      assert.equal(await page.isVisible(`[data-dialog="add"] [name="${name}"]`), false, `${name} folded`);
    }
    await page.focus(more);
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute(more, 'aria-expanded'), 'true');
    await page.fill('[data-dialog="add"] input[name="requestedBy"]', 'Production');
    // The "?" hints read out and show on focus.
    await page.focus('[data-dialog="add"] [data-needed-hint]');
    assert.equal(await page.isVisible('[data-dialog="add"] [data-needed-hint] .tip'), true);
    // Folded with something in it, the button says what is filled in.
    await page.click(more);
    assert.match(await page.textContent(more), /requested by filled in/);
    await moreDetails(page);
    assert.equal(await page.inputValue('[data-dialog="add"] input[name="requestedBy"]'), 'Production');
  },
  'Settings and This PC: calm sections, hints as "?", every control still there': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="settings"]');
    assert.deepEqual(await page.$$eval('[data-set-sec]', (els) => els.map((e) => e.dataset.setSec)), ['folder', 'restore', 'pin', 'claude', 'storage']);
    for (const sel of ['[data-folder]', '[data-backup-status]', '[data-settings-page] [data-open-pc], .settings-page [data-open-pc]', 'input[name="oldPin"]', '[data-change-pin]', '[data-storage]']) {
      assert.ok(await page.locator(sel).count() >= 1, `${sel} on Settings`);
    }
    await page.click('.settings-page [data-open-pc]');
    await page.waitForSelector('[data-pc-menu]');
    assert.equal(await page.getAttribute('[data-pc-menu] .top button', 'aria-label'), 'Close');
    assert.match(await page.getAttribute('[data-pc-menu] [data-notifications-hint]', 'aria-label'), /pop-ups/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-pc-menu]', { state: 'detached' });
  },
  // A TV plugged into a machine's PC: This PC opens a separate TV window to drag onto it (electron/smoke.mjs checks the
  // real window: read-only, remembered, reopened at start).
  'This PC: Open TV window / Close TV window, with a line saying how to use it; not offered on a TV PC': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.click('[data-me-menu]');
    await page.click('[data-open-pc]');
    await page.waitForSelector('[data-tv-window-open]');
    assert.match(await page.textContent('[data-tv-window-row]'), /drag the window onto the TV, then double-click it \(or press F11\) for full screen/);
    await shot(page, 'tv-window-pc-panel');
    await page.click('[data-tv-window-open]');
    await page.waitForSelector('[data-tv-window-close]');
    assert.equal(await page.evaluate(() => window.__fake.tv.window), true);
    await page.click('[data-tv-window-close]');
    await page.waitForSelector('[data-tv-window-open]');
    assert.equal(await page.evaluate(() => window.__fake.tv.window), false);
    const tvPage = await open({ role: 'tv' });
    assert.equal(await tvPage.locator('[data-tv-window-open]').count(), 0);
  },
};
