// Runs the real Electron app twice (two "PCs" with their own settings) on one shared temp folder.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');
const electronPath = require('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shared = mkdtempSync(path.join(tmpdir(), 'lqb-share-'));
const out = path.join(root, 'test/out');

async function launch(name, userData = mkdtempSync(path.join(tmpdir(), `lqb-${name}-`))) {
  const app = await electron.launch({
    executablePath: electronPath, cwd: root, args: ['--no-sandbox', root],
    env: { ...process.env, LQB_TEST_FOLDER: shared, LQB_USER_DATA: userData, LQB_PHONE_PORT: '0' },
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

// The separate TV window, for a TV plugged into a machine's PC: opened from This PC, read-only, closed by hand,
// and reopened where it was when the app starts again.
let aUserData = null;
let bUserData = null;
await step('TV window: This PC opens a second, read-only window with the TV board; closing it by hand keeps it closed', async () => {
  bUserData = await b.app.evaluate(({ app }) => app.getPath('userData'));
  if (await b.win.$('[data-dialog="card"]')) await b.win.keyboard.press('Escape');
  await b.win.click('[data-me-menu]');
  await b.win.click('[data-open-pc]');
  await b.win.click('[data-tv-window-open]');
  const tv = await b.app.waitForEvent('window');
  await tv.waitForSelector('.tv [data-ready], [data-ready] .tv', { timeout: 15000 });
  assert.match(await tv.title(), /TV screen/);
  await b.win.waitForSelector('[data-tv-window-close]');
  assert.equal(await tv.evaluate(() => [typeof require, typeof process].join(',')), 'undefined,undefined', 'no Node access');
  // It shows what the main window's PC adds: the admin adds a machine-free Task List item; the TV header counts it.
  const files = () => readdirSync(path.join(shared), { recursive: true }).map(String).filter((f) => /-tv/.test(f));
  await tv.waitForTimeout(4000);
  assert.deepEqual(files(), [], 'the TV window writes nothing to the data folder');
  const cfg = await b.win.evaluate(() => window.lab.config.get());
  assert.equal(cfg.tvWindow.open, true);
  await tv.screenshot({ path: path.join(out, 'electron-tv-window.png') });
  await b.win.click('[data-tv-window-close]');
  await b.win.waitForSelector('[data-tv-window-open]');
  assert.equal((await b.win.evaluate(() => window.lab.config.get())).tvWindow.open, false, 'closed by hand: stays closed');
  assert.equal(b.app.windows().length, 1);
  // Open it again and quit the app: it reopens with the app.
  await b.win.click('[data-tv-window-open]');
  await b.app.waitForEvent('window');
  await b.win.waitForSelector('[data-tv-window-close]');
  await b.app.evaluate(() => { const t = globalThis.__lqbTv(); t.setBounds({ x: 40, y: 30, width: 900, height: 540 }); t.emit('moved'); });
  await new Promise((r) => setTimeout(r, 800));
});

await step('Tag photos: the key stays in the main process; the bridge reads a photo; a bad key gets plain words from the real SDK', async () => {
  aUserData = await a.app.evaluate(({ app }) => app.getPath('userData'));
  const st = await a.win.evaluate(() => window.lab.claude.status());
  assert.equal(st.hasKey, false);
  assert.equal(st.model, 'claude-opus-5-6');
  assert.equal((await a.win.evaluate(() => window.lab.claude.setKey('not-a-key'))).code, 'bad-key');
  assert.equal((await b.win.evaluate(() => window.lab.claude.setKey('sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxx'))).code, 'not-allowed', 'only an admin PC holds a key');
  assert.equal((await a.win.evaluate(() => window.lab.claude.readTag({ image: 'AAAA', mediaType: 'image/jpeg' }))).code, 'no-key');
  // A photo in the inbox, read through the bridge as base64.
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  mkdirSync(path.join(shared, 'inbox'), { recursive: true });
  writeFileSync(path.join(shared, 'inbox', 'IMG_1.jpg'), bytes);
  assert.equal(await a.win.evaluate(() => window.lab.fs.readBase64('inbox/IMG_1.jpg').then((r) => r.value ?? r)), bytes.toString('base64'));
  // A dropped or pasted photo is written by the page through the bridge (as .part, then renamed).
  await a.win.evaluate((b64) => window.lab.fs.writeBase64('inbox/x.jpg.part', b64).then(() => window.lab.fs.rename('inbox/x.jpg.part', 'inbox/x.jpg')), bytes.toString('base64'));
  assert.deepEqual(readFileSync(path.join(shared, 'inbox', 'x.jpg')), bytes);
  if (st.canEncrypt) {
    assert.equal((await a.win.evaluate(() => window.lab.claude.setKey('sk-ant-api03-thisisnotarealkey000000000000'))).ok, true);
    assert.equal(JSON.stringify(await a.win.evaluate(() => window.lab.config.get())).includes('claudeKey'), false, 'the page never gets the key');
    assert.ok(!readFileSync(path.join(aUserData, 'config.json'), 'utf8').includes('thisisnotarealkey'), 'stored encrypted');
    const test = await a.win.evaluate(() => window.lab.claude.test());
    assert.equal(test.ok, false);
    assert.ok(['auth', 'network'].includes(test.code), `${test.code}: ${test.message}`);
    console.log(`    (key test with a made-up key: ${test.code})`);
    await a.win.evaluate(() => window.lab.claude.setKey(null));
  } else console.log('    (no safeStorage on this machine: key saving not tried)');
  rmSync(path.join(shared, 'inbox'), { recursive: true, force: true });
});

await step('Photos from a phone: off until turned on, on the admin PC only; a photo sent over the network lands in the inbox', async () => {
  assert.equal((await a.win.evaluate(() => window.lab.phone.status())).on, false);
  assert.equal((await b.win.evaluate(() => window.lab.phone.set({ on: true }))).on, false, 'a team PC never receives photos');
  const st = await a.win.evaluate(() => window.lab.phone.set({ on: true }));
  assert.equal(st.on, true, st.error);
  const { key } = JSON.parse(readFileSync(path.join(await a.app.evaluate(({ app }) => app.getPath('userData')), 'config.json'), 'utf8')).phone;
  assert.ok(!JSON.stringify(await a.win.evaluate(() => window.lab.config.get())).includes(key));
  const at = `http://127.0.0.1:${st.port}/p/${key}`;
  assert.equal((await fetch(at)).status, 200);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
  assert.equal((await fetch(`${at}/photo`, { method: 'POST', body: jpg })).status, 200);
  const names = readdirSync(path.join(shared, 'inbox')).filter((n) => n.startsWith('lqb-phone-'));
  assert.equal(names.length, 1);
  assert.deepEqual(readFileSync(path.join(shared, 'inbox', names[0])), jpg);
  // A printed poster is remembered with its key; a new code makes it out of date and shuts out the old address.
  const pick = (s) => s.poster && s.poster.works;
  assert.equal(pick(await a.win.evaluate((x) => window.lab.phone.set({ poster: x, wifi: ' Lab ' }), st.addresses[0]?.address || 'none')), Boolean(st.addresses.length));
  const renewed = await a.win.evaluate(() => window.lab.phone.set({ renew: true }));
  assert.deepEqual([pick(renewed), renewed.wifi, renewed.on], [false, 'Lab', true]);
  assert.equal((await fetch(at)).status, 404);
  await a.win.evaluate(() => window.lab.phone.set({ on: false }));
  await assert.rejects(fetch(at));
  rmSync(path.join(shared, 'inbox'), { recursive: true, force: true });
});

await step('MR tags: a technician saves a PDF of one sheet (A4, 6 tags); the admin PC sees the print run', async () => {
  const pdfPath = path.join(mkdtempSync(path.join(tmpdir(), 'lqb-pdf-')), 'tags.pdf');
  // The Save dialog is the system's own: answer it with a path.
  await b.app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, pdfPath);
  if (await b.win.locator('[data-tv-window-close]').count()) await b.win.keyboard.press('Escape');
  await b.win.click('[data-me-menu]');
  await b.win.click('[data-open-mr-tags]');
  await b.win.waitForSelector('[data-dialog="mr-tags"]');
  await b.win.click('[data-mr-pdf]');
  await b.win.waitForSelector('[data-mr-done]', { timeout: 20000 });
  assert.match(await b.win.textContent('[data-mr-done]'), /Saved: MR-000001 to MR-000006/);
  const pdf = readFileSync(pdfPath);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const text = pdf.toString('latin1');
  assert.equal((text.match(/\/Type\s*\/Page[^s]/g) || []).length, 1, 'one page');
  assert.match(text, /\/MediaBox\s*\[0 0 59[45]\.\d+ 84[12]\.\d+\]/, 'A4');
  await b.win.screenshot({ path: path.join(out, 'electron-mr-tags.png') });
  await b.win.keyboard.press('Escape');
  await a.win.click('[data-me-menu]');
  await a.win.click('[data-open-mr-tags]');
  await a.win.waitForFunction(() => document.querySelector('[data-mr-start]')?.value === '7', null, { timeout: 15000 });
  assert.match(await a.win.textContent('[data-mr-recent]'), /MR-000001 – MR-000006.*Alex/s);
  await a.win.keyboard.press('Escape');
});

await a.app.close();
await b.app.close();

await step('TV window: reopens where it was when the app starts again', async () => {
  const saved = JSON.parse(readFileSync(path.join(bUserData, 'config.json'), 'utf8')).tvWindow;
  assert.equal(saved.open, true, 'quitting the app keeps it marked open');
  assert.deepEqual([saved.bounds.width, saved.bounds.height], [900, 540]);
  const c = await launch('team-again', bUserData);
  for (let i = 0; i < 40 && c.app.windows().length < 2; i += 1) await new Promise((r) => setTimeout(r, 250));
  assert.equal(c.app.windows().length, 2, 'main window and TV window');
  const b2 = await c.app.evaluate(() => globalThis.__lqbTv().getBounds());
  assert.deepEqual([b2.width, b2.height], [900, 540]);
  await c.app.close();
});

// The "installer" here is a small script that notes how it was started (the real one: test/windows/update.mjs, in CI).
await step('Auto-update: finds a newer version in the update folder, installs it on click and on closing', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lqb-upd-'));
  const log = path.join(folder, 'ran.txt');
  const name = 'LabQueueBoard-Setup-99.0.0.exe';
  const text = `#!/bin/sh\necho "$@" >> '${log}'\n`;
  writeFileSync(path.join(folder, name), text, { mode: 0o755 });
  writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ size: text.length, sha256: createHash('sha256').update(text).digest('hex') }));
  const go = async (userData, env = {}) => {
    const app = await electron.launch({ executablePath: electronPath, cwd: root, args: ['--no-sandbox', root], env: { ...process.env, LQB_TEST_FOLDER: shared, LQB_USER_DATA: userData, LQB_PHONE_PORT: '0', LQB_UPDATE_FOLDER: folder, LQB_UPDATE_API: 'http://127.0.0.1:9/none', ...env } });
    const win = await app.firstWindow();
    await win.waitForSelector('[data-ready]');
    return { app, win };
  };
  const ran = async (n) => { for (let i = 0; i < 60; i += 1) { const l = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []; if (l.length >= n) return l; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`the installer did not run ${n} times`); };
  const c = await go(bUserData);
  await c.win.waitForSelector('[data-update-now]', { timeout: 15000 });
  await c.win.screenshot({ path: path.join(out, 'electron-update.png') });
  const gone = new Promise((r) => c.app.once('close', r));
  await c.win.click('[data-update-now]');
  assert.deepEqual(await ran(1), ['--updated /S --force-run']);
  await gone; // it closes itself, so the installer can replace it
  const d = await go(bUserData);
  await d.win.waitForSelector('[data-update-now]', { timeout: 15000 });
  await d.app.close();
  assert.equal((await ran(2))[1], '--updated /S', 'closing: it does not open again');
  // Two tries, and still the old version: no more by itself, and it says so.
  const e = await go(bUserData);
  await e.win.waitForSelector('[data-update-now]', { timeout: 15000 });
  assert.match(await e.win.textContent('[data-update-note]'), /could not be installed by itself/);
  await e.app.close();
  await new Promise((r) => setTimeout(r, 800));
  assert.equal((await ran(2)).length, 2);
  assert.deepEqual(readdirSync(folder).sort(), [name, `${name}.json`, 'ran.txt'], 'nothing else is deleted, nothing left behind in the update folder');
});

