import { me } from './menus.mjs';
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
    assert.match(await page.textContent('[data-me-menu]'), /Jason/);
    const settings = await page.evaluate(() => window.__fake.doc('settings/app'));
    assert.ok(settings.adminPin.hash && !JSON.stringify(settings).includes('2468'));
  },
  'team PC: "Who are you?" switch changes who is credited': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    assert.match(await page.textContent('[data-who-switch]'), /Who are you\?/);
    await page.click('[data-who-switch]');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-my="m3"]');
    await me(page, '[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-my="q1"]');
    assert.equal(await page.locator('[data-my="m3"]').count(), 0);
  },
  'This PC: start with Windows and the shared-PC name reset can be changed': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
    await page.check('[data-start-windows]');
    await page.uncheck('[data-reset-name]');
    const cfg = await page.evaluate(() => window.lab.config.get());
    assert.equal(cfg.startWithWindows, true);
    assert.equal(cfg.resetTeamName, false);
  },
  'This PC: changing the data folder stops the board, and Back returns to it': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
    await page.click('[data-change-folder]');
    // 1.3.0 (pass 1, #8): on a team PC another folder needs the admin PIN, as the role does.
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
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
  '#27 (1.3.0) a working admin PC (name chosen) offers Team or TV to someone who isn\'t the lab lead, on its start-up and lock screens': async ({ open, assert }) => {
    const page = await open({ role: 'admin', noUnlock: '1' });
    await page.waitForSelector('input[name="pin"]');
    assert.match(await page.textContent('.switch-role'), /Not the lab lead\?/, 'start-up unlock');
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
    await me(page, '[data-lock]');
    await page.waitForSelector('input[name="pin"]');
    assert.match(await page.textContent('.switch-role'), /Not the lab lead\?/, 'idle / Lock screen');
  },
  '#31 team PC: changing how the PC is used says it needs the admin PIN, and the role screen stays up': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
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
    await me(page, '[data-open-pc]');
    assert.doesNotMatch(await page.textContent('[data-change-role]'), /PIN/);
  },
  // r2 #12 (changed): this used to check the "Choose your name to save this change." picker that the Add item
  // button opened after the name had timed out. The reset now closes the last person's form first, and the tap
  // that finds the name timed out only wakes the screen, so that button can no longer be pressed for them.
  '#11 #26 r2 #12 a tap that finds the name timed out does not press what is under it, and says why': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await page.click('[data-add-own]');
    await page.fill('[data-dialog="item"] input[name="title"]', 'Clean the probe rack');
    // 18 minutes later, before the screen's own half-minute redraw has noticed: the tap itself finds the reset.
    const box = await page.locator('[data-submit-item]').boundingBox();
    await page.clock.setSystemTime(new Date('2026-12-02T11:00:00'));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // a plain tap on Add item
    await page.waitForSelector('[data-dialog="item"]', { state: 'detached' });
    assert.equal(await page.locator('[data-who-dialog]').count(), 0, 'the tap did not press Add item');
    assert.match(await page.textContent('[data-toast]'), /No one used this PC for 10 minutes/);
    assert.match(await page.textContent('[data-who-switch]'), /Who are you\?/);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-my] >> text=Clean the probe rack').count(), 0, 'nothing was saved');
    await page.click('[data-who-switch]');
    assert.doesNotMatch(await page.textContent('[data-who-dialog]'), /Choose your name to save this change/);
    await page.click('[data-who="alex"]');
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
    assert.equal(await page.inputValue('[data-dialog="item"] input[name="title"]'), 'Clean the probe rack', 'back for Alex');
  },
};
