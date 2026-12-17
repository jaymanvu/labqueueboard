// Quick search in the admin and team headers: Ctrl+K and "/", grouped results, arrow keys + Enter,
// opening a card or a History record, Esc.
const results = (page) => page.$$eval('[data-result]', (els) => els.map((e) => `${e.closest('[data-result-group]').dataset.resultGroup}:${e.dataset.result}`));
const focused = (page) => page.evaluate(() => document.activeElement && document.activeElement.name);

export const tests = {
  'admin: Ctrl+K searches a job number; results are grouped; arrows + Enter open the card; Esc closes': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="board"]');
    await page.keyboard.press('Control+k');
    assert.equal(await focused(page), 'quickSearch');
    await page.keyboard.type('2238');
    await page.waitForSelector('[data-search-results]');
    const r = await results(page);
    const groups = [...new Set(r.map((x) => x.split(':')[0]))];
    assert.deepEqual(groups, ['board', 'history'], 'On the board first, then History');
    assert.deepEqual(r.filter((x) => x.startsWith('board:')).map((x) => x.split(':')[1]).sort(), ['c3', 'm2', 'q1']);
    assert.match(await page.textContent('[data-result-group="board"]'), /On the board/);
    assert.match(await page.textContent('[data-result="q1"]'), /Atos Q · running now · Alex/);
    assert.match(await page.textContent('[data-result="m2"]'), /CMM · 1st in line · Unassigned/);
    assert.equal(await page.getAttribute('[data-result]:nth-of-type(1)', 'aria-selected'), 'true');
    await shot(page, 'search-admin');
    // Arrow down to the second result, then Enter opens its card panel.
    const second = r[1].split(':')[1];
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.getAttribute(`[data-result="${second}"]`, 'aria-selected'), 'true');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="card"]');
    assert.equal(await page.$('[data-search-results]'), null, 'the results close');
    // n4 T4 (changed): the box used to be emptied here; it now keeps the search, and closing the card gives the
    // focus back to it with the text selected, so typing replaces it ("/" would now type into the box).
    assert.equal(await page.inputValue('input[name="quickSearch"]'), '2238');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
    // Leading zeros are tolerated; Esc closes the results.
    assert.equal(await focused(page), 'quickSearch');
    await page.keyboard.type('02238');
    await page.waitForSelector('[data-result="q1"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-search-results]', { state: 'detached' });
    assert.equal(await page.inputValue('input[name="quickSearch"]'), '');
  },
  'admin: finds a Task List item by its description and a History record by part name; click opens them': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await page.fill('input[name="quickSearch"]', 'ruby');
    await page.waitForSelector('[data-result="l3"]');
    assert.deepEqual(await results(page), ['tasklist:l3']);
    assert.match(await page.textContent('[data-result="l3"]'), /Order new styli.*To do.*Task List · Unassigned/s);
    await page.click('[data-result="l3"]');
    await page.waitForSelector('[data-dialog="card"] >> text=Order new styli');
    await page.click('[data-close-card]');
    // History: part name; the read-only History panel opens on the Board tab too.
    await page.fill('input[name="quickSearch"]', 'lever');
    await page.waitForSelector('[data-result-group="history"]');
    const r = await results(page);
    assert.ok(r.includes('board:q2') && r.includes('history:h02'), r.join());
    assert.match(await page.textContent('[data-result="h02"]'), /Finished 2 Dec · CMM · Priya/);
    await shot(page, 'search-history');
    await page.click('[data-result="h02"]');
    await page.waitForSelector('[data-dialog="history-card"] >> text=1513 · Lever');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-dialog="history-card"]', { state: 'detached' });
    // Nothing found says so.
    await page.fill('input[name="quickSearch"]', 'zzz');
    await page.waitForSelector('[data-search-empty]');
    assert.match(await page.textContent('[data-search-empty]'), /Nothing found for “zzz”/);
  },
  'team: "/" focuses the search, a person\'s name finds their work; "/" while typing a comment stays in the box': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    await page.keyboard.press('/');
    assert.equal(await focused(page), 'quickSearch');
    await page.keyboard.type('priya');
    await page.waitForSelector('[data-result="m1"]');
    const r = await results(page);
    assert.equal(r[0], 'board:m1');
    assert.ok(r.every((x) => x === 'board:m1' || x.startsWith('history:')), r.join());
    await shot(page, 'search-team');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-dialog="card"] >> text=3071 · Housing');
    await page.fill('[data-dialog="card"] textarea[name="comment"]', 'see');
    await page.focus('[data-dialog="card"] textarea[name="comment"]');
    await page.keyboard.press('End');
    await page.keyboard.type(' S:/Jobs');
    assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), 'see S:/Jobs');
    await page.keyboard.press('Control+k');
    assert.equal(await focused(page), 'comment', 'Ctrl+K does nothing while the card panel is open');
    await page.click('[data-close-card]');
    // A History record opens from the team view too.
    await page.fill('input[name="quickSearch"]', 'bracket');
    await page.waitForSelector('[data-result="h01"]');
    await page.click('[data-result="h01"]');
    await page.waitForSelector('[data-dialog="history-card"]');
  },
};
