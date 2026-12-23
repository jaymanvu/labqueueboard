// The only bridge between the page and this PC: data-folder file operations (limited to the chosen
// folder by the main process), this PC's settings, a few window actions, opening linked files and
// pop-up notifications.
const { contextBridge, ipcRenderer } = require('electron');

const OPS = ['ready', 'readText', 'readBase64', 'writeBase64', 'writeText', 'rename', 'list', 'mkdirp', 'remove', 'removeDir', 'stat', 'exists', 'createExclusive'];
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
  // File links on cards: the main process checks the path; results are {ok, code, message}.
  links: {
    pick: (kind) => ipcRenderer.invoke('link:pick', kind === 'folder' ? 'folder' : 'file'),
    open: (path) => ipcRenderer.invoke('link:open', path),
    show: (path) => ipcRenderer.invoke('link:show', path),
  },
  // Pop-up notifications: show one (the main process checks this PC has them on), and hear which was clicked.
  notify: {
    show: (note) => ipcRenderer.invoke('notify:show', note),
    onClick: (fn) => { ipcRenderer.on('notify:click', (_e, id) => fn(String(id))); },
  },
  // MR tags: print the sheet, or save it as a PDF ({html, mode: 'print' | 'pdf', defaultName}) → {ok, code, path}.
  tags: { output: (opts) => ipcRenderer.invoke('tags:output', opts) },
  // Tag photos: this PC's Claude API key (kept encrypted by the main process; the page never sees it), reading one
  // tag photo (photos are added to the inbox by the page, through fs.writeBase64).
  claude: {
    status: () => ipcRenderer.invoke('claude:status'),
    setKey: (key) => ipcRenderer.invoke('claude:setKey', key),
    test: () => ipcRenderer.invoke('claude:test'),
    readTag: (opts) => ipcRenderer.invoke('claude:readTag', opts),
  },
  // Photos from a phone: whether this PC receives them, the addresses for the QR code ({on, renew, wifi, poster} changes it), and a
  // call when one has arrived in the inbox.
  phone: {
    status: () => ipcRenderer.invoke('phone:status'),
    set: (opts) => ipcRenderer.invoke('phone:set', opts),
    onPhoto: (fn) => { ipcRenderer.on('phone:photo', () => fn()); },
  },
  setTvMode: (on) => ipcRenderer.invoke('tv:set', on),
  // The separate TV window (This PC → Open TV window): open / close it from the main window, and hear when it opens
  // or closes; inside the TV window, toggle its full screen.
  tvWindow: {
    open: () => ipcRenderer.invoke('tvwin:open'),
    close: () => ipcRenderer.invoke('tvwin:close'),
    isOpen: () => ipcRenderer.invoke('tvwin:isOpen'),
    toggleFullScreen: () => ipcRenderer.invoke('tvwin:fullscreen'),
    onChange: (fn) => { ipcRenderer.on('tvwin:changed', (_e, open) => fn(Boolean(open))); },
  },
  // Job folders on M:: whether this PC reaches them, one round for one request, choosing a job's folder, opening one.
  // The main process checks every path; nothing it can do there deletes, moves or writes a file.
  jobs: {
    status: () => ipcRenderer.invoke('jobs:status'),
    sync: (req) => ipcRenderer.invoke('jobs:sync', req),
    pick: () => ipcRenderer.invoke('jobs:pick'),
    open: (rel) => ipcRenderer.invoke('jobs:open', rel),
  },
  mirrorBackup: () => ipcRenderer.invoke('backup:mirror'),
  // This PC's own copies of the daily backups: {dir, files: [{name, mtimeMs}]}, and reading one ({ok, value}).
  localBackups: {
    list: () => ipcRenderer.invoke('backup:local:list'),
    read: (name) => ipcRenderer.invoke('backup:local:read', name),
  },
  // Auto-update: how it stands, check now, install now, and hear when it changes.
  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onChange: (fn) => { ipcRenderer.on('update:changed', (_e, s) => fn(s)); },
  },
  version: () => ipcRenderer.invoke('app:version'),
  reload: () => ipcRenderer.invoke('app:reload'),
});
