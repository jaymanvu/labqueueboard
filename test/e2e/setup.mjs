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
    assert.match(await page.textContent('[data-pin-whole-lab]'), /This PIN will be the admin PIN for the whole lab\./);
    assert.equal(await page.locator('[data-switch-role]').count(), 1, '#27 a way back from Admin');
    await page.fill('input[name="pin"]', '2468');
    await page.fill('input[name="confirm"]', '2468');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('input[name="newName"]');
    // #11 #26: the name prompt is a dialog in view, with no way to dismiss it until a name is chosen.
    const box = await page.locator('[data-who-dialog]').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 1000, `picker on screen (y=${box.y})`);
    assert.equal(await page.locator('[data-cancel-who]').count(), 0);
    assert.equal((await page.textContent('[data-who-switch]')).trim(), 'Choose your name', '#29 not "Open"');
    await shot(page, 'setup-admin-name');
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
  '#27 chose Admin by mistake: the PIN screen offers Team or TV instead, with no PIN': async ({ open, shot, assert }) => {
    const page = await open({ folder: 'none', role: 'none' }); // the lab already has an admin PIN
    await page.click('[data-pick-folder]');
    await page.click('[data-role="admin"]');
    await page.waitForSelector('input[name="pin"]');
    assert.equal(await page.locator('input[name="confirm"]').count(), 0, 'asks for the existing PIN');
    await shot(page, 'setup-admin-by-mistake');
    await page.click('[data-switch-role]');
    await page.waitForSelector('[data-role="team"]');
    await page.click('[data-cancel-role]'); // Back to the PIN
    await page.waitForSelector('input[name="pin"]');
    await page.click('[data-switch-role]');
    await page.click('[data-role="team"]');
    await page.waitForSelector('[data-who-switch]');
    assert.equal((await page.evaluate(() => window.lab.config.get())).role, 'team');
  },
  '#27 a working admin PC (name chosen) has no role switch on its start-up or lock screen': async ({ open, assert }) => {
    const page = await open({ role: 'admin', noUnlock: '1' });
    await page.waitForSelector('input[name="pin"]');
    assert.equal(await page.locator('[data-switch-role]').count(), 0, 'start-up unlock');
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
    await page.click('[data-lock]');
    await page.waitForSelector('input[name="pin"]');
    assert.equal(await page.locator('[data-switch-role]').count(), 0, 'idle / Lock screen');
  },
  '#31 team PC: changing how the PC is used says it needs the admin PIN, and the role screen stays up': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-open-pc]');
    assert.match(await page.textContent('[data-change-role]'), /Change how this PC is used \(needs the admin PIN\)/);
    await page.click('[data-change-role]');
    assert.equal((await page.textContent('[data-pin-message]')).trim(), 'Changing how this PC is used needs the admin PIN.');
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('[data-role="team"]');
    // A change from another PC must not redraw the board over this screen.
    await page.evaluate(() => window.__fake.write('update', 'tasks/q3', { urgent: true }));
    await page.waitForTimeout(4000);
    assert.equal(await page.locator('[data-role="team"]').count(), 1);
    await page.click('[data-cancel-role]'); // Back to the board
    await page.waitForSelector('[data-who-switch]');
    assert.equal((await page.evaluate(() => window.lab.config.get())).role, 'team');
  },
  '#31 admin PC: This PC has no PIN note': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-open-pc]');
    assert.doesNotMatch(await page.textContent('[data-change-role]'), /PIN/);
  },
  '#11 #26 the picker opened by a save that needs a name says why': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add-own]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Clean the probe rack');
    await page.clock.fastForward('11:00'); // the name is forgotten
    await page.click('[data-submit-item]');
    await page.waitForSelector('[data-who-dialog]');
    assert.match(await page.textContent('[data-who-note]'), /Choose your name to save this change\./);
    await page.click('[data-who="alex"]'); // a real click: the picker is on top of the item dialog
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
  },
};
