import { me, openCard, details, labSetup, closeLabSetup } from './menus.mjs';
// User review n3 (edge cases and accessibility; the lab lead over a month): time worked in lab hours, "Runs
// unattended" and the History check flag, keyboard focus in dialogs and on cards, confirms that are dialogs, saves
// that fail while the data folder is away, the History CSV and periods, people who left, split reassignment,
// Task List rows in History, the restore confirm, month labels, long names and high contrast.
const write = (page, p, data) => page.evaluate(([x, d]) => window.__fake.write('update', x, d), [p, data]);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
const focused = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const card = a && a.closest('[data-task],[data-my],[data-item]');
  return { tag: a ? a.tagName : null, name: a ? a.getAttribute('name') : null, card: card ? (card.dataset.task || card.dataset.my || card.dataset.item) : null,
    attrs: a ? [...a.attributes].map((x) => x.name).filter((n) => n.startsWith('data-')) : [], inDialog: Boolean(a && a.closest('[role="dialog"]')),
    inConfirm: Boolean(a && a.closest('[role="alertdialog"]')), label: a ? a.getAttribute('aria-label') : null };
});
/** ISO time of a local date and time in the page (the browser's time zone). */
const localIso = (page, y, mo, d, h, mi) => page.evaluate(([a, b, c, e, f]) => new Date(a, b, c, e, f).toISOString(), [y, mo, d, h, mi]);

