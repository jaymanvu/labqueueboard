export const tests = {
  'my tasks: mark complete and undo': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    const mine = await page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    assert.deepEqual(mine, ['q1', 'q3']);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.match(await page.textContent('[data-my="q3"]'), /Waiting/);
    await shot(page, 'team');
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-my="q1"]'), /Completed at 10:42/);
    assert.match(await page.textContent('[data-my="q1"]'), /Atos Q · finished/);
    const doc = await page.evaluate(() => window.__fake.doc('completions/alex'));
    assert.ok(doc.tasks.q1);
    assert.equal(await page.locator('[data-board] [data-row="q1"]').count(), 0);
    await shot(page, 'team-completed');
    await page.click('[data-my="q1"] [data-undo]');
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.ok(!(await page.evaluate(() => window.__fake.doc('completions/alex'))).tasks.q1, 'completion entry cleared');
  },
  'no controls on other people\'s tasks; own rows highlighted': async ({ open, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    assert.equal(await page.locator('[data-board] button:not(.card-open), [data-board] select, [data-board] input').count(), 0);
    const marked = await page.$$eval('[data-board] [data-mine]', (els) => els.map((e) => e.dataset.row));
    assert.deepEqual(marked.sort(), ['q1', 'q3']);
    assert.equal(await page.locator('[data-complete]').count(), 2);
  },
  'a refused save shows a message and changes nothing': async ({ open, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await page.evaluate(() => window.__fake.denyWrites('completions/'));
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-toast]'), /Couldn't save/);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
  },
  'phone width works': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }, { width: 390, height: 844 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
    await shot(page, 'team-phone');
  },
  '#11 #26 "Who are you?" opens in view over the board, and picking a name goes back to the top': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: '' }, { width: 1024, height: 600 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert.ok(await page.evaluate(() => window.scrollY) > 100, 'scrolled down to the board');
    // A plain DOM click, so nothing scrolls the page for us.
    await page.evaluate(() => document.querySelector('[data-who-switch]').click());
    await page.waitForSelector('[data-who-dialog]');
    for (const id of ['alex', 'sam']) {
      const box = await page.locator(`[data-who="${id}"]`).boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 600, `${id} button is on screen (y=${box.y})`);
      assert.ok(box.height >= 44, 'large name buttons');
    }
    assert.equal(await page.evaluate(() => document.activeElement.dataset.who), 'alex', 'focus on the first name');
    assert.match(await page.textContent('[data-who-dialog]'), /Not on the list\? Ask the admin to add you \(People tab\)\./);
    await shot(page, 'team-who-dialog');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'back at the top');
    assert.match(await page.textContent('[data-who-switch]'), /Using this PC: Sam/);
    // Cancel and Esc close it without changing the name.
    await page.click('[data-who-switch]');
    await page.click('[data-cancel-who]');
    await page.click('[data-who-switch]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-who-dialog]').count(), 0);
    assert.match(await page.textContent('[data-who-switch]'), /Sam/);
  },
  '#12 a finished card keeps its place, so a second tap does not finish the next card': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    const order = () => page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    const before = await order();
    assert.equal(before[0], 'l1', 'the overdue item is first');
    const box = await page.locator('[data-my="l1"] [data-complete]').boundingBox();
    const x = box.x + box.width / 3;
    const y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    await page.waitForSelector('[data-my="l1"] .completed');
    assert.deepEqual((await order()).slice(0, before.length), before, 'nothing moved (the next repeat is added at the end)');
    await page.mouse.click(x, y); // the double tap
    await page.waitForTimeout(300);
    const done = (await page.evaluate(() => window.__fake.doc('completions/alex'))).tasks;
    assert.deepEqual(Object.keys(done), ['l1']);
    assert.match(await page.textContent('[data-my="l1"]'), /Done/);
  },
  '#15 #28 with no name chosen, no whole-board row is highlighted as yours': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    assert.ok(await page.locator('[data-board] [data-row]').count() > 5);
    assert.equal(await page.locator('[data-board] [data-mine], [data-board] .mini-row.mine').count(), 0);
  },
  '#16 a tap anywhere on a whole-board row opens the card; rows are at least 44 px tall': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    const heights = await page.$$eval('[data-board] [data-row]', (els) => els.map((e) => e.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h >= 44), `row heights ${heights}`);
    const row = page.locator('[data-board] [data-row="l3"]');
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2); // on the name, at the right-hand end
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await page.textContent('#card-title'), /Order new styli/);
    await page.keyboard.press('Escape'); // #19e: Esc closes the card here too
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0);
  },
  '#17 #35 the unread marker says "New"; a lone card in My tasks keeps the column width': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    assert.equal((await page.textContent('[data-my="l1"] [data-unread]')).trim(), 'New');
    const widths = await page.$$eval('[data-my]', (els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    assert.equal(widths.length, 4);
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 1, `card widths ${widths}`);
    await shot(page, 'team-my-tasks');
  },
  '#19 #29 #30 wording: Task List due dates and "To do", one way to say the place in line, "Details", red overdue': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    const head = (id) => page.textContent(`[data-my="${id}"] .card-top .status-note`);
    assert.equal((await head('l1')).trim(), 'Task List · due 1 Dec');
    assert.equal((await head('l2')).trim(), 'Task List · due 2 Dec');
    assert.equal((await head('q3')).trim(), 'Atos Q · 2nd in line');
    assert.equal((await page.textContent('[data-my="l2"] .chip')).trim(), 'To do');
    assert.equal((await page.textContent('[data-my="q3"] .chip')).trim(), 'Waiting');
    assert.equal((await page.textContent('[data-my="q3"] [data-open-details]')).trim(), 'Details');
    const board = await page.textContent('[data-board]');
    assert.doesNotMatch(board, /in line #|Waiting #/);
    assert.match(await page.textContent('[data-board] [data-row="q3"]'), /Waiting · 2nd in line/);
    assert.match(await page.textContent('[data-board] [data-col="Task List"] .col-meta'), /^3 to do$/);
    assert.match(await page.textContent('[data-board] [data-row="l3"]'), /To do/);
    const red = await page.$eval('[data-board] [data-row="l1"] [data-row-overdue]', (e) => getComputedStyle(e).color);
    assert.equal(red, 'rgb(138, 28, 12)');
  },
};
