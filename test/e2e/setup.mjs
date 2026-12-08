// First run: choose folder, how the PC is used, set the PIN, pick who you are; shared-PC switch.
export const tests = {
  'first run on an empty folder: folder, Admin, set the PIN, add my name': async ({ open, shot, assert }) => {
    const page = await open({ folder: 'none', role: 'none', seed: 'empty', pin: 'none' });
    await page.waitForSelector('[data-pick-folder]');
    await shot(page, 'setup-folder');
    await page.click('[data-pick-folder]');
    await page.waitForSelector('[data-role="admin"]');
    await shot(page, 'setup-role');
    await page.click('[data-role="admin"]');
    await page.waitForSelector('input[name="confirm"]');
    await page.fill('input[name="pin"]', '2468');
    await page.fill('input[name="confirm"]', '2468');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('input[name="newName"]');
    await page.fill('input[name="newName"]', 'Jason');
    await page.click('[data-add-me]');
    await page.waitForSelector('[data-tab="board"]');
    assert.match(await page.textContent('[data-who-switch]'), /Jason/);
    const settings = await page.evaluate(() => window.__fake.doc('settings/app'));
    assert.ok(settings.adminPin.hash && !JSON.stringify(settings).includes('2468'));
  },
  'team PC: "Who are you?" switch changes who is credited': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    assert.match(await page.textContent('[data-who-switch]'), /Who are you\?/);
    await page.click('[data-who-switch]');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-my="m3"]');
    await page.click('[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-my="q1"]');
    assert.equal(await page.locator('[data-my="m3"]').count(), 0);
  },
  'This PC: start with Windows and the shared-PC name reset can be changed': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-open-pc]');
    await page.check('[data-start-windows]');
    await page.uncheck('[data-reset-name]');
    const cfg = await page.evaluate(() => window.lab.config.get());
    assert.equal(cfg.startWithWindows, true);
    assert.equal(cfg.resetTeamName, false);
  },
  'This PC: changing the data folder stops the board, and Back returns to it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-open-pc]');
    await page.click('[data-change-folder]');
    await page.waitForSelector('[data-pick-folder]');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-pc-menu]').count(), 0);
    assert.equal(await page.locator('[data-pick-folder]').count(), 1, 'the board does not draw over the folder screen');
    await page.click('[data-cancel-folder]');
    await page.waitForSelector('[data-open-pc]');
  },
};
