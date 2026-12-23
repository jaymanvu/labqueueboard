// Lab Queue Board — Electron main process. Owns the PC's own settings and all file access; the page
// only reaches the chosen data folder through the narrow bridge in preload.cjs.
import { app, BrowserWindow, Menu, ipcMain, dialog, shell, Notification, screen, safeStorage, net, powerMonitor } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createNodeFs } from '../src/node/nodeFs.js';
import { mirrorLatestBackup, listLocalBackups, readLocalBackup } from '../src/node/mirror.js';
import { linkAction, linkPathProblem } from '../src/node/linkPath.js';
import { createJobFolders, DEFAULT_JOBS_FOLDER } from '../src/node/jobFolders.js';
import { createUpdater, afterStart, DEFAULT_UPDATE_FOLDER, RELEASE_API } from '../src/node/updater.js';
import Anthropic from '@anthropic-ai/sdk';
import { readTag, testKey, TAG_MODEL } from '../src/node/tagReader.js';
import { createPhoneServer, lanAddresses, newPhoneKey, PHONE_PORT } from '../src/node/phoneServer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.env.LQB_USER_DATA) app.setPath('userData', process.env.LQB_USER_DATA); // tests: isolated PC settings

const FS_OPS = new Set(['ready', 'readText', 'readBase64', 'writeBase64', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'removeDir', 'stat', 'exists', 'createExclusive']);
const CONFIG_KEYS = new Set(['role', 'person', 'resetTeamName', 'startWithWindows', 'notifications']);

let config = {};
let dataFs = null;
let win = null;
let tvWin = null; // the separate TV window (This PC → Open TV window), if open
let quitting = false;

const configFile = () => path.join(app.getPath('userData'), 'config.json');
async function loadConfig() {
  try { config = JSON.parse(await fsp.readFile(configFile(), 'utf8')); } catch { config = {}; }
  if (!config.pcId) { config.pcId = randomUUID().slice(0, 8); await saveConfig(); }
}
async function saveConfig() {
  await fsp.mkdir(app.getPath('userData'), { recursive: true });
  await fsp.writeFile(`${configFile()}.tmp`, JSON.stringify(config, null, 2));
  await fsp.rename(`${configFile()}.tmp`, configFile());
}
let pendingFolder = null;
const bindFolder = () => { dataFs = config.folder ? createNodeFs(config.folder) : null; };

