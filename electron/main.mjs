// Lab Queue Board — Electron main process. Owns the PC's own settings and all file access; the page
// only reaches the chosen data folder through the narrow bridge in preload.cjs.
import { app, BrowserWindow, Menu, ipcMain, dialog, shell, Notification } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createNodeFs } from '../src/node/nodeFs.js';
import { mirrorLatestBackup, listLocalBackups, readLocalBackup } from '../src/node/mirror.js';
import { linkAction, linkPathProblem } from '../src/node/linkPath.js';

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.env.LQB_USER_DATA) app.setPath('userData', process.env.LQB_USER_DATA); // tests: isolated PC settings

const FS_OPS = new Set(['ready', 'readText', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'removeDir', 'stat', 'exists', 'createExclusive']);
const CONFIG_KEYS = new Set(['role', 'person', 'resetTeamName', 'startWithWindows', 'notifications']);

let config = {};
let dataFs = null;
let win = null;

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
ipcMain.handle('config:get', () => ({ ...config }));
ipcMain.handle('config:set', async (_e, patch) => {
  for (const [k, v] of Object.entries(patch || {})) if (CONFIG_KEYS.has(k)) config[k] = v;
  if ('startWithWindows' in (patch || {})) app.setLoginItemSettings({ openAtLogin: Boolean(patch.startWithWindows) });
  await saveConfig();
  return { ...config };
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
  return config.folder || null;
});
ipcMain.handle('file:save', async (_e, { defaultName, data }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName });
  if (r.canceled || !r.filePath) return { saved: false };
  await fsp.writeFile(r.filePath, data, 'utf8');
  return { saved: true, path: r.filePath };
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
  await win.loadFile(path.join(here, '..', 'dist', 'index.html'));
}

// Windows shows notifications only for an app with an id (the installer sets the same one).
if (process.platform === 'win32') app.setAppUserModelId('com.labqueueboard.app');

// One copy per PC: two copies would share this PC's id and could both do housekeeping at once.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  await loadConfig();
  bindFolder();
  await createWindow();
});
app.on('window-all-closed', () => app.quit());
