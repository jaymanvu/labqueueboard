import { details, me, openMe, panel, wholeBoard } from './menus.mjs';
// Card detail panel and dialogs: due-date saving, repeat editing, delete/remove confirms, cleared
// text boxes, Esc, restore, labels and counts, and keeping drafts when a name is needed first.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const openItem = async (page, id) => {
  await page.click('[data-tab="tasklist"]');
  await page.click(`[data-item="${id}"] [data-open-card]`);
  await page.waitForSelector('[data-dialog="card"]');
};
const dueInput = '[data-dialog="card"] input[name="dueDate"]';

export const tests = {
  '#0 typing a due date saves once, when leaving the field, never a half-typed year': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openItem(page, 'l1');
    assert.equal(await page.getAttribute(dueInput, 'min'), '2000-01-01');
    assert.equal(await page.getAttribute(dueInput, 'max'), '2100-12-31');
    // Type it key by key, as a person would (month, day, year).
    await page.click(dueInput, { position: { x: 12, y: 12 } }); // the month part
    await page.keyboard.type('12152026', { delay: 20 });
    assert.equal(await page.inputValue(dueInput), '2026-12-15');
    assert.equal((await doc(page, 'tasks/l1')).dueDate, '2026-12-01', 'nothing saved while typing (the year went 0002, 0020, 0202, 2026)');
    await page.click('#card-title'); // leave the field
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l1')).dueDate === '2026-12-15');
    let t = await doc(page, 'tasks/l1');
    assert.deepEqual(t.dueLog.map((e) => [e.from, e.to]), [['2026-12-01', '2026-12-15']], 'one change, one Activity line');
    // Leaving the field again without a change saves nothing.
    await page.click(dueInput);
    await page.click('#card-title');
    await page.waitForTimeout(300);
    assert.equal((await doc(page, 'tasks/l1')).dueLog.length, 1);
    // An impossible year is refused and the field goes back to the saved date.
    await page.fill(dueInput, '0002-12-15');
    await page.click('#card-title');
    await page.waitForSelector('[data-due-error]');
    assert.equal(await page.inputValue(dueInput), '2026-12-15');
    assert.equal((await doc(page, 'tasks/l1')).dueDate, '2026-12-15');
    // Enter saves too; a date in another year shows its year in Activity.
    await page.fill(dueInput, '2027-01-04');
    await page.press(dueInput, 'Enter');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l1')).dueDate === '2027-01-04');
    await page.waitForSelector('.activity >> text=4 Jan 2027');
    t = await doc(page, 'tasks/l1');
    assert.equal(t.dueLog.length, 2);
    assert.equal(await page.locator('.activity li').count(), 2);
    await shot(page, 'panel-due-activity');
  },
  '#1 #18 the repeat can be set, changed and turned off from the panel; a fixed schedule needs a due date': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openItem(page, 'l3');
    assert.match(await page.textContent('[data-repeat-value]'), /Off/);
    await page.click('[data-change-repeat]');
    await page.waitForSelector('[data-repeat-edit]');
    await page.selectOption('[data-repeat-edit] select[name="from"]', 'due');
    await page.click('[data-save-repeat]');
    assert.match(await page.textContent('[data-repeat-error]'), /fixed schedule .*due date/);
    await page.selectOption('[data-repeat-edit] select[name="from"]', 'completion');
    await page.fill('[data-repeat-edit] input[name="every"]', '30');
    await shot(page, 'panel-repeat-edit');
    await page.click('[data-save-repeat]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l3')).repeat?.every === 30);
    assert.deepEqual((await doc(page, 'tasks/l3')).repeat, { every: 30, unit: 'days', from: 'completion' });
    assert.match(await page.textContent('[data-repeat-value]'), /every 30 days/);
    // Change 30 days to 6 months, then turn it off.
    await page.click('[data-change-repeat]');
    assert.equal(await page.inputValue('[data-repeat-edit] input[name="every"]'), '30');
    await page.fill('[data-repeat-edit] input[name="every"]', '6');
    await page.selectOption('[data-repeat-edit] select[name="unit"]', 'months');
    await page.click('[data-save-repeat]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l3')).repeat?.unit === 'months');
    await page.click('[data-change-repeat]');
    await page.uncheck('[data-repeat-edit] input[name="repeatOn"]');
    await page.click('[data-save-repeat]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l3')).repeat === null);
    assert.match(await page.textContent('[data-repeat-value]'), /Off/);
    await page.click('[data-close-card]');
    // Add dialog: a fixed schedule with no due date is not accepted silently.
    await page.click('[data-add]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Monthly check');
    await page.check('[data-dialog="item"] input[name="repeatOn"]');
    await page.selectOption('[data-dialog="item"] select[name="from"]', 'due');
    await page.click('[data-submit-item]');
    assert.match(await page.textContent('[data-form-error]'), /fixed schedule .*due date/);
    await page.fill('[data-dialog="item"] input[name="dueDate"]', '2026-12-07');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
  },
  '#1 #18 (1.4.0) a team member changes the repeat on any item, the lead\'s too': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="l1"] [data-open-card]');
    assert.equal(await page.locator('[data-change-repeat]').count(), 1, 'the lead set this one, and Alex may change it now');
    await page.click('[data-close-card]');
    await page.click('[data-my="l2"] [data-open-card]');
    await page.click('[data-change-repeat]');
    await page.fill('[data-repeat-edit] input[name="every"]', '1');
    await page.selectOption('[data-repeat-edit] select[name="unit"]', 'weeks');
    await page.click('[data-save-repeat]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l2')).repeat?.unit === 'weeks');
  },
  '#2 Delete in the panel asks first, names the comments, and sits away from Urgent': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openItem(page, 'l1');
    // Redesign: Delete is behind the panel's "⋯" menu, not next to the Urgent switch.
    assert.equal(await page.locator('[data-delete-item]').count(), 0);
    const urgent = await page.locator('[data-dialog="card"] .urgent-btn').boundingBox();
    const more = await page.locator('[data-dialog="card"] [data-panel-menu]').boundingBox();
    assert.ok(more.x - (urgent.x + urgent.width) > 40, `the menu is ${more.x - (urgent.x + urgent.width)} px from Urgent`);
    await panel(page, '[data-delete-item]');
    assert.match(await page.textContent('[data-delete-confirm]'), /Delete this item and its 1 comment\?/);
    assert.ok(await doc(page, 'tasks/l1'), 'not deleted yet');
    await shot(page, 'panel-delete-confirm');
    await page.click('[data-cancel-delete-item]');
    assert.equal(await page.locator('[data-delete-confirm]').count(), 0);
    await panel(page, '[data-delete-item]');
    await page.click('[data-confirm-delete-item]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l1')) === null);
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0);
  },
  '#3 Remove person always asks; removing yourself asks for your name; adding the name again brings them back': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="people"]');
    const order = await page.$$eval('[data-person]', (els) => els.map((e) => e.querySelector('strong').textContent));
    assert.deepEqual(order, ['Alex', 'Jordan', 'Lead', 'Priya', 'Sam'], 'by name');
    await page.click('[data-person="lead"] [data-remove-person]');
    await page.waitForSelector('[data-remove-confirm]');
    assert.match(await page.textContent('[data-remove-confirm]'), /Remove Lead\? They leave the pick lists/);
    assert.equal(await page.locator('[data-remove-self]').count(), 1);
    assert.equal((await doc(page, 'people/lead')).active, true, 'nothing removed before the confirm');
    await shot(page, 'people-remove-self');
    await page.click('[data-confirm-remove]');
    await page.waitForSelector('[data-who="alex"]');
    assert.equal(await page.locator('[data-who="lead"]').count(), 0);
    await page.click('[data-who="alex"]');
    await page.waitForFunction(() => /You: Alex/.test(document.querySelector('[data-me-menu]')?.textContent || ''));
    assert.equal((await doc(page, 'people/lead')).active, false);
    await page.fill('input[name="personName"]', 'lead');
    await page.click('[data-add-person]');
    await page.waitForSelector('[data-person="lead"]');
    assert.equal((await doc(page, 'people/lead')).active, true, 'same person back, not a new one');
    assert.equal(await page.locator('[data-person]').count(), 5);
  },
  '#5 #14 text boxes empty after Add comment, Add person and Add reason': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="m2"] [data-open-card]');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Fixture is ready.');
    await page.click('[data-add-comment]');
    await page.waitForSelector('[data-dialog="card"] .comment >> text=Fixture is ready.');
    assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), '');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Starting after lunch.');
    await page.click('[data-add-comment]');
    await page.waitForSelector('[data-dialog="card"] .comment >> text=Starting after lunch.');
    const texts = await page.$$eval('[data-dialog="card"] .comment p', (els) => els.map((e) => e.textContent));
    assert.deepEqual(texts, ['Fixture is ready.', 'Starting after lunch.'], 'no repeated text');
    await page.click('[data-close-card]');
    await me(page, '[data-tab="people"]');
    await page.fill('input[name="personName"]', 'Casey');
    await page.click('[data-add-person]');
    await page.waitForSelector('[data-person] >> text=Casey');
    assert.equal(await page.inputValue('input[name="personName"]'), '');
    await page.fill('input[name="newReason"]', 'Gauge R&R');
    await page.press('input[name="newReason"]', 'Enter');
    await page.waitForSelector('[data-reason="Gauge R&R"]');
    assert.equal(await page.inputValue('input[name="newReason"]'), '');
  },
  '#8 #33 Esc cancels an edit first, then closes the top dialog, everywhere': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-add]');
    await page.waitForSelector('[data-dialog="item"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="item"]').count(), 0, 'Add Task List item');
    await page.click('[data-item="l1"] [data-open-card]');
    await panel(page, '[data-rename]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="card"] input[name="title"]').count(), 0, 'rename cancelled');
    assert.equal(await page.locator('[data-dialog="card"]').count(), 1, 'panel still open');
    await panel(page, '[data-delete-item]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-delete-confirm]').count(), 0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0, 'card panel');
    await page.click('[data-tab="board"]');
    await page.click('[data-add]');
    await page.waitForSelector('[data-dialog="add"]');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="add"]').count(), 0, 'Add task, focus outside the dialog');
    await me(page, '[data-open-pc]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-pc-menu]').count(), 0, 'This PC');
    await me(page, '[data-who-switch]');
    await page.waitForSelector('[data-who="alex"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-who="alex"]').count(), 0, 'name picker');
    // The PIN lock can't be closed with Esc.
    await me(page, '[data-lock]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('input[name="pin"]').count(), 1);
  },
  '#9 restore shows what changes, saves a copy of the board first and keeps the backup status': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', backup: '1' });
    await me(page, '[data-tab="settings"]');
    await page.click('[data-restore="board-2026-12-01.json"]');
    const counts = await page.textContent('[data-restore-counts]');
    assert.match(counts, /backup holds 1 machine task, 0 Task List items, 2 people, 0 comments/);
    // Clarity round 2 (C2B3): 12 machine tasks (was 11): the sample data has one more running job, m5, on track.
    assert.match(counts, /board now holds 12 machine tasks, 3 Task List items, 5 people, 1 comment/);
    assert.match(await page.textContent('[data-restore-confirm]'), /1 Dec 2026.*[\s\S]*copy of the board as it is now is saved first/);
    await shot(page, 'restore-confirm');
    await page.click('[data-confirm-import]');
    await page.waitForSelector('[data-restored]', { timeout: 10000 });
    const copies = await page.evaluate(() => [...window.__fake.files.keys()].filter((k) => /^backups\/before-restore-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(k)));
    assert.equal(copies.length, 1);
    const saved = JSON.parse(await page.evaluate((k) => window.__fake.fs.readText(k), copies[0]));
    // Clarity round 2 (C2B3): 15 (was 14): the sample data has one more running job, m5, on track.
    assert.equal(saved.tasks.length, 15, 'the board as it was');
    await page.waitForSelector('[data-restore*="before-restore"]');
    await openMe(page); // Redesign: the backup status is at the top of the "<name> ▾" menu
    assert.doesNotMatch(await page.textContent('[data-menu="me"] [data-backup]'), /First backup/);
    assert.match(await page.textContent('[data-menu="me"] [data-backup]'), /Backup today/);
  },
  '#10 labels: queue counts, Assigned on machine cards, "1 to do", "You:" switch': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal((await page.textContent('[data-col="Atos C"] [data-counts]')).trim(), '1 running · 1 paused · 1 waiting');
    // Clarity round 2 (C2B3): 2 running (was 1): the sample data's on-track job m5 runs on the CMM beside m1.
    assert.equal((await page.textContent('[data-col="CMM"] [data-counts]')).trim(), '2 running · 3 waiting');
    assert.match(await page.textContent('[data-me-menu]'), /You: Lead/);
    // Redesign: when it was assigned, and the Assigned drop-down, are in the card panel.
    await details(page, 'q1');
    assert.match(await page.textContent('[data-dialog="card"] [data-assigned-date]'), /2 Dec by Lead/);
    const names = await page.$$eval('[data-dialog="card"] select[data-assign] option', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(names, ['No one', 'Alex', 'Jordan', 'Lead', 'Priya', 'Sam'], 'r2 #28, 1.5.0: "No one" ("Unassigned" now means no machine yet)');
    await page.click('[data-close-card]');
    await me(page, '[data-tab="people"]');
    // Clarity round 2 (C2B3): Sam runs the sample data's on-track job m5 too, so 2 (was '1 to do').
    assert.match(await page.textContent('[data-person="sam"] [data-open-count]'), /^2 to do$/);
    assert.match(await page.textContent('[data-person="alex"] [data-open-count]'), /^4 to do$/);
  },
  // r2 #12 (changed): the typed item used to stay open after the reset, so the next person could save it
  // under their own name. Now it is put away, and comes back (then saved) only when the same person picks their name.
  '#13 r2 #12 after the name resets, a typed Task List item is put away until the same person picks their name, then saved': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add-own]');
    assert.equal((await page.textContent('[data-item-for]')).trim(), 'Alex (you)');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Clean the probe rack');
    await page.clock.fastForward('11:00'); // more than 10 minutes without use: the name is forgotten
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
    assert.match(await page.textContent('[data-who-switch]'), /Who are you\?/);
    assert.match(await page.textContent('[data-toast]'), /name was cleared and what was open was closed/);
    await page.click('[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-dialog="item"]');
    assert.equal(await page.inputValue('[data-dialog="item"] input[name="title"]'), 'Clean the probe rack', 'what Alex typed is back for Alex');
    assert.equal(await page.locator('[data-toast]').count(), 0);
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
    await page.waitForSelector('[data-my] >> text=Clean the probe rack');
  },
  '#32 with no name chosen, the panel offers "Choose who you are" and returns to the card with the draft': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: '' });
    await wholeBoard(page);
    await page.click('[data-row="l3"] .card-open');
    await page.waitForSelector('[data-dialog="card"] [data-choose-who]');
    await shot(page, 'panel-choose-who');
    await page.click('[data-choose-who]');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-dialog="card"] textarea[name="comment"]');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'I can take this.');
    await page.click('[data-add-comment]');
    await page.waitForSelector('[data-dialog="card"] .comment >> text=I can take this.');
    const comments = await page.evaluate(async () => {
      const s = window.__fake;
      return (await s.count('comments'));
    });
    assert.equal(comments, 2);
  },

  // ---- Redesign: the card panel is a drawer on the right ----
  'drawer: on the right, status with time left and parts, Mark complete / Pause, fields changed in place, "?" hints, ⋯ menu': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q1"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    const box = await page.$eval('[data-dialog="card"]', (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
    const vw = await page.evaluate(() => [innerWidth, innerHeight]);
    assert.ok(Math.abs(box.right - vw[0]) < 1 && box.top === 0 && Math.abs(box.bottom - vw[1]) < 1, `a drawer on the right: ${JSON.stringify(box)}`);
    assert.ok(box.right - box.left <= 541, 'about 540 px wide');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'card-title', 'the title has the focus');
    assert.equal((await page.textContent('[data-panel-where]')).trim(), 'Atos Q · running now');
    assert.match(await page.textContent('[data-status-block]'), /Running since 8:30 am/);
    assert.match(await page.textContent('[data-status-block]'), /over by 1 h 48 min/);
    assert.equal(await page.locator('[data-status-block] [data-progress-edit] [data-parts-plus]').count(), 1);
    assert.equal(await page.$eval('[data-detail-complete]', (e) => getComputedStyle(e).backgroundColor), 'rgb(27, 33, 48)', 'near-black primary');
    // "?" instead of a line of text: the hint shows on hover or keyboard focus.
    assert.equal(await page.isVisible('[data-needed-hint] .tip'), false);
    await page.focus('[data-needed-hint]');
    assert.equal(await page.isVisible('[data-needed-hint] .tip'), true);
    assert.match(await page.getAttribute('[data-needed-hint]', 'aria-label'), /At risk/);
    await shot(page, 'redesign-drawer');
    // Fields change in place: Requested by (Enter saves), Assigned to, Urgent.
    await page.fill('[data-dialog="card"] input[name="requestedBy"]', 'Engineering');
    await page.press('[data-dialog="card"] input[name="requestedBy"]', 'Enter');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')).requestedBy === 'Engineering');
    await page.selectOption('[data-dialog="card"] select[data-assign]', 'sam');
    await page.waitForFunction(() => document.querySelector('[data-dialog="card"] [data-assignee-text]').textContent.trim() === 'Sam');
    await page.click('[data-panel-urgent]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')).urgent === true);
    assert.equal(await page.getAttribute('[data-panel-urgent]', 'aria-checked'), 'true');
    // Description: click to write it.
    await page.click('[data-dialog="card"] [data-edit-desc]');
    await page.fill('[data-dialog="card"] textarea[name="description"]', 'Bores first.');
    await page.click('[data-save-desc]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')).description === 'Bores first.');
    // Pause, then the button says Resume.
    await page.click('[data-detail-status="paused"]');
    await page.waitForSelector('[data-detail-status="in_progress"]');
    assert.equal((await doc(page, 'tasks/q1')).status, 'paused');
    // ⋯: Delete… asks inside the panel; Esc cancels just that and the focus goes back to ⋯.
    await panel(page, '[data-panel-delete]');
    await page.waitForSelector('[data-dialog="card"] [data-delete-confirm]');
    assert.match(await page.textContent('[data-delete-confirm]'), /Delete this task\?/);
    assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('[role="alertdialog"]'))), true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-delete-confirm]', { state: 'detached' });
    assert.equal(await page.locator('[data-dialog="card"]').count(), 1);
    assert.equal(await page.evaluate(() => 'panelMenu' in document.activeElement.dataset), true);
    assert.ok(await doc(page, 'tasks/q1'), 'nothing deleted');
    // Esc closes the drawer and gives the focus back to the card.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement.closest('[data-task]')?.dataset.task), 'q1');
  },
  'drawer (1.4.0): a team member has the lead\'s Status / Assigned to / Machine controls and who things are saved as; Delete only on cards they added': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="q1"] [data-open-details]');
    await page.waitForSelector('[data-dialog="card"]');
    for (const sel of ['[data-status]', '[data-assign]', '[data-machine]']) assert.equal(await page.locator(`[data-dialog="card"] select${sel}`).count(), 1, sel);
    assert.equal((await page.textContent('[data-dialog="card"] [data-assignee-text]')).trim(), 'Alex');
    // Clarity round 1 (B9): said once, in the drawer's sticky header (was also "Recorded as Alex" beside the parts).
    assert.match(await page.textContent('[data-dialog="card"] .dh [data-panel-who]'), /Using this PC: Alex/);
    assert.equal(await page.locator('[data-dialog="card"] [data-as-who]').count(), 0);
    assert.equal(await page.locator('[data-dialog="card"] [data-detail-complete]').count(), 1);
    await page.click('[data-close-card]');
    // Someone else's job, added by the lead: Alex can run it (Start, Mark urgent) but not delete it.
    await page.click('[data-team-view="board"]');
    await page.click('[data-board] [data-task="m1"] .card-open');
    await page.waitForSelector('[data-dialog="card"]');
    assert.equal(await page.locator('[data-dialog="card"] [data-detail-complete]').count(), 1);
    await page.click('[data-dialog="card"] [data-panel-menu]');
    assert.equal(await page.locator('[data-menu="panel"] [data-panel-menu-urgent]').count(), 1);
    assert.equal(await page.locator('[data-menu="panel"] [data-panel-delete]').count(), 0, 'Delete is the lead\'s, or whoever added it');
  },
};