ipcMain.handle('fs', async (_e, op, ...args) => {
  if (!FS_OPS.has(op)) return { ok: false, code: 'EINVAL', message: `Unknown operation ${op}` };
  if (!dataFs) return { ok: false, code: 'ROOT_MISSING', message: 'No data folder chosen yet' };
  try { return { ok: true, value: await dataFs[op](...args) }; } catch (e) { return { ok: false, code: e.code || null, message: e.message }; }
});
// The page gets this PC's settings without the stored Claude API key (even encrypted, it stays in the main process).
const pageConfig = () => { const { claudeKey: _k, phone: _p, ...rest } = config; return rest; };
ipcMain.handle('config:get', () => pageConfig());
ipcMain.handle('config:set', async (_e, patch) => {
  for (const [k, v] of Object.entries(patch || {})) if (CONFIG_KEYS.has(k)) config[k] = v;
  if ('startWithWindows' in (patch || {})) app.setLoginItemSettings({ openAtLogin: Boolean(patch.startWithWindows) });
  await saveConfig();
  if ('role' in (patch || {})) await applyPhone();
  return pageConfig();
});
ipcMain.handle('folder:pick', async () => {
  let folder = process.env.LQB_TEST_FOLDER || null;
  if (!folder) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose the data folder', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    folder = r.filePaths[0];
  }
  // Try the folder first: file operations go to it, but it is saved only once the page keeps it.
  dataFs = createNodeFs(folder);
  pendingFolder = folder;
  return folder;
});
ipcMain.handle('folder:keep', async (_e, keep) => {
  if (keep && pendingFolder) { config.folder = pendingFolder; await saveConfig(); }
  pendingFolder = null;
  bindFolder();
  await applyPhone();
  return config.folder || null;
});
ipcMain.handle('file:save', async (_e, { defaultName, data }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName });
  if (r.canceled || !r.filePath) return { saved: false };
  await fsp.writeFile(r.filePath, data, 'utf8');
  return { saved: true, path: r.filePath };
});
// MR tags: the page sends the finished sheet (one HTML document, no script, no outside files). It is laid out in a
// hidden window with scripts off and printed (the usual print dialog) or saved as a PDF at A4, 100%, no margins.
// Results: {ok: true, path?} or {ok: false, code: 'cancelled' | 'failed', message}.
// ---- Tag photos: Claude API key and reading tag photos (src/node/tagReader.js) ----
// The key is this PC's own (an admin PC that reads the inbox), saved in config.json encrypted with safeStorage
// (Windows DPAPI: only this Windows user on this PC can decrypt it). It never goes to the page or the data folder.
const fromMain = (e) => Boolean(win && e.sender === win.webContents);
function claudeKey() {
  if (!config.claudeKey) return null;
  try { return safeStorage.decryptString(Buffer.from(config.claudeKey, 'base64')); } catch { return null; }
}
const claudeClient = () => { const key = claudeKey(); return key ? new Anthropic({ apiKey: key }) : null; };
// ---- Photos from a phone (src/node/phoneServer.js): an admin PC, only while it is switched on ----
let phoneError = null;
const phonePort = () => Number(process.env.LQB_PHONE_PORT ?? PHONE_PORT);
let phoneListening = null; // the port in use
const phoneServer = createPhoneServer({ getFs: () => dataFs, onPhoto: () => { if (win && !win.isDestroyed()) win.webContents.send('phone:photo'); } });
async function applyPhone() {
  const want = Boolean(config.phone && config.phone.on && config.phone.key && config.role === 'admin' && config.folder);
  phoneError = null;
  try {
    if (!want) { await phoneServer.stop(); phoneListening = null; } else if (phoneServer.running) phoneServer.setKey(config.phone.key);
    else phoneListening = (await phoneServer.start({ key: config.phone.key, port: phonePort() })).port;
  } catch (e) {
    phoneListening = null;
    phoneError = e.code === 'EADDRINUSE' ? `Another program on this PC is using port ${phonePort()}.` : `Couldn't start (${e.code || e.message}).`;
  }
}
function phoneStatus() {
  const { key, wifi = '', poster = null } = config.phone || {};
  const found = phoneServer.running ? lanAddresses() : [];
  // The PC's name too: a poster with it keeps working when the address changes, on networks that look names up.
  if (found.length && /^[a-z0-9-]{1,63}$/i.test(os.hostname())) found.push({ address: os.hostname(), name: 'pc-name' });
  return {
    on: phoneServer.running, error: phoneError, port: phoneListening, wifi,
    addresses: found.map((a) => ({ ...a, url: `http://${a.address}:${phoneListening}/p/${key}` })),
    // The last poster printed, and whether its QR code still opens the page.
    poster: poster ? { address: poster.address, works: poster.key === key && found.some((a) => a.address === poster.address) } : null,
  };
}
ipcMain.handle('phone:status', (e) => (fromMain(e) && config.role === 'admin' ? phoneStatus() : { on: false, addresses: [] }));
ipcMain.handle('phone:set', async (e, { on, renew, wifi, poster } = {}) => {
  if (!fromMain(e) || config.role !== 'admin') return { on: false, addresses: [], error: 'Only an admin PC can receive photos from a phone.' };
  const old = config.phone || {};
  config.phone = { ...old, on: on === undefined ? Boolean(old.on) : Boolean(on), key: renew || !old.key ? newPhoneKey() : old.key };
  if (typeof wifi === 'string') config.phone.wifi = wifi.trim().slice(0, 60);
  if (typeof poster === 'string') config.phone.poster = { address: poster.slice(0, 80), key: config.phone.key };
  await saveConfig();
  await applyPhone();
  return phoneStatus();
});
ipcMain.handle('claude:status', () => ({ hasKey: Boolean(claudeKey()), canEncrypt: safeStorage.isEncryptionAvailable(), model: TAG_MODEL, role: config.role || null }));
ipcMain.handle('claude:setKey', async (e, key) => {
  if (!fromMain(e) || config.role !== 'admin') return { ok: false, code: 'not-allowed' };
  if (key == null || key === '') { delete config.claudeKey; await saveConfig(); return { ok: true, hasKey: false }; }
  const k = String(key).trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) return { ok: false, code: 'bad-key', message: 'That doesn\'t look like a Claude API key (it starts with sk-ant-).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, code: 'no-encryption', message: "This PC can't store the key safely." };
  config.claudeKey = safeStorage.encryptString(k).toString('base64');
  await saveConfig();
  return { ok: true, hasKey: true };
});
ipcMain.handle('claude:test', async (e) => {
  if (!fromMain(e)) return { ok: false, code: 'not-allowed' };
  const client = claudeClient();
  return client ? testKey({ client }) : { ok: false, code: 'no-key', message: 'No Claude API key on this PC.' };
});
ipcMain.handle('claude:readTag', async (e, { image, mediaType, crops = [] } = {}) => {
  if (!fromMain(e)) return { ok: false, code: 'not-allowed' };
  if (typeof image !== 'string' || image.length > 15e6) return { ok: false, code: 'unreadable', message: 'Not a photo' };
  // Close-ups of the tags found by their QR codes (at most 12, each a JPEG the page made).
  if (!Array.isArray(crops) || crops.length > 12 || crops.some((c) => !c || !/^(MR|PRD)-\d{6}$/.test(c.mr) || typeof c.jpeg !== 'string' || c.jpeg.length > 5e6)) return { ok: false, code: 'unreadable', message: 'Bad close-ups' };
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) return { ok: false, code: 'unreadable', message: 'Not a photo type Claude reads' };
  const client = claudeClient();
  if (!client) return { ok: false, code: 'no-key', message: 'No Claude API key on this PC (Settings → Tag photo reading).' };
  return readTag({ client, image, mediaType, crops: crops.map((c) => ({ mr: c.mr, jpeg: c.jpeg })) });
});
ipcMain.handle('tags:output', async (e, { html, mode, defaultName } = {}) => {
  if (!win || e.sender !== win.webContents) return { ok: false, code: 'failed', message: 'Not from the main window' };
  if (typeof html !== 'string' || html.length > 20e6 || !html.startsWith('<!DOCTYPE html>')) return { ok: false, code: 'failed', message: 'Not a tag sheet' };
  let target = null;
  if (mode === 'pdf') {
    const r = await dialog.showSaveDialog(win, { defaultPath: String(defaultName || 'MR tags.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: false, code: 'cancelled' };
    target = r.filePath;
  }
  const tmp = path.join(os.tmpdir(), `lqb-mr-tags-${randomUUID()}.html`);
  const sheet = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  sheet.webContents.on('will-navigate', (ev) => ev.preventDefault());
  sheet.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await fsp.writeFile(tmp, html, 'utf8');
    await sheet.loadFile(tmp);
    if (mode === 'pdf') {
      const pdf = await sheet.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { marginType: 'none' } });
      await fsp.writeFile(target, pdf);
      return { ok: true, path: target };
    }
    return await new Promise((resolve) => {
      sheet.webContents.print({ silent: false, printBackground: true, margins: { marginType: 'none' }, pageSize: 'A4', scaleFactor: 100 },
        (success, reason) => resolve(success ? { ok: true } : { ok: false, code: /cancel/i.test(String(reason)) ? 'cancelled' : 'failed', message: String(reason || '') }));
    });
  } catch (err) {
    return { ok: false, code: 'failed', message: String((err && err.message) || err) };
  } finally {
    if (!sheet.isDestroyed()) sheet.destroy();
    fsp.rm(tmp, { force: true }).catch(() => {});
  }
});
// File links on cards: only an absolute local or network-share path string is accepted (no web addresses,
// no relative paths), and nothing is read or written: the file is opened with its own program or shown in
// Explorer. Programs and scripts are not opened.
const linkOs = {
  exists: async (p) => { try { await fsp.stat(p); return true; } catch { return false; } },
  openPath: (p) => shell.openPath(p),
  showItemInFolder: (p) => shell.showItemInFolder(p),
};
ipcMain.handle('link:open', (_e, p) => linkAction('open', p, linkOs));
ipcMain.handle('link:show', (_e, p) => linkAction('show', p, linkOs));
ipcMain.handle('link:pick', async (_e, kind) => {
  const r = await dialog.showOpenDialog(win, {
    title: kind === 'folder' ? 'Choose the folder to link' : 'Choose the file to link',
    properties: [kind === 'folder' ? 'openDirectory' : 'openFile'],
  });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return linkPathProblem(p) ? null : p;
});
// Pop-up notifications (This PC → Show pop-up notifications): shown by the main process, which keeps each
// one until it is clicked or closed (Windows drops the click otherwise). Only plain short text is shown,
// never on the TV, and only while this PC has them switched on. A click brings the window to the front and
// tells the page which card to open.
const notes = new Map();
const NOTE_KEEP = 20;
const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
ipcMain.handle('notify:show', (_e, note) => {
  if (!config.notifications || config.role === 'tv') return { shown: false, code: 'off' };
  const id = cleanText(note && note.id, 200);
  const title = cleanText(note && note.title, 120);
  const body = cleanText(note && note.body, 300);
  if (!id || !title) return { shown: false, code: 'bad-note' };
  const n = new Notification({ title, body, silent: false });
  const forget = () => { notes.delete(id); };
  n.on('click', () => {
    forget();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    win.webContents.send('notify:click', id);
  });
  n.on('close', forget);
  notes.set(id, n);
  while (notes.size > NOTE_KEEP) notes.delete(notes.keys().next().value);
  if (!Notification.isSupported()) return { shown: false, code: 'unsupported' };
  n.show();
  return { shown: true };
});
if (process.env.LQB_TEST_FOLDER) globalThis.__lqbNotes = notes; // tests: click a notification from outside