export const tests = {
  'E3 L1: a job left In progress overnight counts only lab hours; "Runs unattended" counts every hour': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    // q1 (Atos Q, 24 min) started Tue 1 Dec 4:15 pm; now Wed 2 Dec 10:42 am: 15 min + 2 h 42 min of lab time.
    const started = await localIso(page, 2026, 11, 1, 16, 15);
    await write(page, 'tasks/q1', { statusLog: [{ status: 'waiting', at: await localIso(page, 2026, 11, 1, 8, 0), by: 'lead' }, { status: 'in_progress', at: started, by: 'lead' }] });
    await page.waitForFunction(() => /over by 2 h 33 min/.test(document.querySelector('[data-task="q1"] [data-left]')?.textContent || ''), null, { timeout: 10000 });
    await shot(page, 'review-n3-lab-hours-card');
    // The admin sets the Atos Q to run unattended: now the night counts too (18 h 27 min worked).
    await page.click('[data-tab="calendar"]');
    await labSetup(page); // pass 2: Runs unattended is a switch in the Calendar's "Lab hours & down time" drawer
    await page.check('[data-unattended-machine="Atos Q"]');
    await page.waitForFunction(async () => (await window.__fake.doc('settings/hours'))?.unattended?.['Atos Q'] === true, null, { timeout: 10000 });
    await closeLabSetup(page);
    await page.click('[data-tab="board"]');
    await page.waitForFunction(() => /over by 18 h 3 min/.test(document.querySelector('[data-task="q1"] [data-left]')?.textContent || ''), null, { timeout: 10000 });
  },
  'E3 L1: History flags a record more than 3× its estimate "Check this one — not counted"; the admin can count it': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await write(page, 'history/2026-W49', { records: { hx: { taskId: 'hx', machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check', reasonOther: null, assignee: 'priya',
      finishedAt: '2026-12-01T09:00:00Z', doneBy: 'priya', estimatedMin: 40, actualMin: 16 * 60, excluded: false } } });
    await page.click('[data-tab="history"]');
    await page.waitForSelector('tr[data-hrow="hx"]', { timeout: 10000 });
    assert.match(await text(page, 'tr[data-hrow="hx"]'), /Check this one — not counted/);
    assert.match(await page.getAttribute('tr[data-hrow="hx"] [data-count]', 'aria-label'), /Count 2238/);
    await shot(page, 'review-n3-history-check');
    await page.click('tr[data-hrow="hx"] [data-count]');
    await page.waitForFunction(() => /Counted \(checked\)/.test(document.querySelector('tr[data-hrow="hx"]').textContent), null, { timeout: 10000 });
    const rec = (await doc(page, 'history/2026-W49')).records.hx;
    assert.equal(rec.countFlagged, true);
    assert.equal(rec.excluded, false);
  },
  'E1: dialogs take the focus, keep Tab inside, and give it back on close': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await page.focus('[data-add]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="add"]');
    assert.equal((await focused(page)).name, 'job', 'the job number box has the focus');
    for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
    assert.equal((await focused(page)).inDialog, true, 'Tab stays in the dialog');
    for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+Tab');
    assert.equal((await focused(page)).inDialog, true, 'Shift+Tab too');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    assert.ok((await focused(page)).attrs.includes('data-add'), 'back on Add task');
    // The card panel: its title takes the focus; Esc gives it back to the card's title button.
    await page.focus('[data-task="q3"] [data-open-card]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="card"]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'card-title');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    const f = await focused(page);
    assert.equal(f.card, 'q3');
    assert.ok(f.attrs.includes('data-open-card'));
  },
  'E2 E9: Move down with the keyboard keeps the focus on the same card; buttons name the job; Delete asks in a dialog that Esc cancels': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // Redesign: the Status drop-down is in the card panel; Move up / Move down / Delete are in the card's "⋯" menu.
    await details(page, 'q3');
    assert.equal(await page.getAttribute('[data-dialog="card"] select[data-status]', 'aria-label'), '3071 · Housing: status');
    await page.keyboard.press('Escape');
    assert.match(await page.getAttribute('[data-task="q3"]', 'aria-label'), /^3071 · Housing, Waiting$/);
    await openCard(page, 'q3');
    assert.equal(await page.getAttribute('[data-task="q3"] [data-down]', 'aria-label'), 'Move 3071 · Housing down');
    assert.equal(await page.getAttribute('[data-task="q3"] [data-delete]', 'aria-label'), 'Delete 3071 · Housing');
    const order = () => page.$$eval('[data-col="Atos Q"] [data-task]', (els) => els.map((e) => e.dataset.task));
    assert.deepEqual(await order(), ['q1', 'q2', 'q3', 'q4']);
    await page.focus('[data-task="q3"] [data-down]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task]')].map((e) => e.dataset.task).join() === 'q1,q2,q4,q3', null, { timeout: 10000 });
    let f = await focused(page);
    assert.equal(f.card, 'q3', 'still on the card that moved');
    assert.ok(f.attrs.includes('data-up'), 'at the bottom Move down is off: the focus is on Move up');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task]')].map((e) => e.dataset.task).join() === 'q1,q2,q3,q4', null, { timeout: 10000 });
    f = await focused(page);
    assert.equal(f.card, 'q3');
    // Delete: an alert dialog with the focus on its first button; Esc cancels and the focus goes back to Delete.
    await page.focus('[data-task="q3"] [data-delete]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-task="q3"] [role="alertdialog"]');
    assert.equal(await page.getAttribute('[data-task="q3"] [role="alertdialog"]', 'aria-label'), 'Delete 3071 · Housing?');
    f = await focused(page);
    assert.equal(f.inConfirm, true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-task="q3"] [role="alertdialog"]', { state: 'detached' });
    f = await focused(page);
    assert.equal(f.card, 'q3');
    assert.ok(f.attrs.includes('data-delete'));
    assert.ok(await doc(page, 'tasks/q3'), 'nothing deleted');
    // Deleting for real: the focus goes to the card now in its place.
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-task="q3"] [data-confirm-delete]');
    await page.focus('[data-task="q3"] [data-confirm-delete]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-task="q3"]', { state: 'detached', timeout: 10000 });
    f = await focused(page);
    assert.equal(f.card, 'q4');
  },
  // Redesign: a waiting job's "Mark complete…" is in its card panel (My tasks rows open it); it still asks first.
  'E9: on a team PC the waiting job\'s "Mark complete…" asks in a dialog; Esc cancels it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="q3"] [data-open-details]');
    const btn = '[data-dialog="card"] [data-complete-waiting]';
    assert.equal(await page.getAttribute(btn, 'aria-label'), 'Mark 3071 · Housing complete…');
    await page.focus(btn);
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="card"] [role="alertdialog"]');
    assert.equal((await focused(page)).inConfirm, true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"] [role="alertdialog"]', { state: 'detached' });
    assert.equal(await page.locator('[data-dialog="card"]').count(), 1, 'Esc cancelled the question, not the panel');
    const f = await focused(page);
    assert.equal(f.inDialog, true);
    assert.ok(f.attrs.includes('data-complete-waiting'));
  },
  'E4: a change made while the data folder is away goes back to what is saved, with the reason': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-banner]', { timeout: 10000 });
    // Redesign: the Status drop-down is in the card panel, which shows the message itself.
    await details(page, 'q4');
    const sel = '[data-dialog="card"] select[data-status]';
    await page.selectOption(sel, 'in_progress');
    await page.waitForSelector('[data-panel-toast]');
    assert.match(await text(page, '[data-panel-toast]'), /data folder can't be reached\. Nothing was changed/);
    assert.equal(await page.inputValue(sel), 'waiting', 'the drop-down shows what is saved');
    await page.evaluate(() => window.__fake.setPresent(true));
    await page.waitForSelector('[data-banner]', { state: 'detached', timeout: 15000 });
    assert.equal((await doc(page, 'tasks/q4')).status, 'waiting');
    assert.equal(await page.inputValue(sel), 'waiting');
    await shot(page, 'review-n3-select-back');
  },
  'E5: inside the card panel the folder being away and a failed save are said above the panel': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="q1"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-dialog="card"] [data-panel-offline]', { timeout: 10000 });
    await page.click('[data-dialog="card"] [data-parts-plus]');
    await page.waitForSelector('[data-dialog="card"] [data-panel-toast]');
    assert.match(await text(page, '[data-dialog="card"] [data-panel-toast]'), /data folder can't be reached/);
    const onTop = await page.$eval('[data-dialog="card"] [data-panel-toast]', (e) => {
      const b = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(b.x + 10, b.y + b.height / 2));
    });
    assert.equal(onTop, true, 'the message is on top, not under the overlay');
    assert.equal(await page.inputValue('[data-dialog="card"] input[name="partsDone"]'), '0', 'the parts box shows what is saved');
    assert.equal(await page.locator('[data-toast]').count(), 0, 'not repeated under the overlay');
    await shot(page, 'review-n3-panel-offline');
  },
  'E12: Add task says in plain words that the folder can\'t be reached': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '4');
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-dialog="add"] [data-panel-offline]', { timeout: 10000 });
    await page.click('[data-submit]');
    await page.waitForFunction(() => /data folder can't be reached/.test(document.querySelector('[data-form-error]').textContent));
    assert.doesNotMatch(await text(page, '[data-form-error]'), /folder-unavailable/);
  },
  'E10: arrow keys on a closed Status drop-down don\'t save until Enter': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await details(page, 'q4'); // Redesign: the Status drop-down is in the card panel
    await page.focus('[data-dialog="card"] select[data-status]');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    const shown = await page.inputValue('[data-dialog="card"] select[data-status]');
    assert.equal((await doc(page, 'tasks/q4')).status, 'waiting', 'not saved yet');
    await page.keyboard.press('Enter');
    await page.waitForFunction(async (v) => (await window.__fake.doc('tasks/q4')).status === v, shown, { timeout: 10000 });
  },
  'L3 L4 L8: History by month, people who left, Task List rows; Stats for this month': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await write(page, 'history/2026-W49', { records: { li: { taskId: 'li', machine: 'Task List', jobNumber: '0000', title: 'Order styli', dueDate: '2026-11-27',
      finishedAt: '2026-11-30T12:00:00Z', doneBy: 'alex', assignee: 'alex', estimatedMin: null, actualMin: null, excluded: true } } });
    await write(page, 'people/sam', { active: false });
    await page.click('[data-tab="history"]');
    await page.waitForSelector('tr[data-hrow="li"]', { timeout: 10000 });
    assert.equal(await text(page, 'tr[data-hrow="li"] [data-item-done]'), 'Due 27 Nov · done 30 Nov (3 days late)');
    assert.equal(await page.locator('tr[data-hrow="li"] [data-count]').count(), 0, 'no Count it on Task List rows');
    const who = await page.$$eval('select[name="hWho"] option', (o) => o.map((x) => x.textContent.trim()));
    assert.deepEqual(who, ['Everyone', 'Alex', 'Jordan', 'Lead', 'Priya', 'Sam (left)']);
    await page.selectOption('select[name="hPeriod"]', 'last-month');
    const months = await page.$$eval('tr[data-hrow]', (rows) => rows.length);
    assert.ok(months > 0);
    assert.match(await text(page, '[data-export]'), /Export CSV \(November 2026\)/);
    await page.click('[data-export]');
    const csv = await page.evaluate(() => String(window.__fake.downloads.at(-1).data));
    const lines = csv.trim().split('\r\n').slice(1);
    assert.equal(lines.length, months, 'only the rows shown');
    assert.ok(lines.every((l) => l.startsWith('2026-11-')), csv);
    await shot(page, 'review-n3-history-month');
    await page.click('[data-tab="stats"]');
    await page.selectOption('select[name="statsWeeks"]', 'this-month');
    assert.match(await text(page, '[data-stats-period]'), /^December 2026/);
  },
  'L6: removing someone asks separately where machine jobs and Task List items go': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="people"]');
    await page.click('[data-person="alex"] [data-remove-person]');
    await page.waitForSelector('[data-remove-confirm]');
    assert.match(await text(page, '[data-reassign-jobs]'), /Their 2 unfinished machine jobs go to/);
    assert.match(await text(page, '[data-reassign-items-row]'), /Their 2 open Task List items go to/);
    await page.selectOption('[data-remove-confirm] select[data-reassign]', 'jordan');
    await page.selectOption('[data-remove-confirm] select[data-reassign-items]', 'priya');
    await page.click('[data-confirm-remove]');
    await page.waitForFunction(() => !document.querySelector('[data-person="alex"]'), null, { timeout: 10000 });
    assert.equal((await doc(page, 'tasks/q1')).assignee, 'jordan');
    assert.equal((await doc(page, 'tasks/l2')).assignee, 'priya');
  },
  'L5: the restore confirm says what happens to lab hours, down time and people': async ({ open, assert }) => {
    const page = await open({ role: 'admin', backup: '1' });
    await me(page, '[data-tab="settings"]');
    await page.click('[data-restore="board-2026-12-01.json"]');
    const t = await text(page, '[data-restore-changes]');
    assert.match(t, /Lab hours: kept as they are now \(the backup has none\)/);
    assert.match(t, /Machine down time: kept as it is now/);
    assert.match(t, /Not in the backup, so removed: Jordan, Priya, Sam/);
  },
  'E11: month labels never run into each other at the end of a month': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.clock.setSystemTime(new Date('2026-12-31T10:00:00'));
    await page.click('[data-tab="calendar"]');
    for (const zoom of ['weeks', 'days']) {
      const btn = page.locator(`[data-cal-zoom="${zoom}"]`);
      if (await btn.count()) await btn.click();
      const boxes = await page.$$eval('.cal-month', (els) => els.filter((e) => e.textContent.trim()).map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.right]; }));
      for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 1, `${zoom}: labels ${i - 1} and ${i} overlap`);
    }
  },
  'E7 E8: a long name doesn\'t widen the card; high contrast keeps the now line, down time and the progress bar': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    // Redesign: the running card shows the assignee's name (the drop-down is in the panel), and its bar once parts are recorded.
    await write(page, 'tasks/q1', { partsDone: 2 });
    await page.waitForSelector('[data-task="q1"] .progress-bar', { timeout: 10000 });
    const before = await page.$eval('[data-task="q1"]', (e) => e.getBoundingClientRect().width);
    await write(page, 'people/alex', { label: 'Maximilian-Alexander Featherstonehaugh-Worthington' });
    await page.waitForFunction(() => /Featherstonehaugh/.test(document.querySelector('[data-task="q1"] .who').textContent), null, { timeout: 10000 });
    const after = await page.$eval('[data-task="q1"]', (e) => e.getBoundingClientRect().width);
    assert.ok(Math.abs(after - before) < 2, `card width ${before} → ${after}`);
    assert.ok(await page.$eval('[data-task="q1"] .who', (e) => e.getBoundingClientRect().width) <= 191);
    await details(page, 'q1');
    const card = await page.$eval('[data-dialog="card"]', (e) => e.getBoundingClientRect().width);
    assert.ok(await page.$eval('[data-dialog="card"] [data-assignee-text]', (e) => e.getBoundingClientRect().right) <= (await page.$eval('[data-dialog="card"]', (e) => e.getBoundingClientRect().right)), 'the name stays inside the panel');
    assert.ok(card <= 541);
    await page.keyboard.press('Escape');
    await page.emulateMedia({ forcedColors: 'active' });
    assert.equal(await page.$eval('[data-task="q1"] .progress-bar', (e) => getComputedStyle(e).forcedColorAdjust), 'none');
    await page.click('[data-tab="calendar"]');
    await page.waitForSelector('.cal-now');
    assert.equal(await page.$eval('.cal-now', (e) => getComputedStyle(e).forcedColorAdjust), 'none');
    await shot(page, 'review-n3-forced-colors');
  },
};
