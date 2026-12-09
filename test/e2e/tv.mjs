export const tests = {
  'three columns with backlog hours, urgent tag and no controls': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    const heads = await page.locator('[data-col] h2').allTextContents();
    assert.deepEqual(heads.map((s) => s.trim()), ['Atos Q', 'Atos C', 'CMM']);
    assert.equal((await page.locator('[data-col="Atos Q"] [data-hours]').textContent()).trim(), '2.6 h');
    assert.equal((await page.locator('[data-col="CMM"] [data-hours]').textContent()).trim(), '4.9 h');
    assert.match(await page.locator('[data-col="Atos Q"] [data-row="q2"]').textContent(), /urgent/i);
    assert.match(await page.locator('[data-col="Atos C"] [data-card="c2"]').textContent(), /Paused since 09:15|Paused/);
    assert.equal(await page.locator('button, input, select, textarea').count(), 0);
    await shot(page, 'tv');
  },
  'connection lost banner': async ({ open, assert }) => {
    const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-banner]', { timeout: 10000 });
    const text = (await page.locator('[data-banner]').textContent()).trim();
    assert.match(text, /^Can't reach the data folder — last update \d\d:\d\d$/);
    await page.evaluate(() => window.__fake.setPresent(true));
    await page.waitForSelector('[data-banner]', { state: 'detached', timeout: 10000 });
  },
  'a column that overflows ends with +N more': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', extraCmm: '12' }, { width: 1920, height: 1080 });
    const more = page.locator('[data-col="CMM"] [data-more]');
    assert.match((await more.textContent()).trim(), /^\+\d+ more · \d+\.\d h$/); // and the hidden rows' hours (#20)
    const box = await page.locator('[data-col="CMM"]').boundingBox();
    assert.ok(box.y + box.height <= 1080, 'CMM column fits on screen');
    await shot(page, 'tv-overflow');
  },
};
tests['the TV account (not on the People list) gets the TV view'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' });
  assert.equal(await page.locator('[data-col] h2').count(), 3);
  assert.equal(await page.locator('[data-my], [data-complete]').count(), 0);
};
tests['Ctrl+Shift+Q asks for the admin PIN before leaving TV mode'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true);
  await page.keyboard.press('Control+Shift+Q');
  await page.fill('input[name="pin"]', '0000');
  await page.click('[data-pin-submit]');
  assert.match(await page.textContent('[data-pin-error]'), /not right/);
  await page.fill('input[name="pin"]', '1234');
  await page.click('[data-pin-submit]');
  await page.waitForSelector('[data-role="team"]');
  assert.equal(await page.evaluate(() => window.__fake.tv.on), false);
};
tests['the TV shows how many Task List items are overdue'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  // Said as Task List items, so it doesn't read as one of the machine jobs on screen (#21).
  assert.equal((await page.textContent('[data-overdue]')).trim(), '1 Task List item overdue');
  assert.equal(await page.locator('[data-overdue-jobs]').count(), 0, 'no machine job is overdue');
};
tests['#21 an overdue machine job gets the red Overdue chip and its own count; due today gets the amber chip'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  await page.evaluate(() => window.__fake.write('update', 'tasks/c3', { dueDate: '2026-12-01' }));
  await page.evaluate(() => window.__fake.write('update', 'tasks/q1', { dueDate: '2026-12-02' }));
  await page.waitForSelector('[data-row="c3"] [data-due-tag="overdue"]', { timeout: 10000 });
  await page.waitForSelector('[data-card="q1"] [data-due-tag="today"]', { timeout: 10000 });
  assert.equal((await page.textContent('[data-overdue-jobs]')).trim(), '1 overdue job');
  assert.equal((await page.textContent('[data-overdue]')).trim(), '1 Task List item overdue');
};
tests['#22 a paused job is counted as paused, not running'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal((await page.textContent('[data-col="Atos C"] [data-counts]')).trim(), '1 running · 1 paused · 1 waiting');
  assert.equal((await page.textContent('[data-col="Atos Q"] [data-counts]')).trim(), '1 running · 3 waiting');
};
tests['#20 the 1080p layout is scaled to 1366x768, 1280x720 and 4K screens: every waiting job shows'] = async ({ open, shot, assert }) => {
  const sizes = [[1366, 768], [1280, 720], [3840, 2160]];
  const heads = {};
  for (const [width, height] of sizes) {
    const page = await open({ role: 'tv' }, { width, height });
    const got = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('.tv-col')].map((c) => c.querySelectorAll('.tv-row:not([hidden])').length),
      more: [...document.querySelectorAll('[data-more]')].filter((m) => !m.hidden).length,
      page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      tv: (({ width: w, height: h }) => [Math.round(w), Math.round(h)])(document.querySelector('.tv').getBoundingClientRect()),
      head: document.querySelector('.tv-head h1').getBoundingClientRect().height,
    }));
    assert.deepEqual(got.rows, [3, 1, 3], `${width}x${height}: all waiting rows`);
    assert.equal(got.more, 0, `${width}x${height}: nothing hidden`);
    assert.deepEqual(got.page, [width, height], `${width}x${height}: no scrolling`);
    assert.deepEqual(got.tv, [width, height], `${width}x${height}: fills the screen`);
    heads[width] = got.head;
    if (width === 1366) await shot(page, 'tv-1366');
    await page.close();
  }
  assert.ok(Math.abs(heads[3840] / heads[1280] - 3) < 0.1, '4K text is three times the 720p size (twice 1080p)');
};
tests['#23 with the data folder unreachable the header says it is not updating, in large type'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.match(await page.textContent('.tv-head'), /updates live/);
  await page.evaluate(() => window.__fake.setPresent(false));
  await page.waitForSelector('[data-not-updating]', { timeout: 10000 });
  assert.match((await page.textContent('[data-not-updating]')).trim(), /^Not updating since \d\d:\d\d$/);
  assert.doesNotMatch(await page.textContent('.tv-head'), /updates live/);
  assert.ok(parseFloat(await page.$eval('[data-banner]', (e) => getComputedStyle(e).fontSize)) >= 30, 'TV-sized warning');
  assert.ok(await page.$eval('.tv', (e) => e.classList.contains('stale')), 'the columns are dimmed');
  await shot(page, 'tv-offline');
  await page.evaluate(() => window.__fake.setPresent(true));
  await page.waitForSelector('[data-not-updating]', { state: 'detached', timeout: 10000 });
  assert.match(await page.textContent('.tv-head'), /updates live/);
};
tests['#24 Ctrl+Shift+Q: a dark TV-sized PIN prompt about leaving TV mode, with Cancel, that goes back to the board after a minute'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1366, height: 768 });
  await page.keyboard.press('Control+Shift+Q');
  await page.waitForSelector('[data-tv-pin]');
  assert.match(await page.textContent('[data-tv-pin] h1'), /Leave TV mode/);
  assert.match(await page.textContent('[data-pin-message]'), /admin PIN to leave TV mode/);
  assert.equal(await page.$eval('[data-tv-pin]', (e) => getComputedStyle(e).backgroundColor), 'rgb(14, 18, 23)', 'dark, like the board');
  await shot(page, 'tv-exit');
  // Cancel goes back to the board.
  await page.click('[data-pin-cancel]');
  await page.waitForSelector('[data-col]');
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true);
  // Left alone, it goes back to the board after a minute; typing keeps it open.
  await page.keyboard.press('Control+Shift+Q');
  await page.waitForSelector('[data-tv-pin]');
  await page.clock.runFor(40000);
  await page.keyboard.press('1');
  await page.clock.runFor(40000);
  assert.equal(await page.locator('[data-tv-pin]').count(), 1, 'still open 40 s after the last key');
  await page.clock.runFor(25000);
  await page.waitForSelector('[data-col]');
  assert.equal(await page.locator('[data-tv-pin]').count(), 0);
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true, 'still in TV mode');
};
tests['#25 admin Preview: TV shows the TV\'s 16:9 board scaled to fit, with Back to admin above it'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin' }, { width: 1440, height: 900 });
  await page.click('[data-preview="tv"]');
  await page.waitForSelector('[data-tv-preview] [data-col]');
  const tv = await page.locator('[data-tv-preview] .tv').boundingBox();
  const back = await page.locator('[data-exit-preview]').boundingBox();
  assert.ok(Math.abs(tv.width / tv.height - 16 / 9) < 0.01, 'a 16:9 frame, like the TV');
  assert.ok(tv.width <= 1440 && tv.y + tv.height <= 900, 'fits the window');
  assert.ok(back.y + back.height <= tv.y, 'the button sits above the board, not over it');
  const rows = await page.$$eval('[data-tv-preview] .tv-col', (cols) => cols.map((c) => c.querySelectorAll('.tv-row:not([hidden])').length));
  assert.deepEqual(rows, [3, 1, 3], 'the same rows as a 1080p TV');
  await shot(page, 'admin-preview-tv');
  await page.click('[data-exit-preview]');
  await page.waitForSelector('[data-tab="board"]');
};