ipcMain.handle('tv:set', (_e, on) => {
  if (!win) return;
  win.setFullScreen(Boolean(on));
  win.setMenuBarVisibility(!on);
});
ipcMain.handle('backup:mirror', async () => (config.folder
  ? mirrorLatestBackup(config.folder, path.join(app.getPath('userData'), 'backups'))
  : { copied: null }));
// This PC's own copies of the daily backups (Settings → Restore lists them; only daily copy names are read).
const localBackupDir = () => path.join(app.getPath('userData'), 'backups');
ipcMain.handle('backup:local:list', async () => ({ dir: localBackupDir(), files: await listLocalBackups(localBackupDir()) }));
ipcMain.handle('backup:local:read', async (_e, name) => {
  try { return { ok: true, value: await readLocalBackup(localBackupDir(), name) }; } catch (e) { return { ok: false, code: e.code || 'error', message: String(e.message || e) }; }
});
// ---- The separate TV window: a second, read-only window showing the TV board, to drag onto a TV plugged into this
// PC. Its place, size and full screen are remembered (config.tvWindow), and it reopens there when the app starts.
const TV_DEFAULT = { width: 1280, height: 720 };
const onSomeDisplay = (b) => b && screen.getAllDisplays().some(({ workArea: a }) =>
  b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y);
