import { item as itemMenu } from './menus.mjs';
// Task List, card details (dates, description, comments, repeat) and the team member's own items.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);

export const tests = {
  'admin Task List: grouped by person, overdue tagged, add an item for someone': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    assert.equal(await page.locator('[data-tl-group="alex"] [data-item]').count(), 2);
    assert.equal(await page.locator('[data-tl-group="open"] [data-item="l3"]').count(), 1);
    assert.equal(await page.locator('[data-item="l1"] [data-due-tag="overdue"]').count(), 1);
    assert.equal(await page.locator('[data-item="l2"] [data-due-tag="today"]').count(), 1);
    assert.match(await page.textContent('[data-item="l1"] [data-repeat]'), /every 90 days/);
    await shot(page, 'admin-tasklist');
    await page.click('[data-add]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Check granite plate');
    await page.fill('[data-dialog="item"] textarea[name="description"]', 'Flatness check with the autocollimator.');
    await page.fill('[data-dialog="item"] input[name="dueDate"]', '2026-12-15');
    await page.selectOption('[data-dialog="item"] select[name="assignee"]', 'sam');
    await page.check('[data-dialog="item"] input[name="repeatOn"]');
    await page.fill('[data-dialog="item"] input[name="every"]', '6');
    await page.selectOption('[data-dialog="item"] select[name="unit"]', 'months');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-tl-group="sam"] [data-item]');
    assert.match(await page.textContent('[data-tl-group="sam"]'), /Check granite plate[\s\S]*every 6 months/);
  },
  'card detail: description, due date, comments and the assigned date': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l1"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await page.textContent('[data-assigned-date]'), /20 Nov by Lead/);
    assert.match(await page.textContent('[data-desc]'), /100 mm block set/);
    assert.match(await page.textContent('[data-comment="k1"]'), /Last one was done in August/);
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Booked for Friday.');
    await page.click('[data-add-comment]');
    await page.waitForSelector('[data-dialog="card"] .comment >> text=Booked for Friday.');
    // The due date is saved when you leave the field (or press Enter), not on every change.
    await page.fill('[data-dialog="card"] input[name="dueDate"]', '2026-12-05');
    await page.press('[data-dialog="card"] input[name="dueDate"]', 'Enter');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/l1')).dueDate === '2026-12-05');
    await page.waitForSelector('.activity >> text=changed the due date');
    await shot(page, 'card-detail');
  },
  'machine tasks open the same detail panel and take comments': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="m2"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Customer wants this by Thursday.');
    await page.click('[data-add-comment]');
    // Redesign: the comment count is in the panel's Comments heading (board rows stay one line).
    await page.waitForSelector('[data-dialog="card"] [data-panel-comment-count]');
    assert.equal((await page.textContent('[data-dialog="card"] [data-panel-comment-count]')).trim(), '1');
    await page.click('[data-close-card]');
    await page.click('[data-task="m2"] [data-open-card]');
    assert.match(await page.textContent('[data-dialog="card"] .comment'), /Customer wants this by Thursday\./);
  },
  'two people edit a description at once: both versions are kept to choose from': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l1"] [data-open-card]');
    await page.click('[data-edit-desc]');
    const rev = (await doc(page, 'tasks/l1')).descriptionRev ?? null;
    await page.evaluate((base) => window.__fake.write('update', 'tasks/l1', { description: 'Alex: use block set B instead.', descBase: base, descriptionBy: 'alex' }), rev);
    await page.waitForSelector('[data-changed-underneath]', { timeout: 10000 });
    await page.fill('[data-dialog="card"] textarea[name="description"]', 'Lead: use block set A.');
    await page.click('[data-save-desc]');
    await page.waitForSelector('[data-desc-conflict]', { timeout: 10000 });
    await shot(page, 'card-conflict');
    assert.match(await page.textContent('[data-desc-conflict]'), /block set B[\s\S]*block set A|block set A[\s\S]*block set B/);
    await page.click('[data-keep-other]');
    await page.waitForFunction(async () => ((await window.__fake.doc('tasks/l1')).descriptionConflicts || []).length === 0);
    assert.equal(await page.locator('[data-desc-conflict]').count(), 0);
  },
  'team member: due date set by the admin is read-only; their own item they can change': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    // Redesign: below the running job, Needs attention lists the overdue and due-today items first.
    const mine = await page.$$eval('[data-my-section="attention"] [data-my]', (els) => els.map((e) => e.dataset.my));
    assert.deepEqual(mine.slice(0, 2), ['l1', 'l2'], 'overdue and due-today first');
    await shot(page, 'team-tasklist');
    await page.click('[data-my="l1"] [data-open-card]');
    assert.equal(await page.locator('[data-dialog="card"] input[name="dueDate"]').count(), 0);
    assert.match(await page.textContent('[data-due-readonly]'), /1 Dec/);
    assert.equal(await page.locator('[data-stop-repeat]').count(), 0);
    await page.click('[data-close-card]');
    await page.click('[data-my="l2"] [data-open-card]');
    assert.equal(await page.locator('[data-dialog="card"] input[name="dueDate"]').count(), 1);
  },
  'team member adds an item for themselves; finishing a repeating item creates the next one': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add-own]');
    assert.equal(await page.locator('[data-dialog="item"] select[name="assignee"]').count(), 0);
    await page.fill('[data-dialog="item"] input[name="title"]', 'Clean the probe rack');
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-my] >> text=Clean the probe rack');
    await page.click('[data-my="l1"] [data-complete]');
    await page.waitForFunction(async () => Boolean(await window.__fake.doc('tasks/l1-r2')), null, { timeout: 10000 });
    const next = await doc(page, 'tasks/l1-r2');
    assert.equal(next.dueDate, '2027-03-02');
    assert.equal(next.assignee, 'alex');
  },
  'the "New" chip shows on a card someone else commented on': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    // Clarity round 1 (B8): only news from the last two days is New, and the sample comment on l1 is from 21 Nov: add a fresh one.
    await page.evaluate(() => window.__fake.write('set', 'comments/kfresh', { taskId: 'l1', by: 'lead', at: '2026-12-02T09:00:00Z', text: 'Booked for Friday', editedAt: null }));
    await page.waitForSelector('[data-my="l1"] [data-unread]', { timeout: 10000 });
    assert.equal(await page.locator('[data-my="l1"] [data-unread]').count(), 1, 'never opened, assigned and commented on by the lead');
    assert.equal((await page.textContent('[data-my="l1"] [data-unread]')).trim(), 'New');
    assert.equal(await page.locator('[data-my="l2"] [data-unread]').count(), 0, 'an item Alex added for themselves has no New chip');
    await page.click('[data-my="l1"] [data-open-card]');
    await page.click('[data-close-card]');
    await page.waitForFunction(() => !document.querySelector('[data-my="l1"] [data-unread]'), null, { timeout: 10000 });
  },
  'Task List items have a job number: blank means 0000, a new number asks for the part name and a confirm': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    assert.match(await page.textContent('[data-item="l1"] [data-item-job]'), /0000 · General \/ odd jobs/);
    await page.click('[data-add]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Odd job');
    // r2 #1: the box starts empty (blank = 0000), so typing into it never makes "00002238".
    assert.equal(await page.inputValue('[data-dialog="item"] input[name="jobNumber"]'), '');
    assert.equal(await page.getAttribute('[data-dialog="item"] input[name="jobNumber"]', 'placeholder'), '0000 = odd jobs');
    await page.click('[data-submit-item]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-item]')].some((e) => /Odd job/.test(e.textContent) && /0000/.test(e.textContent)));
    await page.click('[data-add]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'FAI report');
    await page.fill('[data-dialog="item"] input[name="jobNumber"]', '2238');
    assert.match(await page.textContent('[data-job-hint]'), /Gear/);
    await page.fill('[data-dialog="item"] input[name="jobNumber"]', '9911');
    await page.click('[data-submit-item]');
    assert.match(await page.textContent('[data-form-error]'), /part name/);
    await page.fill('[data-dialog="item"] input[name="newJobPart"]', 'Cover');
    await shot(page, 'item-new-job');
    await page.click('[data-submit-item]');
    // r2 #26: a new job goes into the shared Job library only after an explicit confirm.
    await page.waitForSelector('[data-new-job-confirm]');
    assert.equal(await page.evaluate(() => window.__fake.doc('jobs/9911')), null, 'nothing saved before the confirm');
    await page.click('[data-confirm-new-job]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-item]')].some((e) => /9911 · Cover/.test(e.textContent)));
    // Change it from the panel.
    await itemMenu(page, 'l3', '[data-open-details]'); // pass 2: in the row's "⋯" menu
    await page.click('[data-change-job]');
    await page.fill('[data-job-edit] input[name="jobNumber"]', '3071');
    await page.click('[data-save-job]');
    await page.waitForFunction(() => /3071 · Housing/.test(document.querySelector('[data-job]')?.textContent || ''));
  },
};