await step('Job folders: real folders are made after the lead turns them on, files are counted, and nothing goes away', async () => {
  const drive = mkdtempSync(path.join(tmpdir(), 'lqb-eng-'));
  const job = path.join(drive, '2026 Jobs 2261 -', '2265 - Poly Nova - FLVV Seal Carrier');
  const dev = path.join(job, '8 - Dimensionals', '2. Development Dimensionals');
  mkdirSync(dev, { recursive: true });
  mkdirSync(path.join(drive, '2238 Vari-Roll'));
  writeFileSync(path.join(dev, 'keep me.txt'), 'x');
  const app = await electron.launch({ executablePath: electronPath, cwd: root, args: ['--no-sandbox', root], env: { ...process.env, LQB_TEST_FOLDER: shared, LQB_USER_DATA: aUserData, LQB_PHONE_PORT: '0', LQB_JOBS_FOLDER: drive } });
  const win = await app.firstWindow();
  await win.waitForSelector('[data-ready]');
  await win.fill('input[name="pin"]', '2468');
  await win.click('[data-pin-submit]');
  await win.click('[data-folders-review]');
  await win.click('[data-folders-turn-on]:not([disabled])');
  await win.waitForSelector('[data-folders-on]');
  await win.click('[data-close-folders]');
  await win.click('[data-tab="board"]');
  await win.click('[data-add]');
  await win.click('[data-add-kind="other"]');
  await win.fill('[data-dialog="add"] input[name="title"]', 'Analysis');
  await win.fill('[data-dialog="add"] input[name="time"]', '20');
  await win.click('[data-dialog="add"] [data-pick-machine="Atos Q"]');
  await win.fill('[data-dialog="add"] input[name="job"]', '2265');
  await win.fill('[data-dialog="add"] input[name="partName"]', 'Seal Carrier');
  await win.click('[data-submit]');
  let made = null;
  for (let i = 0; i < 150 && !made; i += 1) { made = readdirSync(dev).find((n) => /^\d{8} - MSC-\d{6} \(Analysis\)$/.test(n)) || null; await new Promise((r) => setTimeout(r, 100)); }
  assert.ok(made, readdirSync(dev).join());
  for (let i = 0; i < 30 && !existsSync(path.join(dev, made, 'Counted STLs')); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(readdirSync(path.join(dev, made)), ['Counted STLs']);
  // The page can't reach outside the drive's folder, or do anything but these four things.
  assert.deepEqual(await win.evaluate(() => Object.keys(window.lab.jobs).sort()), ['open', 'pick', 'status', 'sync']);
  assert.equal((await win.evaluate(() => window.lab.jobs.open('../../etc'))).ok, false);
  await app.close();
  assert.equal(readFileSync(path.join(dev, 'keep me.txt'), 'utf8'), 'x');
  assert.deepEqual([readdirSync(drive).sort(), readdirSync(path.join(drive, '2238 Vari-Roll'))], [['2026 Jobs 2261 -', '2238 Vari-Roll'].sort(), []]);
});
console.log(failed ? `# fail ${failed}` : '# all electron checks passed');
process.exit(failed ? 1 : 0);
