import { details, me, panel, wholeBoard, item as itemMenu, showDone, moreDetails } from './menus.mjs';
// Round-2 review fixes around jobs and dialogs: jobs first used on the Task List, the job number box,
// "Did you mean …?", the new-job confirm, 0000 off the machines, the Job library, credit for work the
// lead marks done, Add task due date/description, the detail panel, comment delete, "Unassigned" and
// "To do", and the name dialogs.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const item = '[data-dialog="item"]';
async function addItem(page, { title, job = null, part = null }) {
  await page.click('[data-add]');
  await page.fill(`${item} input[name="title"]`, title);
  if (job !== null) await page.fill(`${item} input[name="jobNumber"]`, job);
  if (part !== null) await page.fill(`${item} input[name="newJobPart"]`, part);
}
const itemId = (page, title) => page.evaluate(async (t) => {
  const els = [...document.querySelectorAll('[data-item]')].filter((e) => e.textContent.includes(t));
  return els.length ? els[0].dataset.item : null;
}, title);

export const tests = {
  'r2 #0: a job first added from the Task List has no cavities until the first Add task asks for them': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await addItem(page, { title: 'Gauge study for new cover', job: '5550', part: 'Cover' });
    await page.click('[data-submit-item]');
    await page.click('[data-confirm-new-job]');
    await page.waitForSelector(`${item}`, { state: 'detached' });
    const job = await doc(page, 'jobs/5550');
    assert.equal(job.cavities, null, 'not guessed as 1');
    assert.equal(job.partsPerShot, null);
    await me(page, '[data-tab="jobs"]');
    assert.equal((await page.textContent('[data-job="5550"] [data-cavities]')).trim(), 'cavities not set');
    assert.equal((await page.textContent('[data-job="2238"] [data-cavities]')).trim(), '4 cavities · 4 parts per shot');
    // Add task for it: the missing-time box also asks for cavities, and shots wait for them.
    await page.click('[data-tab="board"]');
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '5550');
    await page.fill('input[name="qty"]', '10');
    await page.click('[data-unit="shots"]');
    await page.waitForSelector('[data-missing] input[name="cavities"]');
    assert.equal((await page.textContent('[data-parts-line]')).trim(), '', 'no "10 shots = 10 parts"');
    await page.fill('[data-missing] input[name="tpp"]', '3');
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /cavities/);
    await page.fill('[data-missing] input[name="cavities"]', '2');
    assert.equal((await page.textContent('[data-parts-line]')).trim(), '= 20 parts');
    await shot(page, 'r2-addtask-tasklist-job');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const saved = await doc(page, 'jobs/5550');
    assert.equal(saved.cavities, 2);
    assert.equal(saved.partsPerShot, 2);
    assert.deepEqual(saved.atos, { minPerPart: 3 });
  },
  'r2 #1 #26: blank job is 0000, "Did you mean 2238 · Gear?" for zeros and slips, a new job needs a confirm': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await addItem(page, { title: 'Sweep the bench' });
    assert.match(await page.textContent('[data-job-hint]'), /General \/ odd jobs/);
    await page.click('[data-submit-item]');
    await page.waitForSelector(item, { state: 'detached' });
    const blank = await itemId(page, 'Sweep the bench');
    assert.equal((await doc(page, `tasks/${blank}`)).jobNumber, '0000');
    // Leading zeros: asks "Did you mean …?" instead of offering a new job.
    await addItem(page, { title: 'Gear report', job: '00002238' });
    await page.waitForSelector('[data-did-you-mean]');
    assert.match(await page.textContent('[data-did-you-mean]'), /Did you mean 2238 · Gear\?/);
    assert.equal(await page.locator(`${item} input[name="newJobPart"]`).count(), 0, 'no part-name box for a near match');
    await shot(page, 'r2-did-you-mean');
    await page.click('[data-use-job="2238"]');
    assert.equal(await page.inputValue(`${item} input[name="jobNumber"]`), '2238');
    assert.match(await page.textContent('[data-job-hint]'), /Gear/);
    await page.click('[data-submit-item]');
    await page.waitForSelector(item, { state: 'detached' });
    assert.equal((await doc(page, `tasks/${await itemId(page, 'Gear report')}`)).jobNumber, '2238');
    assert.equal(await doc(page, 'jobs/00002238'), null);
    // "No, it's a different job" still lets a leading-zero number be a job of its own, after the confirm.
    await addItem(page, { title: 'Zero job', job: '02238' });
    await page.click('[data-not-same]');
    await page.fill(`${item} input[name="newJobPart"]`, 'Old gear');
    await page.click('[data-submit-item]');
    await page.click('[data-confirm-new-job]');
    await page.waitForSelector(item, { state: 'detached' });
    assert.equal((await doc(page, 'jobs/02238')).partName, 'Old gear');
    // A slip (2283 for 2238) offers the known job next to the new-job box, and Go back saves nothing.
    await addItem(page, { title: 'Check clamps', job: '2283', part: 'Gear' });
    assert.match(await page.textContent('[data-did-you-mean]'), /2238 · Gear/);
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-new-job-confirm]');
    assert.match(await page.textContent('[data-new-job-confirm]'), /Add job 2283 · Gear to the Job library for everyone\?/);
    await page.click('[data-cancel-new-job]');
    assert.equal(await page.locator('[data-new-job-confirm]').count(), 0);
    assert.equal(await doc(page, 'jobs/2283'), null, 'nothing added');
    await page.click(`${item} [data-use-job="2238"]`);
    await page.click('[data-submit-item]');
    await page.waitForSelector(item, { state: 'detached' });
    assert.equal(await doc(page, 'jobs/2283'), null);
  },
  'r2 #26: a team member is asked before a typed job is added to the Job library; letters are allowed': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add-own]');
    await page.fill(`${item} input[name="title"]`, 'Check fixture clamps');
    await page.fill(`${item} input[name="jobNumber"]`, 'abc');
    await page.fill(`${item} input[name="newJobPart"]`, 'Gear');
    assert.match(await page.textContent('[data-did-you-mean]'), /2238 · Gear/, 'same part name as a known job');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-new-job-confirm]');
    assert.equal(await doc(page, 'jobs/abc'), null);
    await page.click('[data-confirm-new-job]');
    await page.waitForSelector(item, { state: 'detached' });
    assert.equal((await doc(page, 'jobs/abc')).partName, 'Gear');
  },
  'r2 #1: Details > Job > Change starts empty for 0000 and asks before adding a new job': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await itemMenu(page, 'l3', '[data-open-details]'); // pass 2: in the row's "⋯" menu
    await page.click('[data-change-job]');
    const box = '[data-job-edit] input[name="jobNumber"]';
    assert.equal(await page.inputValue(box), '');
    assert.equal(await page.getAttribute(box, 'placeholder'), '0000 = odd jobs');
    await page.click(box);
    await page.keyboard.type('00002238');
    assert.match(await page.textContent('[data-job-edit] [data-did-you-mean]'), /Did you mean 2238 · Gear\?/);
    assert.equal(await page.isDisabled('[data-job-edit] [data-save-job]'), true);
    await page.fill(box, '7781');
    await page.fill('[data-job-edit] input[name="newJobPart"]', 'Lid');
    await page.click('[data-job-edit] [data-save-job]');
    await page.waitForSelector('[data-job-edit] [data-new-job-confirm]');
    assert.equal(await doc(page, 'jobs/7781'), null);
    await page.click('[data-confirm-new-job]');
    await page.waitForFunction(() => /7781 · Lid/.test(document.querySelector('[data-job]')?.textContent || ''));
    assert.equal((await doc(page, 'tasks/l3')).jobNumber, '7781');
  },
  'r2 #7 #30: 0000 can\'t go on a machine; the Job library shows it as built-in, with the empty hint in a new lab': async ({ open, shot, assert }) => {
    let page = await open({ role: 'admin' });
    const before = await page.evaluate(() => window.__fake.count('tasks'));
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '0000');
    await page.fill('input[name="qty"]', '4');
    await page.waitForSelector('[data-general-job]');
    assert.equal(await page.locator('[data-missing], [data-new-job]').count(), 0, 'no "has no Atos time yet" box');
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /Use a real job number for machine work \(0000 is for Task List items\)\./);
    assert.equal(await page.evaluate(() => window.__fake.count('tasks')), before);
    // A new lab: only 0000, shown as built-in with no red, and the "No jobs yet" hint.
    page = await open({ role: 'admin', seed: 'empty', person: 'lead' });
    await me(page, '[data-tab="jobs"]');
    await page.waitForSelector('[data-job="0000"][data-builtin]');
    assert.match(await page.textContent('[data-no-jobs]'), /No jobs yet/);
    assert.match(await page.textContent('[data-job="0000"]'), /Built-in: for Task List items and odd jobs/);
    assert.equal(await page.locator('[data-job="0000"] .not-set, [data-job="0000"] [data-group]').count(), 0);
    assert.doesNotMatch(await page.textContent('[data-job="0000"]'), /cavities|not set/);
    await shot(page, 'r2-joblib-new-lab');
    await page.click('[data-job="0000"] [data-edit-job]');
    assert.equal(await page.locator('[data-dialog="job"] input[name="cavities"]').count(), 0, 'only the name');
    await page.fill('[data-dialog="job"] input[name="partName"]', 'Odd jobs');
    await page.click('[data-save-job]');
    await page.waitForFunction(async () => (await window.__fake.doc('jobs/0000')).partName === 'Odd jobs');
  },
  'r2 #26: a job nothing uses can be deleted from the Job library': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await addItem(page, { title: 'Typo job', job: '9191', part: 'Lid' });
    await page.click('[data-submit-item]');
    await page.click('[data-confirm-new-job]');
    await page.waitForSelector(item, { state: 'detached' });
    await me(page, '[data-tab="jobs"]');
    assert.equal(await page.locator('[data-job="9191"] [data-delete-job]').count(), 0, 'still used by the item');
    assert.equal(await page.locator('[data-job="2238"] [data-delete-job]').count(), 0);
    await page.click('[data-tab="tasklist"]');
    const id = await itemId(page, 'Typo job');
    await itemMenu(page, id, '[data-open-details]'); // pass 2: in the row's "⋯" menu
    await panel(page, '[data-delete-item]');
    await page.click('[data-confirm-delete-item]');
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="9191"] [data-delete-job]');
    assert.match(await page.textContent('[data-delete-job-confirm]'), /Delete job 9191 from the Job library\?/);
    await page.click('[data-confirm-delete-job]');
    await page.waitForSelector('[data-job="9191"]', { state: 'detached' });
    assert.equal(await doc(page, 'jobs/9191'), null);
  },
  'r2 #5: work the lead marks done is credited to the assignee, "marked done by Lead", in Done rows and History': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await details(page, 'q3'); // Redesign: the Status drop-down is in the card panel
    await page.selectOption('[data-dialog="card"] select[data-status]', 'done');
    await page.click('[data-close-card]');
    await page.waitForSelector('[data-done-task="q3"]');
    assert.match(await page.textContent('[data-done-task="q3"]'), /3071 · Housing · Alex · marked done by Lead/);
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l2"] [data-item-complete]');
    await showDone(page, 'alex'); // pass 2: the Done list is folded
    await page.waitForSelector('[data-done-item="l2"]');
    assert.match(await page.textContent('[data-done-item="l2"]'), /Write CMM capability report · Alex · marked done by Lead/);
    await shot(page, 'r2-done-credit');
    await page.click('[data-tab="history"]');
    assert.match(await page.textContent('[data-hrow="q3"] [data-done-by]'), /Alex · marked done by Lead/);
    await page.selectOption('select[name="hWho"]', 'alex');
    await page.waitForSelector('[data-hrow="q3"]');
    await page.waitForSelector('[data-hrow="l2"]');
    await page.click('[data-hrow="q3"] [data-open-history]');
    assert.match(await page.textContent('[data-history-done-by]'), /Alex · marked done by Lead/);
    const t = await doc(page, 'tasks/q3');
    assert.equal(t.doneBy, 'lead', 'who acted is still recorded');
    assert.equal(t.assignee, 'alex');
  },
  'r2 #8: Add Task List item while filtered to a person assigns it to them': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.selectOption('select[name="tlPerson"]', 'priya');
    await page.click('[data-add]');
    assert.equal(await page.inputValue(`${item} select[name="assignee"]`), 'priya');
    await page.fill(`${item} input[name="title"]`, 'Priya job');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-tl-group="priya"] [data-item] >> text=Priya job');
    await page.selectOption('select[name="tlPerson"]', 'open');
    await page.click('[data-add]');
    assert.equal(await page.inputValue(`${item} select[name="assignee"]`), '');
  },
  'r2 #10: Add task takes an optional due date and description': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '8');
    // Pass 2: the optional fields are under "More details", the description box with them (it was "Add a description").
    await moreDetails(page);
    await page.fill('[data-dialog="add"] input[name="dueDate"]', '2026-12-04');
    await page.fill('[data-dialog="add"] textarea[name="description"]', 'Customer deadline Friday.');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const id = await page.evaluate(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-task]')].pop().dataset.task);
    const t = await doc(page, `tasks/${id}`);
    assert.equal(t.dueDate, '2026-12-04');
    assert.equal(t.description, 'Customer deadline Friday.');
    // Redesign: the due date is in the card panel (rows show at most one flag).
    await details(page, id);
    assert.match(await page.textContent('[data-dialog="card"] .dd.date:has(input[name="dueDate"])'), /Fri 4 Dec/);
    assert.match(await page.textContent('[data-dialog="card"] [data-desc]'), /Customer deadline Friday\./);
  },
  'r2 #11 #28 #29: the panel shows assignee and status once, "Unassigned" and "To do"; the due box is full height': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    assert.equal((await page.textContent('[data-tl-group="open"] h2')).trim(), 'No one'); // 1.5.0
    // Clarity round 2 (C2A12): no "· 0 overdue" when nothing is overdue (was '1 to do · 0 overdue').
    assert.match(await page.textContent('[data-tl-group="open"] .col-meta'), /^1 to do$/);
    assert.equal((await page.textContent('[data-item="l3"] .chip')).trim(), 'To do');
    await itemMenu(page, 'l1', '[data-open-details]'); // pass 2: in the row's "⋯" menu
    assert.equal(await page.locator('[data-dialog="card"] [data-status-text], [data-dialog="card"] [data-assignee-text]').count(), 0, 'no repeat of the controls');
    const opts = await page.$$eval('[data-item-status] option', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(opts, ['To do', 'In progress', 'Paused', 'Done']);
    const due = await page.locator('[data-dialog="card"] input[name="dueDate"]').boundingBox();
    assert.ok(due.height >= 44, `due box ${due.height}px tall`);
    // Labels line up with their values (Job has a Change link in its row).
    const gap = await page.evaluate(() => {
      const dts = [...document.querySelectorAll('.facts dt')];
      const dt = dts.find((d) => d.textContent === 'Job');
      return Math.abs(dt.getBoundingClientRect().bottom - dt.nextElementSibling.querySelector('[data-job]').getBoundingClientRect().bottom);
    });
    assert.ok(gap <= 3, `Job label within 3 px of its value (${gap})`);
    await page.click('[data-close-card]');
    // A machine task keeps the text rows (there are no controls for them in its panel).
    await page.click('[data-tab="board"]');
    await details(page, 'q2');
    assert.equal((await page.textContent('[data-assignee-text]')).trim(), 'No one');
    assert.equal((await page.textContent('[data-status-text]')).trim(), 'Waiting');
  },
  'r2 #29: a team member sees "To do" for a Task List item in Details, as on the card': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    assert.equal((await page.textContent('[data-my="l1"] .chip')).trim(), 'To do');
    await page.click('[data-my="l1"] [data-open-details]');
    assert.match(await page.textContent('[data-dialog="card"] [data-status-block] .status-line'), /To do/);
    await page.click('[data-close-card]');
    await wholeBoard(page);
    await page.click('[data-team-tasklist] [data-row="l3"] .card-open');
    assert.equal(await page.inputValue('[data-dialog="card"] select[data-item-assign]'), '', 'Unassigned');
  },
  'r2 #15: deleting a comment asks first; Edit and Delete are apart': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await itemMenu(page, 'l1', '[data-open-details]'); // pass 2: in the row's "⋯" menu
    const e = await page.locator('[data-comment="k1"] [data-edit-comment]').boundingBox();
    const d = await page.locator('[data-comment="k1"] [data-delete-comment]').boundingBox();
    assert.ok(d.x - (e.x + e.width) >= 16, `gap ${d.x - (e.x + e.width)}px`);
    await page.click('[data-comment="k1"] [data-delete-comment]');
    assert.match(await page.textContent('[data-delete-comment-confirm]'), /Delete this comment\?/);
    await page.click('[data-cancel-delete-comment]');
    assert.ok(await doc(page, 'comments/k1'), 'Cancel keeps it');
    await page.click('[data-comment="k1"] [data-delete-comment]');
    await page.click('[data-confirm-delete-comment]');
    await page.waitForSelector('[data-comment="k1"]', { state: 'detached' });
    assert.equal(await doc(page, 'comments/k1'), null);
  },
  'r2 #16: tapping the due box on a touch screen opens the calendar; a bad date says to pick it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="l2"] [data-open-details]');
    const box = '[data-dialog="card"] input[name="dueDate"]';
    await page.evaluate((sel) => {
      window.__pickerOpened = 0;
      const input = document.querySelector(sel);
      input.showPicker = () => { window.__pickerOpened += 1; };
      input.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }));
      input.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    }, box);
    assert.equal(await page.evaluate(() => window.__pickerOpened), 1, 'touch only: mouse and keyboard still type');
    await page.fill(box, '0002-12-15');
    await page.click('#card-title');
    assert.match(await page.textContent('[data-due-error]'), /Couldn't read that date.*Pick it from the calendar\./);
  },
  'r2 #31 #32: Enter adds my name; an empty "Who are you?" says it once and names the right tab': async ({ open, assert }) => {
    let page = await open({ folder: 'none', role: 'none', seed: 'empty', pin: 'none' });
    await page.click('[data-pick-folder]');
    await page.click('[data-role="admin"]');
    await page.fill('input[name="pin"]', '2468');
    await page.fill('input[name="confirm"]', '2468');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('input[name="newName"]');
    assert.match(await page.textContent('[data-who-dialog]'), /No names yet: add yours below\./);
    await page.fill('input[name="newName"]', 'Robin');
    await page.press('input[name="newName"]', 'Enter');
    await page.waitForSelector('[data-tab="board"]');
    assert.match(await page.textContent('[data-me-menu]'), /Robin/);
    page = await open({ folder: 'none', role: 'none', seed: 'empty' });
    await page.click('[data-pick-folder]');
    await page.click('[data-role="team"]');
    await page.click('[data-who-switch]');
    const text = await page.textContent('[data-who-dialog]');
    assert.match(text, /No names yet\. The admin adds people under People & reasons; they appear here as soon as they're added\./);
    assert.doesNotMatch(text, /Nobody is on the People list|People tab|Not on the list/);
  },
};
