// The only bridge between the page and this PC: data-folder file operations (limited to the chosen
// folder by the main process), this PC's settings, and a few window actions.
const { contextBridge, ipcRenderer } = require('electron');

const OPS = ['ready', 'readText', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'removeDir', 'stat', 'exists', 'createExclusive'];
// Results, not thrown errors: the bridge would drop an error's code (e.g. ENOENT). src/main.js
// turns {ok: false, code, message} back into an error with its code.
const call = (op, ...args) => ipcRenderer.invoke('fs', op, ...args);

contextBridge.exposeInMainWorld('lab', {
  fsResults: true,
  fs: Object.fromEntries(OPS.map((op) => [op, (...args) => call(op, ...args)])),
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (patch) => ipcRenderer.invoke('config:set', patch),
  },
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  keepFolder: (keep) => ipcRenderer.invoke('folder:keep', keep),
  saveFile: (opts) => ipcRenderer.invoke('file:save', opts),
  setTvMode: (on) => ipcRenderer.invoke('tv:set', on),
  mirrorBackup: () => ipcRenderer.invoke('backup:mirror'),
  version: () => ipcRenderer.invoke('app:version'),
  reload: () => ipcRenderer.invoke('app:reload'),
});
