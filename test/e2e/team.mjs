export const tests = {
  'my tasks: mark complete and undo': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', user: 'alex' });
    const mine = await page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    assert.deepEqual(mine, ['q1', 'q3']);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.match(await page.textContent('[data-my="q3"]'), /Waiting/);
    await shot(page, 'team');
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-my="q1"]'), /Completed at 10:42/);
    assert.match(await page.textContent('[data-my="q1"]'), /Atos Q · finished/);
    const doc = await page.evaluate(() => window.__fake.mem.getDoc('completions/alex'));
    assert.ok(doc.tasks.q1);
    assert.equal(await page.locator('[data-board] [data-row="q1"]').count(), 0);
    await shot(page, 'team-completed');
    await page.click('[data-my="q1"] [data-undo]');
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.ok(!(await page.evaluate(() => window.__fake.mem.getDoc('completions/alex'))).tasks.q1, 'completion entry cleared');
  },
  'no controls on other people\'s tasks; own rows highlighted': async ({ open, assert }) => {
    const page = await open({ role: 'team', user: 'alex' });
    assert.equal(await page.locator('[data-board] button, [data-board] select, [data-board] input').count(), 0);
    const marked = await page.$$eval('[data-board] [data-mine]', (els) => els.map((e) => e.dataset.row));
    assert.deepEqual(marked.sort(), ['q1', 'q3']);
    assert.equal(await page.locator('[data-complete]').count(), 2);
  },
  'a refused save shows a message and changes nothing': async ({ open, assert }) => {
    const page = await open({ role: 'team', user: 'alex' });
    await page.evaluate(() => window.__fake.denyWrites('completions/'));
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-toast]'), /Couldn't save — try again/);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
  },
  'phone width works': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', user: 'alex' }, { width: 390, height: 844 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
    await shot(page, 'team-phone');
  },
};