let tvSaveTimer = null;
function saveTvWindow(patch) {
  config.tvWindow = { ...(config.tvWindow || {}), ...patch };
  clearTimeout(tvSaveTimer);
  tvSaveTimer = setTimeout(() => { saveConfig().catch(() => {}); }, 400);
}
const tellMain = () => { if (win && !win.isDestroyed()) win.webContents.send('tvwin:changed', Boolean(tvWin)); };
function openTvWindow() {
  if (tvWin) { if (tvWin.isMinimized()) tvWin.restore(); tvWin.focus(); return; }
  const saved = config.tvWindow || {};
  const bounds = onSomeDisplay(saved.bounds) ? saved.bounds : TV_DEFAULT;
  tvWin = new BrowserWindow({
    ...bounds, minWidth: 640, minHeight: 360, backgroundColor: '#0d1016', title: 'Lab Queue Board — TV screen',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged },
  });
  tvWin.setMenuBarVisibility(false);
  // F11 or a double-click (see src/main.js) toggles full screen; Esc leaves it. Reload and DevTools stay off in installed builds.
  tvWin.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = (input.key || '').toLowerCase();
    if (k === 'f11') { e.preventDefault(); tvWin.setFullScreen(!tvWin.isFullScreen()); return; }
    if (k === 'escape' && tvWin.isFullScreen()) { e.preventDefault(); tvWin.setFullScreen(false); return; }
    if (app.isPackaged && (k === 'f12' || k === 'f5' || (input.control && (k === 'r' || (input.shift && k === 'i'))))) e.preventDefault();
  });
  tvWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tvWin.webContents.on('will-navigate', (e) => e.preventDefault());
  const keep = () => { if (tvWin && !tvWin.isFullScreen() && !tvWin.isMinimized()) saveTvWindow({ bounds: tvWin.getBounds() }); };
  tvWin.on('moved', keep);
  tvWin.on('resized', keep);
  tvWin.on('enter-full-screen', () => saveTvWindow({ fullScreen: true }));
  tvWin.on('leave-full-screen', () => saveTvWindow({ fullScreen: false }));
  tvWin.on('closed', () => {
    tvWin = null;
    if (!quitting) saveTvWindow({ open: false }); // closed by hand: don't reopen it next time
    tellMain();
  });
  tvWin.once('ready-to-show', () => { if (saved.fullScreen && onSomeDisplay(saved.bounds)) tvWin.setFullScreen(true); });
  saveTvWindow({ open: true });
  tvWin.loadFile(path.join(here, '..', 'dist', 'index.html'), { query: { window: 'tv' } });
  tellMain();
}
ipcMain.handle('tvwin:open', (e) => { if (win && e.sender === win.webContents && config.role !== 'tv') openTvWindow(); return Boolean(tvWin); });
ipcMain.handle('tvwin:close', (e) => { if (tvWin && (e.sender === win?.webContents || e.sender === tvWin.webContents)) tvWin.close(); return false; });
ipcMain.handle('tvwin:isOpen', () => Boolean(tvWin));
ipcMain.handle('tvwin:fullscreen', (e) => { if (tvWin && e.sender === tvWin.webContents) tvWin.setFullScreen(!tvWin.isFullScreen()); });
if (process.env.LQB_TEST_FOLDER) globalThis.__lqbTv = () => tvWin; // tests: reach the TV window from outside
// ---- Auto-update (src/node/updater.js): only installed Windows builds, or a test that says so. ----
const FOLDER_EVERY_MS = 10 * 60000;
const GITHUB_EVERY_MS = 4 * 3600000;
const IDLE_S = Number(process.env.LQB_UPDATE_IDLE_S || 15 * 60);
const updatesOn = () => Boolean(process.env.LQB_UPDATE_FOLDER) || (process.platform === 'win32' && app.isPackaged);
let updater = null;
let updateFailed = null; // the version that didn't install after a few tries
let needsAdmin = false; // installed for everyone: Windows asks for an administrator
let installing = false;
let sessionEnding = false;
const updateFolder = () => process.env.LQB_UPDATE_FOLDER || config.updateFolder || DEFAULT_UPDATE_FOLDER;
const updateStatus = () => {
  if (!updater) return { on: false, folder: updateFolder() };
  const s = updater.status;
  return { on: true, folder: updateFolder(), state: installing ? 'installing' : s.state, next: s.next, folderOk: s.folderOk, githubOk: s.githubOk, checkedAt: s.checkedAt, failed: updateFailed && s.next === updateFailed ? updateFailed : null, needsAdmin };
};
const tellUpdate = () => { if (win && !win.isDestroyed()) win.webContents.send('update:changed', updateStatus()); };
async function runInstaller({ reopen, byHand = false }) {
  if (!updater || installing) return false;
  installing = true; tellUpdate();
  const file = await updater.installer();
  const next = updater.status.next;
  if (!file) { installing = false; tellUpdate(); return false; }
  const old = config.updateTry && config.updateTry.version === next ? config.updateTry.n : 0;
  config.updateTry = { version: next, n: old + 1 };
  await saveConfig().catch(() => {});
  try {
    // Quiet, into the same place, and (reopen) starts the new version. Installed for everyone: the normal installer window.
    const args = needsAdmin && byHand ? [] : ['--updated', '/S', ...(reopen ? ['--force-run'] : [])];
    const child = spawn(file, args, { detached: true, stdio: 'ignore' });
    await new Promise((ok, no) => { child.once('spawn', ok); child.once('error', no); });
    child.unref();
  } catch { installing = false; tellUpdate(); return false; }
  return true;
}
/** Someone is in the middle of something: a window with a form is open, or a text field has text in it. */
const pageBusy = () => (win && !win.isDestroyed()
  ? win.webContents.executeJavaScript("Boolean(document.querySelector('.overlay, form textarea')) || [...document.querySelectorAll('textarea')].some((e) => e.value)").catch(() => true)
  : Promise.resolve(false));
