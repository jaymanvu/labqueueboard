import { card, openCard, panel, openItem, item as itemMenu, showDone } from './menus.mjs';
// Drag and drop (mouse and touch), the slide animation, and the new card buttons.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const ids = (page, sel, attr) => page.$$eval(sel, (els, a) => els.map((e) => e.getAttribute(a)), attr);
const col = (page, m) => ids(page, `[data-col="${m}"] [data-drag]`, 'data-drag');
// Waiting, not urgent (urgent work always stays above the rest, so tests that reorder use these).
const plain = (page, m) => page.$$eval(`[data-col="${m}"] [data-drag][data-status="waiting"]`, (els) => els.filter((e) => e.dataset.urgent !== 'true').map((e) => e.dataset.drag));
const tl = (page, who) => ids(page, `[data-tl-group="${who}"] [data-drag]`, 'data-drag');

/** Drag a card by its middle with the mouse and let go `where` ('above' or 'below') another element. */
async function mouseDrag(page, fromSel, toSel, where = 'above') {
  const a = await page.locator(fromSel).boundingBox();
  const b = await page.locator(toSel).boundingBox();
  const x0 = a.x + a.width / 2; const y0 = a.y + 14;
  const x1 = b.x + b.width / 2; const y1 = where === 'above' ? b.y + 4 : b.y + b.height - 4;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 4, y0 + 8, { steps: 2 });
  await page.mouse.move(x1, y1, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up();
}

