import { me, openCard, openCol, labSetup, myTasks, wholeBoard } from './menus.mjs';
// Usability pass 1 (1.4.0): things that worked but couldn't be found or figured out by looking.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
async function until(fn, ok, tries = 50) {
  let v;
  for (let i = 0; i < tries; i++) { v = await fn(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  return v;
}

export const tests = {
  '#1 the admin lock screen says why it locked, offers Team or TV, and says what to do about a forgotten PIN': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.clock.fastForward('31:00');
    await page.waitForSelector('input[name="pin"]');
    assert.match(await text(page, '[data-pin-message]'), /Locked after 30 minutes without use/);
    assert.match(await text(page, '.switch-role'), /Not the lab lead\? Use this PC as Team or TV instead/);
    assert.match(await text(page, '[data-forgot-pin]'), /Forgot the PIN\?/);
    await shot(page, 'ux1-locked');
    await page.click('[data-switch-role]');
    await page.waitForSelector('[data-role="team"]');
  },
  '#1 switching a team PC to Admin asks for the PIN once': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
    await page.click('[data-change-role]');
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('[data-role="admin"]');
    await page.click('[data-role="admin"]');
    await page.waitForSelector('[data-ready]');
    await page.waitForSelector('[data-who], [data-tab]');
    assert.equal(await page.locator('input[name="pin"]').count(), 0, 'not asked again');
  },
  '#2 a technician takes an unassigned job from its panel; an empty My tasks points at the unassigned work': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: 'priya' });
    await page.evaluate(() => window.__fake.write('update', 'tasks/m1', { assignee: null }));
    await page.waitForSelector('[data-empty-mine]', { timeout: 10000 });
    assert.match(await text(page, '[data-empty-mine]'), /Nothing assigned to you right now\. \d+ jobs are waiting with nobody assigned\. See the whole board and tap one to take it\./);
    await shot(page, 'ux1-empty-mine');
    await page.click('[data-see-unassigned]');
    await page.click('[data-board] [data-task="q2"] [data-open-card]');
    await page.waitForSelector('[data-take]');
    assert.equal(await text(page, '[data-take]'), 'Take this job');
    await shot(page, 'ux1-take');
    await page.click('[data-take]');
    assert.equal(await until(() => doc(page, 'tasks/q2').then((d) => d.assignee), (v) => v === 'priya'), 'priya');
    await page.waitForSelector('[data-dialog="card"] [data-detail-status="in_progress"]');
  },
  '#3 choosing TV turns on Start with Windows, and says so': async ({ open, assert }) => {
    const page = await open({ role: 'none' });
    await page.waitForSelector('[data-role="tv"]');
    assert.match(await text(page, '[data-role="tv"]'), /starts with Windows/);
    await page.click('[data-role="tv"]');
    await page.waitForSelector('.tv');
    assert.equal(await page.evaluate(() => window.__fake.config().startWithWindows), true);
  },
  '#4 leaving the Calendar with unsaved weekly hours asks Save / Discard / Keep editing': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="calendar"]');
    await labSetup(page);
    await page.fill('input[name="end1"]', '18:00');
    await page.click('[data-close-lab-setup]');
    assert.equal(await text(page, '[data-hours-unsaved]'), 'unsaved', 'the drawer button says so');
    await page.click('[data-tab="board"]');
    await page.waitForSelector('[data-ask-save-week]');
    assert.equal(await page.locator('[data-tab="calendar"][aria-pressed="true"]').count(), 1, 'still on the Calendar');
    await shot(page, 'ux1-ask-save-hours');
    await page.click('[data-ask-keep]');
    await page.waitForSelector('[data-ask-save-week]', { state: 'detached' });
    assert.equal(await page.inputValue('input[name="end1"]'), '18:00', 'the change is still there');
    await page.click('[data-close-lab-setup]');
    await page.click('[data-tab="board"]');
    await page.click('[data-ask-save]');
    await page.waitForSelector('[data-tab="board"][aria-pressed="true"]');
    const hours = await until(() => doc(page, 'settings/hours'), (h) => h && h.week && h.week['1'] && h.week['1'].end === '18:00');
    assert.equal(hours.week['1'].end, '18:00');
  },
  '#5 Move up stops below urgent jobs and the menu says why; Move to top says "below urgent"': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openCard(page, 'q3');
    assert.equal(await page.getAttribute('[data-menu="card:q3"] [data-up]', 'disabled') !== null || await page.getAttribute('[data-menu="card:q3"] [data-up]', 'aria-disabled') === 'true', true);
    assert.match(await text(page, '[data-menu="card:q3"]'), /Urgent jobs stay first\. Mark this urgent to put it ahead of them\./);
    assert.match(await text(page, '[data-menu="card:q3"] [data-move-top]'), /Move to top \(below urgent\)/);
  },
  '#6 a machine task\'s parts, reason and estimate can be corrected in its panel': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q3"] [data-open-card]');
    assert.match(await text(page, '[data-work-text]'), /^4 parts · est\./);
    await page.click('[data-change-work]');
    await page.fill('input[name="workParts"]', '40');
    await page.fill('input[name="workEst"]', '90');
    await shot(page, 'ux1-work-edit');
    await page.click('[data-save-work]');
    await page.selectOption('[data-card-reason]', 'Re-check'); // its own row since 1.13.0
    const d = await until(() => doc(page, 'tasks/q3'), (x) => x.parts === 40 && x.estimateOverrideMin === 90 && x.reason === 'Re-check');
    assert.deepEqual([d.parts, d.reason, d.estimateOverrideMin], [40, 'Re-check', 90]);
    await page.waitForFunction(() => /^40 parts · est\. 1 h 30 min \(set by hand\)/.test(document.querySelector('[data-work-text]')?.textContent.trim()));
  },
  '#7 ticking a Task List item done shows Undo': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l3"] [data-item-complete]');
    await page.waitForSelector('[data-undo-toast]');
    assert.match(await text(page, '[data-undo-toast]'), /Order new styli marked complete/);
    assert.equal(await page.locator('[data-undo-toast] [data-show-done]').count(), 0, 'no "Done today" (that is on the board)');
    await page.click('[data-undo-complete]');
    assert.equal(await until(() => doc(page, 'tasks/l3').then((x) => x.status), (s) => s !== 'done'), 'waiting');
  },
  '#8 on a team PC, changing the data folder asks for the admin PIN': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
    assert.match(await text(page, '[data-change-folder]'), /needs the admin PIN/);
    await page.click('[data-change-folder]');
    await page.waitForSelector('input[name="pin"]');
    assert.match(await text(page, '[data-pin-message]'), /Changing the data folder needs the admin PIN/);
    await page.click('text=Cancel');
    await page.waitForSelector('[data-my-tasks]');
  },
  '#11 a team PC with no name picked says "This PC" beside its icon': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    assert.match(await text(page, '[data-open-pc]'), /This PC/);
  },
};
