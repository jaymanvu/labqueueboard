// The only bridge between the page and this PC: data-folder file operations (limited to the chosen
// folder by the main process), this PC's settings, and a few window actions.
const { contextBridge, ipcRenderer } = require('electron');

const OPS = ['ready', 'readText', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'stat', 'exists', 'createExclusive'];
async function call(op, ...args) {
  const r = await ipcRenderer.invoke('fs', op, ...args);
  if (r.ok) return r.value;
  const e = new Error(r.message);
  e.code = r.code;
  throw e;
}

contextBridge.exposeInMainWorld('lab', {
  fs: Object.fromEntries(OPS.map((op) => [op, (...args) => call(op, ...args)])),
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (patch) => ipcRenderer.invoke('config:set', patch),
  },
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  saveFile: (opts) => ipcRenderer.invoke('file:save', opts),
  setTvMode: (on) => ipcRenderer.invoke('tv:set', on),
  mirrorBackup: () => ipcRenderer.invoke('backup:mirror'),
  version: () => ipcRenderer.invoke('app:version'),
  reload: () => ipcRenderer.invoke('app:reload'),
});
