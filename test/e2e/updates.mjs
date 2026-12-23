// 1.15.0: auto-update, as the people see it.
export const tests = {
  'a ready update says so quietly; Later puts it away, Update now installs it': async ({ open, shot, assert }) => {
    for (const role of ['admin', 'team']) {
      const page = await open({ role, update: 'ready' });
      await page.waitForSelector('[data-update-note]');
      assert.match(await page.textContent('[data-update-note]'), /Version 9\.9\.9 is ready.*when nobody is using this PC/s);
      await shot(page, `update-${role}`);
      await page.click('[data-update-later]');
      assert.equal(await page.locator('[data-update-note]').count(), 0);
      await page.evaluate(() => window.__fake.update({ next: '9.9.10' }));
      await page.waitForSelector('[data-update-note]');
      await page.click('[data-update-now]');
      await page.waitForFunction(() => /Installing version/.test(document.querySelector('[data-update-note]').textContent));
      await page.close();
    }
  },
  'This PC shows how updates stand; nothing shows on the TV or while up to date': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', update: 'on' });
    assert.equal(await page.locator('[data-update-note]').count(), 0);
    await page.click('[data-me-menu]'); await page.click('[data-open-pc]');
    await page.click('[data-update-check]');
    await page.waitForFunction(() => /is the newest \(checked/.test(document.querySelector('[data-update-words]').textContent));
    await page.evaluate(() => window.__fake.update({ folderOk: false, githubOk: false }));
    await page.waitForFunction(() => /neither GitHub nor the update folder/.test(document.querySelector('[data-update-words]').textContent));
    await page.evaluate(() => window.__fake.update({ folderOk: true, state: 'ready', next: '9.9.9', failed: '9.9.9' }));
    await page.waitForSelector('[data-update-now-pc]');
    assert.match(await page.textContent('[data-update-words]'), /could not be installed by itself/);
    await shot(page, 'update-pc');
    const tv = await open({ role: 'tv', update: 'ready' });
    assert.equal(await tv.locator('[data-update-note]').count(), 0);
  },
};
