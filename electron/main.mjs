// Lab Queue Board — Electron main process. Owns the PC's own settings and all file access; the page
// only reaches the chosen data folder through the narrow bridge in preload.cjs.
import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createNodeFs } from '../src/node/nodeFs.js';
import { mirrorLatestBackup } from '../src/node/mirror.js';

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.env.LQB_USER_DATA) app.setPath('userData', process.env.LQB_USER_DATA); // tests: isolated PC settings

const FS_OPS = new Set(['ready', 'readText', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'stat', 'exists', 'createExclusive']);
const CONFIG_KEYS = new Set(['role', 'person', 'resetTeamName', 'startWithWindows']);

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
  config.folder = folder;
  await saveConfig();
  bindFolder();
  return folder;
});
ipcMain.handle('file:save', async (_e, { defaultName, data }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName });
  if (r.canceled || !r.filePath) return { saved: false };
  await fsp.writeFile(r.filePath, data, 'utf8');
  return { saved: true, path: r.filePath };
});
ipcMain.handle('tv:set', (_e, on) => {
  if (!win) return;
  win.setFullScreen(Boolean(on));
  win.setMenuBarVisibility(!on);
});
ipcMain.handle('backup:mirror', async () => (config.folder
  ? mirrorLatestBackup(config.folder, path.join(app.getPath('userData'), 'backups'))
  : { copied: null }));
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:reload', () => { if (win) win.reload(); });

async function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 380, minHeight: 500, backgroundColor: '#F3F4F6', title: 'Lab Queue Board',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  await win.loadFile(path.join(here, '..', 'dist', 'index.html'));
}

app.whenReady().then(async () => {
  await loadConfig();
  bindFolder();
  await createWindow();
});
app.on('window-all-closed', () => app.quit());