export const tests = {
  'drag a waiting card above another in the same queue': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const w = await plain(page, 'Atos Q');
    assert.ok(w.length >= 2);
    const last = w[w.length - 1];
    await mouseDrag(page, `[data-task="${last}"] .card-sub`, `[data-task="${w[0]}"]`, 'above');
    await page.waitForFunction(([m, l]) => {
      const list = [...document.querySelectorAll(`[data-col="${m}"] [data-drag][data-status="waiting"]`)].filter((e) => e.dataset.urgent !== 'true').map((e) => e.dataset.drag);
      return list[0] === l;
    }, ['Atos Q', last]);
    assert.equal(await page.locator('.drag-ghost').count(), 0, 'the dragged copy is gone');
  },
  'drag a card to another machine, landing where it was dropped': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const cmm = await plain(page, 'CMM');
    const mover = (await plain(page, 'Atos Q')).find((id) => id !== 'q4'); // q4's job has no CMM time: tested below
    const target = cmm[cmm.length - 1];
    await mouseDrag(page, `[data-task="${mover}"] .card-sub`, `[data-task="${target}"]`, 'above');
    await page.waitForSelector(`[data-col="CMM"] [data-task="${mover}"]`);
    const after = await plain(page, 'CMM');
    assert.equal(after.indexOf(mover), after.indexOf(target) - 1, 'just above the card it was dropped on');
    assert.equal((await doc(page, `tasks/${mover}`)).machine, 'CMM');
  },
  'dragging to a machine the job has no time for asks for it, then lands there': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const cmm = await ids(page, '[data-col="CMM"] [data-drag]', 'data-drag');
    await mouseDrag(page, '[data-task="q4"] .card-sub', `[data-task="${cmm[0]}"]`, 'below');
    await page.waitForSelector('[data-task="q4"] [data-move-time]');
    // r2 #6 (changed): the card stays where it was dropped, marked as not moved yet, until the time is given.
    assert.equal(await page.locator('[data-col="CMM"] [data-task="q4"][data-pending]').count(), 1, 'shown in the column it is going to');
    assert.equal((await doc(page, 'tasks/q4')).machine, 'Atos Q', 'not moved yet');
    await page.fill('[data-task="q4"] [data-move-time] input[name="moveTpp"]', '6');
    await page.click('[data-task="q4"] [data-confirm-move]');
    await page.waitForSelector('[data-col="CMM"] [data-task="q4"][data-drag]');
    assert.equal((await doc(page, 'tasks/q4')).machine, 'CMM');
  },
  'right after a drop the next press still counts: only the click that ends the drag is ignored': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // A busy PC: the timer that ends the "ignore the click" moment (80 ms) comes late.
    await page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 80 ? 20000 : ms, ...a); });
    const cmm = await ids(page, '[data-col="CMM"] [data-drag]', 'data-drag');
    await mouseDrag(page, '[data-task="q4"] .card-sub', `[data-task="${cmm[0]}"]`, 'below');
    await page.waitForSelector('[data-task="q4"] [data-move-time]');
    await page.fill('[data-task="q4"] [data-move-time] input[name="moveTpp"]', '6');
    await page.click('[data-task="q4"] [data-confirm-move]');
    await page.waitForSelector('[data-col="CMM"] [data-task="q4"][data-drag]', { timeout: 5000 });
    // Letting go over a card's title still doesn't open the card.
    const [first] = await plain(page, 'Atos Q');
    const box = await page.locator(`[data-task="${first}"] .card-open`).boundingBox();
    await page.mouse.move(box.x + 8, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 24, box.y + 9, { steps: 4 });
    assert.equal(await page.locator('.drag-ghost').count(), 1, 'it is being dragged');
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0, 'the drag did not open a card');
  },
  'r2 #6: dropped low on the screen, the time prompt is brought into view with the cursor in it': async ({ open, shot, assert }) => {
    // Redesign: the board's one-line rows are short, so a shorter window puts q4 low on the screen.
    const page = await open({ role: 'admin' }, { width: 1440, height: 600 });
    // Put q4 near the bottom of the window, as in the report.
    await page.evaluate(() => { const r = document.querySelector('[data-task="q4"]').getBoundingClientRect(); window.scrollBy(0, r.bottom - window.innerHeight + 90); });
    const a = await page.locator('[data-task="q4"] .card-sub').boundingBox();
    const col = await page.locator('[data-col="CMM"]').boundingBox();
    assert.ok(a.y > 600 * 0.75, `q4 is low on the screen (${a.y} of 600)`);
    await page.mouse.move(a.x + a.width / 2, a.y + 6);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 4, a.y + 12, { steps: 2 });
    await page.mouse.move(col.x + col.width / 2, a.y + 6, { steps: 12 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForSelector('[data-col="CMM"] [data-task="q4"][data-pending] [data-move-time]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.name === 'moveTpp');
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-confirm-move]').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    await page.waitForTimeout(400); // let the other cards finish sliding apart
    await shot(page, 'dnd-move-time-low');
    await page.keyboard.type('6');
    await page.click('[data-confirm-move]');
    await page.waitForSelector('[data-col="CMM"] [data-task="q4"][data-drag]');
  },
  'Task List: drag an item to another person and to Open': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await mouseDrag(page, '[data-item="l2"] .tags', '[data-tl-group="sam"] .empty', 'above');
    await page.waitForSelector('[data-tl-group="sam"] [data-item="l2"]');
    assert.equal((await doc(page, 'tasks/l2')).assignee, 'sam');
    await mouseDrag(page, '[data-item="l1"] .tags', '[data-item="l3"]', 'above');
    await page.waitForSelector('[data-tl-group="open"] [data-item="l1"]');
    assert.deepEqual(await tl(page, 'open'), ['l1', 'l3']);
    assert.equal((await doc(page, 'tasks/l1')).assignee, null);
    await shot(page, 'dnd-tasklist');
  },
  'a drag let go outside any column, or with Esc, changes nothing': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    const box = await page.locator('[data-item="l2"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 14);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + 40, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal((await doc(page, 'tasks/l2')).assignee, 'alex');
    assert.equal(await page.locator('.drag-ghost').count(), 0);
  },
  'touch: press and hold, then drag, reassigns; a quick swipe does not': async ({ open, assert, browser }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    const a = await page.locator('[data-item="l2"] .tags').boundingBox();
    const b = await page.locator('[data-tl-group="jordan"] .empty').boundingBox();
    const touch = (type, x, y) => page.dispatchEvent('[data-item="l2"] .tags', type, { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true });
    const move = (x, y) => page.evaluate(([px, py]) => window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: px, clientY: py })), [x, y]);
    const up = () => page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: true })));
    // Quick swipe: moves before the hold time, so it is a scroll, not a drag.
    await touch('pointerdown', a.x + 20, a.y + 5);
    await move(a.x + 20, a.y + 60);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.drag-ghost').count(), 0);
    await up();
    // Hold, then drag.
    await touch('pointerdown', a.x + 20, a.y + 5);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.drag-ghost').count(), 1, 'the hold picked it up');
    for (let i = 1; i <= 8; i += 1) await move(a.x + 20 + ((b.x + 20 - a.x - 20) * i) / 8, a.y + 5 + ((b.y + 2 - a.y - 5) * i) / 8);
    await up();
    await page.waitForSelector('[data-tl-group="jordan"] [data-item="l2"]');
  },
  'the arrow buttons slide the cards instead of jumping': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const waiting = await plain(page, 'Atos Q');
    await card(page, waiting[1], '[data-up]'); // Redesign: in the card's "⋯" menu
    // Right after the click the moved card is still on its way (it has a transform), then it settles.
    const moving = await page.evaluate((id) => document.querySelector(`[data-task="${id}"]`).style.transform, waiting[1]);
    assert.ok(moving === '' || /translate/.test(moving));
    await page.waitForFunction((id) => document.querySelector(`[data-task="${id}"]`).style.transform === '', waiting[1]);
    assert.deepEqual((await plain(page, 'Atos Q')).slice(0, 2), [waiting[1], waiting[0]]);
  },
  '#4 Task List: a card dragged across a first-row person to someone in the second row lands with that person': async ({ open, assert }) => {
    const page = await open({ role: 'admin' }, { width: 1440, height: 1000 });
    await page.click('[data-tab="tasklist"]');
    const alex = await page.locator('[data-tl-group="alex"]').boundingBox();
    const priya = await page.locator('[data-tl-group="priya"]').boundingBox();
    assert.ok(priya.y > alex.y + alex.height - 1 && Math.abs(priya.x - alex.x) < 2, 'Priya sits right under Alex (two rows)');
    // The path crosses Alex's group (which opens a gap and grows) and ends on Priya's group.
    await mouseDrag(page, '[data-item="l3"] .tags', '[data-tl-group="priya"] .empty', 'above');
    await page.waitForSelector('[data-tl-group="priya"] [data-item="l3"]');
    assert.equal((await doc(page, 'tasks/l3')).assignee, 'priya');
    assert.deepEqual(await tl(page, 'alex'), ['l1', 'l2']);
  },
  '#7 a dragged card opens its gap only below the urgent tasks, and lands there': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.deepEqual(await col(page, 'Atos Q'), ['q1', 'q2', 'q3', 'q4']);
    const a = await page.locator('[data-task="q4"] .card-sub').boundingBox();
    const b = await page.locator('[data-task="q2"]').boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + 4);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 4, a.y + 12, { steps: 2 });
    await page.mouse.move(b.x + b.width / 2, b.y + 6, { steps: 12 }); // over the top of the urgent card
    await page.waitForTimeout(250);
    const shift = (id) => page.evaluate((x) => document.querySelector(`[data-task="${x}"]`).style.transform, id);
    assert.equal(await shift('q2'), '', 'the urgent card stays put');
    assert.match(await shift('q3'), /translateY\(\d/, 'the gap opens above the first non-urgent card');
    await page.mouse.up();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-col="Atos Q"] [data-drag]')].map((e) => e.dataset.drag).join() === 'q1,q2,q4,q3');
  },
  '#7 arrows that cannot move the card are off': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    // Redesign: Move up / Move down are in each card's "⋯" menu.
    const off = async (sel) => {
      const id = sel.match(/data-task="(\w+)"/); if (id) await openCard(page, id[1]);
      const it = sel.match(/data-item="(\w+)"/); if (it) await openItem(page, it[1]); // pass 2: Task List rows have a "⋯" menu too
      return page.locator(sel).isDisabled();
    };
    // Clarity round 1 (A11): a running card has no Move up / down / to top at all (they were there, turned off).
    await openCard(page, 'q1');
    assert.equal(await page.locator('[data-task="q1"] [data-menu] [data-up], [data-task="q1"] [data-menu] [data-down], [data-task="q1"] [data-menu] [data-move-top]').count(), 0, 'in progress');
    assert.equal(await off('[data-task="q2"] [data-up]'), true, 'first urgent');
    assert.equal(await off('[data-task="q2"] [data-down]'), true, 'urgent stays above the rest');
    assert.equal(await off('[data-task="q3"] [data-up]'), true, 'can\'t pass the urgent card');
    assert.equal(await off('[data-task="q3"] [data-down]'), false);
    assert.equal(await off('[data-task="q4"] [data-up]'), false);
    assert.equal(await off('[data-task="q4"] [data-down]'), true, 'last');
    await page.click('[data-tab="tasklist"]');
    assert.equal(await off('[data-item="l1"] [data-up]'), true);
    assert.equal(await off('[data-item="l1"] [data-down]'), false);
    assert.equal(await off('[data-item="l2"] [data-down]'), true);
  },
  'Task List cards: Mark complete, Open, Reopen; the title can be renamed': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="tasklist"]');
    await page.click('[data-item="l3"] [data-item-complete]');
    await showDone(page, 'open'); // pass 2: the Done list is folded
    await page.waitForSelector('[data-tl-group="open"] [data-done-item="l3"]');
    assert.equal(await page.locator('[data-item="l3"]').count(), 0);
    await page.click('[data-done-item="l3"] [data-reopen]');
    await page.waitForSelector('[data-item="l3"]');
    await itemMenu(page, 'l3', '[data-open-details]'); // pass 2: in the row's "⋯" menu
    await page.waitForSelector('[data-dialog="card"]');
    await panel(page, '[data-rename]');
    await page.fill('[data-dialog="card"] input[name="title"]', 'Order new styli (M3)');
    await page.click('[data-save-title]');
    await page.waitForFunction(() => /M3/.test(document.querySelector('#card-title')?.textContent || ''));
    assert.equal((await doc(page, 'tasks/l3')).title, 'Order new styli (M3)');
    await shot(page, 'card-detail-rename');
    await page.click('[data-detail-complete]');
    await page.waitForSelector('[data-detail-reopen]');
  },
  'team member (1.4.0): Open button and Mark complete in the detail panel; rename any item, the lead\'s too': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="l1"] [data-open-details]');
    await page.waitForSelector('[data-dialog="card"]');
    await panel(page, '[data-rename]');
    await page.waitForSelector('[data-dialog="card"] input[name="title"]');
    await page.keyboard.press('Escape');
    await page.click('[data-close-card]');
    await page.click('[data-my="l2"] [data-open-details]');
    await panel(page, '[data-rename]');
    await page.waitForSelector('[data-dialog="card"] input[name="title"]');
    await page.keyboard.press('Escape');
    await page.click('[data-detail-complete]');
    await page.waitForSelector('[data-detail-undo]');
    assert.ok((await doc(page, 'completions/alex')).tasks.l2);
  },
};
