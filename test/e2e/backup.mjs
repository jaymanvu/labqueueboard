async function settings(page, folder = 'S:/Queue') {
  await page.click('[data-tab="settings"]');
  await page.fill('input[name="folder"]', folder);
  await page.click('[data-save-folder]');
}
const snapshot = (tasks) => JSON.stringify({
  version: 1, savedAt: '2026-12-01T18:00:00.000Z',
  jobs: [{ jobNumber: '1513', partName: 'Lever', cavities: 8, partsPerShot: 8, atos: { minPerPart: 3 }, estimateFrom: {} }],
  tasks, completions: {}, people: [{ id: 'alex', label: 'Alex', active: true }], reasons: ['Tool change'], settings: {}, history: {},
});

export const tests = {
  'set the folder and back up now': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', desktop: '1' });
    await settings(page);
    await page.click('[data-backup-now]');
    await page.waitForFunction(() => window.__fake.files.has('S:/Queue/queue-board.json'));
    const files = await page.evaluate(() => [...window.__fake.files.keys()].sort());
    assert.ok(files.includes('S:/Queue/backups/queue-board-2026-12-02.json'));
    assert.equal((await page.textContent('[data-backup]')).trim(), 'Backup saved 10:42');
    assert.match(await page.textContent('[data-storage]'), /3 weeks of history/);
    await shot(page, 'admin-settings');
  },
  'a failed backup shows in the header': async ({ open, assert }) => {
    const page = await open({ role: 'admin', desktop: '1' });
    await settings(page);
    await page.click('[data-backup-now]');
    await page.waitForFunction(() => window.__fake.files.has('S:/Queue/queue-board.json'));
    await page.evaluate(() => { window.__fake.fsFail = true; });
    await page.click('[data-backup-now]');
    await page.waitForFunction(() => document.querySelector('[data-backup]').textContent.includes('failed'));
    assert.equal((await page.textContent('[data-backup]')).trim(), 'Backup failed — last saved 10:42');
  },
  'import: a bad file changes nothing, a good one replaces after confirming': async ({ open, assert }) => {
    const page = await open({ role: 'admin', desktop: '1' });
    await page.click('[data-tab="settings"]');
    await page.setInputFiles('input[name="importFile"]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
    assert.match(await page.textContent('[data-import-error]'), /not valid JSON/);
    await page.setInputFiles('input[name="importFile"]', { name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(snapshot([{ id: 'k1', machine: 'Atos Q', jobNumber: '1513', parts: 8, status: 'waiting', rank: 1, statusLog: [] }])) });
    await page.click('[data-confirm-import]');
    await page.waitForFunction(async () => (await window.__fake.mem.getDoc('tasks/q1')) === null);
    await page.click('[data-tab="board"]');
    const ids = await page.$$eval('article[data-task]', (els) => els.map((e) => e.dataset.task));
    assert.deepEqual(ids, ['k1']);
  },
  'a full database shows a warning with Archive oldest weeks now': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', desktop: '1' });
    await page.evaluate(() => window.__fake.denyWrites('tasks/', 'quota_exceeded'));
    await page.click('[data-task="q4"] [data-urgent]');
    await page.waitForSelector('[data-quota]');
    assert.match(await page.textContent('[data-quota]'), /database is full/);
    assert.equal(await page.locator('[data-quota] [data-archive-now]').count(), 1);
    await shot(page, 'admin-quota');
  },
  'without the desktop app: install button and status note': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal((await page.textContent('[data-backup]')).trim(), 'Backups run from the desktop app on the admin PC');
    await page.click('[data-tab="settings"]');
    assert.equal((await page.textContent('[data-install]')).trim(), 'Install as app');
    assert.equal(await page.locator('[data-backup-now]').count(), 0);
  },
};
