import { me } from './menus.mjs';
// Settings: data folder, daily backups, restore, admin PIN.
export const tests = {
  'Settings shows the folder and backup status; restore needs a confirm and replaces the board': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', backup: '1' });
    await me(page, '[data-tab="settings"]');
    assert.equal((await page.textContent('[data-folder]')).trim(), 'S:/Queue');
    assert.match(await page.textContent('[data-backup-status]'), /Backup today \d{1,2}:\d\d [ap]m|Backup \w{3} \d/); // r2 #33: 12-hour clock
    await shot(page, 'admin-settings');
    await page.click('[data-restore="board-2026-12-01.json"]');
    // r2 #33: the backup's time on the same 12-hour clock as the rest of the app (saved 18:00 UTC).
    assert.match(await page.locator('p', { hasText: 'Replace the whole board' }).textContent(), /from 1 Dec 2026, \d{1,2}:00 [ap]m\?/);
    await page.click('[data-confirm-import]');
    await page.waitForFunction(async () => (await window.__fake.doc('tasks/q1')) === null, null, { timeout: 10000 });
    await page.click('[data-tab="board"]');
    await page.waitForSelector('article[data-task="k1"]');
    assert.deepEqual(await page.$$eval('article[data-task]', (els) => els.map((e) => e.dataset.task)), ['k1']);
  },
  'the daily backup is written into the data folder': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.waitForFunction(() => [...window.__fake.files.keys()].some((k) => /^backups\/board-\d{4}-\d{2}-\d{2}\.json$/.test(k)), null, { timeout: 10000 });
    const names = await page.evaluate(() => [...window.__fake.files.keys()].filter((k) => k.startsWith('backups/')));
    assert.deepEqual(names, ['backups/board-2026-12-02.json']);
  },
  'changing the admin PIN needs the current one': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="settings"]');
    await page.fill('input[name="oldPin"]', '9999');
    await page.fill('input[name="newPin"]', '5678');
    await page.fill('input[name="confirm"]', '5678');
    await page.click('[data-change-pin]');
    await page.waitForSelector('[data-pin-msg]');
    assert.match(await page.textContent('[data-pin-msg]'), /not right/);
    await page.fill('input[name="oldPin"]', '1234');
    await page.click('[data-change-pin]');
    await page.waitForFunction(() => /PIN changed/.test(document.querySelector('[data-pin-msg]').textContent));
    await me(page, '[data-lock]');
    await page.fill('input[name="pin"]', '1234');
    await page.click('[data-pin-submit]');
    assert.match(await page.textContent('[data-pin-error]'), /not right/);
    await page.fill('input[name="pin"]', '5678');
    await page.click('[data-pin-submit]');
    await page.waitForSelector('[data-tab]');
  },
};
