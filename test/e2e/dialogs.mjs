import { me } from './menus.mjs';
// 1.6.1: windows don't close (and lose what was typed) when a press inside ends outside, or on a click beside them
// while something is typed; × and Esc keep Add task's entries for next time, Cancel throws them away.
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
async function dragOut(page, fromSel) {
  const r = await page.locator(fromSel).boundingBox();
  await page.mouse.move(r.x + 10, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 8 }); // out over the dark backdrop, at the window's edge
  await page.mouse.up();
}

export const tests = {
  'selecting text in Add task and letting go outside the window keeps it open': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    // Nothing typed yet, so only the press-and-release rule can keep it open (and it says nothing about unsaved work).
    await dragOut(page, '#add-title');
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1, 'a press inside that ends outside is not a click outside');
    assert.equal(await page.locator('[data-keep-open]').count(), 0);
    await dragOut(page, '[data-dialog="add"] [data-est-box]');
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1);
    await page.fill('input[name="job"]', '2238');
    await dragOut(page, 'input[name="job"]');
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1, 'still open');
    assert.equal(await page.inputValue('input[name="job"]'), '2238');
  },
  'a click beside Add task with something typed keeps it open and says how to close': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.fill('input[name="qty"]', '4');
    await page.mouse.click(5, 5);
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1);
    assert.match(await text(page, '[data-keep-open]'), /isn't saved yet, so the form stayed open/);
    // An empty form still closes with a click beside it.
    await page.click('[data-cancel-add]');
    await page.click('[data-add]');
    await page.mouse.click(5, 5);
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
  },
  'Esc or × keeps what was typed for next time; Cancel throws it away': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '6');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    await page.click('[data-add]');
    assert.match(await text(page, '[data-add-restored]'), /What you typed before is back/);
    assert.equal(await page.inputValue('input[name="job"]'), '2238');
    assert.equal(await page.inputValue('input[name="qty"]'), '6');
    await page.click('[data-close-add]');
    await page.click('[data-add]');
    assert.equal(await page.inputValue('input[name="qty"]'), '6', '× keeps it too');
    await page.click('[data-cancel-add]');
    await page.click('[data-add]');
    assert.equal(await page.inputValue('input[name="job"]'), '', 'Cancel threw it away');
    assert.equal(await page.locator('[data-add-restored]').count(), 0);
  },
  'the job editor and the card panel stay open when a press inside ends outside': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-edit-job]');
    await page.fill('input[name="partName"]', 'Gear rev B');
    await dragOut(page, 'input[name="partName"]');
    assert.equal(await page.locator('[data-dialog="job"]').count(), 1);
    await page.mouse.click(5, 5);
    assert.equal(await page.locator('[data-dialog="job"]').count(), 1, 'changed: a click beside it keeps it open');
    assert.match(await text(page, '[data-dialog="job"] [data-keep-open]'), /aren't saved yet/);
    await page.keyboard.press('Escape');
    await page.click('[data-tab="board"]');
    await page.click('[data-task="q1"] [data-open-card]');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Half way');
    await dragOut(page, '[data-dialog="card"] textarea[name="comment"]');
    assert.equal(await page.locator('[data-dialog="card"]').count(), 1);
  },
};
