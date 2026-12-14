import { wholeBoard } from './menus.mjs';
// User review n4 (final round): the card panel while the data folder is away, the link form and a tap beside the
// panel, the quick search giving the focus back, the parts-done box keeping it, and an empty queue on the team board.
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());

export const tests = {
  'L2: in the card panel with the folder away, one plain line, and Needed by / Requested by go back to what is saved': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q3"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-dialog="card"] [data-panel-offline]', { timeout: 10000 });
    assert.equal(await text(page, '[data-dialog="card"] [data-panel-offline]'), "The data folder can't be reached, so changes here can't be saved until it's back.");
    await page.fill('[data-dialog="card"] input[name="neededBy"]', '2026-12-05');
    await page.press('[data-dialog="card"] input[name="neededBy"]', 'Enter');
    await page.waitForSelector('[data-dialog="card"] [data-panel-toast]', { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('[data-dialog="card"] input[name="neededBy"]').value === '', null, { timeout: 10000 });
    await page.fill('[data-dialog="card"] input[name="requestedBy"]', 'Eng');
    await page.press('[data-dialog="card"] input[name="requestedBy"]', 'Enter');
    await page.waitForFunction(() => document.querySelector('[data-dialog="card"] input[name="requestedBy"]').value === '', null, { timeout: 10000 });
    await shot(page, 'review-n4-panel-offline');
    await page.evaluate(() => window.__fake.setPresent(true));
    await page.waitForSelector('[data-dialog="card"] [data-panel-offline]', { state: 'detached', timeout: 15000 });
    const t = await doc(page, 'tasks/q3');
    assert.ok(!t.neededBy && !t.requestedBy, 'nothing saved');
  },
  'T3: a link being typed in the card panel keeps the panel open on a tap beside it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-my="q1"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    await page.click('[data-dialog="card"] [data-link-new]');
    await page.fill('input[name="linkPath"]', '\\\\lab-server\\metrology\\2238\\report.pdf');
    await page.mouse.click(5, 500); // on the overlay, beside the panel
    await page.waitForSelector('[data-dialog="card"] [data-keep-open]');
    assert.equal(await page.inputValue('input[name="linkPath"]'), '\\\\lab-server\\metrology\\2238\\report.pdf');
    // Cancel throws it away; then a tap beside closes the panel as before.
    await page.click('[data-link-cancel]');
    await page.mouse.click(5, 500);
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
  },
  'T4: closing a card opened from the quick search puts the focus back in the box with the search selected': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.keyboard.press('Control+k');
    await page.keyboard.type('2238');
    await page.waitForSelector('[data-search-results]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="card"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    const f = await page.evaluate(() => { const a = document.activeElement; return { name: a.name, value: a.value, sel: [a.selectionStart, a.selectionEnd] }; });
    assert.deepEqual(f, { name: 'quickSearch', value: '2238', sel: [0, 4] });
    assert.equal(await page.locator('[data-search-results]').count(), 0, 'the results stay closed until asked for');
    // Arrow down brings the last results back; Enter opens the next one.
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('[data-search-results]');
  },
  'T5: Enter in the parts-done box saves and keeps the cursor in the box': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.fill('[data-my="q1"] input[name="partsDone"]', '3');
    await page.press('[data-my="q1"] input[name="partsDone"]', 'Enter');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')).partsDone === 3, null, { timeout: 10000 });
    await page.waitForTimeout(300);
    const f = await page.evaluate(() => { const a = document.activeElement; return { name: a.name, card: a.closest('[data-my]')?.dataset.my, value: a.value }; });
    assert.deepEqual(f, { name: 'partsDone', card: 'q1', value: '3' });
  },
  'T6: an empty machine on the team\'s whole board says Free, not "0 min left"': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', seed: 'empty', who: '' });
    await wholeBoard(page); // Redesign: behind the My tasks / Whole board switch
    await page.waitForSelector('[data-col="Atos Q"] [data-hours]');
    for (const m of ['Atos Q', 'Atos C', 'CMM']) {
      assert.equal(await text(page, `[data-col="${m}"] [data-hours]`), 'Free');
      assert.match(await text(page, `[data-col="${m}"]`), /Nothing queued\./);
    }
    await shot(page, 'review-n4-team-empty');
  },
};
