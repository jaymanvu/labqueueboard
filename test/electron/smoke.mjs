// Runs the real Electron app twice (two "PCs" with their own settings) on one shared temp folder.
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');
const electronPath = require('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shared = mkdtempSync(path.join(tmpdir(), 'lqb-share-'));
const out = path.join(root, 'test/out');

async function launch(name) {
  const app = await electron.launch({
    executablePath: electronPath, cwd: root, args: ['--no-sandbox', root],
    env: { ...process.env, LQB_TEST_FOLDER: shared, LQB_USER_DATA: mkdtempSync(path.join(tmpdir(), `lqb-${name}-`)) },
  });
  const win = await app.firstWindow();
  await win.waitForSelector('[data-ready]');
  return { app, win };
}

let failed = 0;
const step = async (title, fn) => {
  try { await fn(); console.log(`ok - ${title}`); } catch (e) { failed += 1; console.log(`not ok - ${title}\n  ${e.message.split('\n').join('\n  ')}`); }
};

const a = await launch('admin');
await step('admin PC: first run sets folder, role, PIN and name', async () => {
  await a.win.click('[data-pick-folder]');
  await a.win.waitForSelector('[data-role="admin"]');
  await a.win.click('[data-role="admin"]');
  await a.win.waitForSelector('input[name="confirm"]');
  await a.win.fill('input[name="pin"]', '2468');
  await a.win.fill('input[name="confirm"]', '2468');
  await a.win.click('[data-pin-submit]');
  await a.win.waitForSelector('input[name="newName"]');
  await a.win.fill('input[name="newName"]', 'Lead');
  await a.win.click('[data-add-me]');
  await a.win.waitForSelector('[data-me-menu]');
  await a.win.click('[data-me-menu]'); // People & reasons is in the "<name> ▾" menu
  await a.win.click('[data-tab="people"]');
  await a.win.fill('input[name="personName"]', 'Alex');
  await a.win.click('[data-add-person]');
  await a.win.waitForSelector('[data-person] >> text=Alex');
  await a.win.click('[data-tab="tasklist"]');
  await a.win.click('[data-add]');
  await a.win.fill('[data-dialog="item"] input[name="title"]', 'Calibrate height gauge');
  await a.win.selectOption('[data-dialog="item"] select[name="assignee"]', { label: 'Alex' });
  await a.win.click('[data-submit-item]');
  await a.win.waitForSelector('[data-item] >> text=Calibrate height gauge');
  await a.win.screenshot({ path: path.join(out, 'electron-admin.png') });
});

const b = await launch('team');
await step('team PC: same folder, sees the item and completes it', async () => {
  await b.win.click('[data-pick-folder]');
  await b.win.waitForSelector('[data-role="team"]');
  await b.win.click('[data-role="team"]');
  await b.win.waitForSelector('[data-who-switch]');
  await b.win.click('[data-who-switch]');
  await b.win.click('[data-who] >> text=Alex');
  await b.win.waitForSelector('[data-my] >> text=Calibrate height gauge');
  await b.win.click('[data-my] [data-complete]');
  await b.win.waitForSelector('[data-my] >> text=Completed at');
  await b.win.screenshot({ path: path.join(out, 'electron-team.png') });
});

await step('admin PC sees the completion within a few seconds', async () => {
  await a.win.waitForFunction(() => !document.querySelector('[data-item]'), null, { timeout: 15000 });
});

await step('pop-up notifications: off until switched on in This PC; then a new item for Alex pops up and a click opens it', async () => {
  const off = await b.win.evaluate(() => window.lab.notify.show({ id: 'x', title: 'Test', body: '' }));
  assert.equal(off.shown, false);
  assert.equal(off.code, 'off');
  await b.win.click('[data-me-menu]'); // This PC… is in the "<name> ▾" menu
  await b.win.click('[data-open-pc]');
  await b.win.check('[data-notifications]');
  await b.win.click('[data-pc-menu] .top button');
  const cfg = await b.win.evaluate(() => window.lab.config.get());
  assert.equal(cfg.notifications, true, 'the main process keeps the new setting');
  const bad = await b.win.evaluate(() => window.lab.notify.show({ id: '', title: 'x' }));
  assert.equal(bad.code, 'bad-note');
  await a.win.click('[data-add]');
  await a.win.fill('[data-dialog="item"] input[name="title"]', 'Check the granite plate');
  await a.win.selectOption('[data-dialog="item"] select[name="assignee"]', { label: 'Alex' });
  await a.win.click('[data-submit-item]');
  await b.app.evaluate(async () => {
    for (let i = 0; i < 60 && !(globalThis.__lqbNotes && globalThis.__lqbNotes.size); i += 1) await new Promise((r) => setTimeout(r, 250));
  });
  const titles = await b.app.evaluate(() => [...globalThis.__lqbNotes.values()].map((n) => `${n.title}|${n.body}`));
  assert.deepEqual(titles, ['New Task List item for you|Check the granite plate (Task List), from Lead']);
  await b.app.evaluate(() => { [...globalThis.__lqbNotes.values()][0].emit('click'); });
  await b.win.waitForSelector('[data-dialog="card"] >> text=Check the granite plate');
});

await step('the page has no Node access', async () => {
  const leaked = await a.win.evaluate(() => [typeof require, typeof process].join(','));
  assert.equal(leaked, 'undefined,undefined');
});

await step('file links: the main process refuses web addresses and relative paths, and says when a file is gone', async () => {
  const r = await a.win.evaluate(async (dir) => ({
    web: await window.lab.links.open('https://example.com/report.pdf'),
    fileUrl: await window.lab.links.show('file:///etc/hosts'),
    relative: await window.lab.links.open('report.pdf'),
    notText: await window.lab.links.open({ path: '/etc/hosts' }),
    program: await window.lab.links.open('/usr/bin/setup.exe'),
    gone: await window.lab.links.open(`${dir}/no-such-report.pdf`),
    goneShow: await window.lab.links.show(`${dir}/no-such-folder`),
  }), shared);
  assert.equal(r.web.code, 'bad-path');
  assert.equal(r.fileUrl.code, 'bad-path');
  assert.equal(r.relative.code, 'bad-path');
  assert.equal(r.notText.code, 'bad-path');
  assert.equal(r.program.code, 'runnable');
  assert.equal(r.gone.code, 'not-found');
  assert.equal(r.goneShow.code, 'not-found');
});

await a.app.close();
await b.app.close();
console.log(failed ? `# fail ${failed}` : '# all electron checks passed');
process.exit(failed ? 1 : 0);