const mayInstall = () => updater && updater.status.state === 'ready' && !installing && !needsAdmin && !(updateFailed && updater.status.next === updateFailed);
async function installWhenIdle() {
  if (!mayInstall() || powerMonitor.getSystemIdleTime() < IDLE_S || await pageBusy()) return;
  if (await runInstaller({ reopen: true })) app.quit();
}
async function startUpdates() {
  if (!updatesOn()) return;
  const after = afterStart(config.updateTry, app.getVersion());
  updateFailed = after.failed;
  if (config.updateTry && !after.tries) { delete config.updateTry; await saveConfig().catch(() => {}); }
  if (app.isPackaged) {
    const probe = path.join(path.dirname(process.execPath), `.update-${config.pcId}`);
    try { await fsp.writeFile(probe, ''); await fsp.rm(probe, { force: true }); } catch { needsAdmin = true; }
  }
  updater = createUpdater({
    version: app.getVersion(), folder: updateFolder(), localDir: path.join(app.getPath('userData'), 'updates'), pcId: config.pcId,
    fetch: (url, opts) => net.fetch(url, opts), api: process.env.LQB_UPDATE_API || RELEASE_API, onStatus: tellUpdate,
  });
  await updater.tidyLocal();
  const soon = process.env.LQB_UPDATE_FOLDER ? 500 : 20000 + Math.random() * 100000; // not every PC at the same moment
  setTimeout(() => { updater.check({ github: true }); }, soon);
  setInterval(() => { updater.check(); }, FOLDER_EVERY_MS);
  setInterval(() => { updater.check({ github: true }); }, GITHUB_EVERY_MS + Math.random() * 1800000);
  setInterval(() => { installWhenIdle().catch(() => {}); }, Math.min(60000, IDLE_S * 1000));
}
// ---- job folders on M: (src/node/jobFolders.js) ----
const jobsOn = () => Boolean(process.env.LQB_JOBS_FOLDER) || (process.platform === 'win32' && app.isPackaged);
let jobFolders = null;
const jobsDrive = () => (jobFolders ||= createJobFolders({ root: process.env.LQB_JOBS_FOLDER || config.jobsFolder || DEFAULT_JOBS_FOLDER }));
ipcMain.handle('jobs:status', async () => (jobsOn() ? { on: true, root: jobsDrive().root, reachable: await jobsDrive().reachable() } : { on: false, root: DEFAULT_JOBS_FOLDER, reachable: false }));
ipcMain.handle('jobs:sync', async (e, req) => {
  if (!fromWin(e) || !jobsOn()) return { ok: false, code: 'not-allowed' };
  try { return { ok: true, value: await jobsDrive().sync(req || {}) }; } catch (x) { return { ok: false, code: x.code || 'error', message: String(x.message) }; }
});
ipcMain.handle('jobs:pick', async (e) => {
  if (!fromWin(e) || !jobsOn()) return { ok: false, code: 'not-allowed' };
  const drive = jobsDrive();
  drive.forget();
  const r = await dialog.showOpenDialog(win, { title: 'Choose the job’s folder', defaultPath: drive.root, properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
  const rel = path.relative(drive.root, r.filePaths[0]).split(path.sep).join('/');
  return rel && !path.isAbsolute(rel) && drive.full(rel) ? { ok: true, value: rel } : { ok: false, code: 'outside' };
});
ipcMain.handle('jobs:open', async (e, rel) => {
  const p = fromWin(e) && jobsOn() ? jobsDrive().full(rel) : null;
  return p ? linkAction('open', p, linkOs) : { ok: false, code: 'not-allowed' };
});
const fromWin = (e) => Boolean(win) && e.sender === win.webContents;
ipcMain.handle('update:status', () => updateStatus());
ipcMain.handle('update:check', async (e) => { if (fromWin(e) && updater) await updater.check({ github: true }); return updateStatus(); });
ipcMain.handle('update:install', async (e) => {
  if (!fromWin(e) || !updater) return false;
  const ok = await runInstaller({ reopen: true, byHand: true });
  if (ok) setTimeout(() => app.quit(), 300);
  return ok;
});

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:reload', () => { if (win) win.reload(); });

async function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 380, minHeight: 500, backgroundColor: '#F3F4F6', title: 'Lab Queue Board',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged },
  });
  // Installed builds: no menu, so no DevTools, reload or full-screen keys to get round the PIN or TV mode.
  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
    win.webContents.on('before-input-event', (e, input) => {
      const k = (input.key || '').toLowerCase();
      if (k === 'f11' || k === 'f12' || k === 'f5' || (input.control && (k === 'r' || (input.shift && k === 'i')))) e.preventDefault();
    });
  }
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // The TV window goes with the main one: closing the app's window closes it too (and it reopens next time).
  win.on('session-end', () => { sessionEnding = true; }); // Windows is shutting down: no install then
  win.on('closed', () => { quitting = true; win = null; if (tvWin) tvWin.close(); });
  await win.loadFile(path.join(here, '..', 'dist', 'index.html'));
  if (config.tvWindow && config.tvWindow.open && config.role !== 'tv') openTvWindow();
}

// Windows shows notifications only for an app with an id (the installer sets the same one).
if (process.platform === 'win32') app.setAppUserModelId('com.labqueueboard.app');

// One copy per PC: two copies would share this PC's id and could both do housekeeping at once.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  await loadConfig();
  bindFolder();
  await applyPhone();
  await createWindow();
  await startUpdates();
});
// Closing the app is a good moment too: it installs in the background and doesn't open again.
app.on('will-quit', (e) => {
  if (sessionEnding || !mayInstall()) return;
  e.preventDefault();
  runInstaller({ reopen: false }).finally(() => app.exit(0));
});
app.on('before-quit', () => { quitting = true; phoneServer.stop().catch(() => {}); });
app.on('window-all-closed', () => app.quit());
