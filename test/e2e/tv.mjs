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
    assert.match((await more.textContent()).trim(), /^\+\d+ more$/);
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
  assert.equal((await page.textContent('[data-overdue]')).trim(), '1 overdue');
};
