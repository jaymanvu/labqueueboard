// Lab Queue Board — desktop app start-up. Runs inside Electron; `window.lab` (electron/preload.cjs)
// is the only way to reach the data folder and this PC's own settings.
import { render, html, nothing } from 'lit-html';
import { createFolderStore } from './store/folder/folderStore.js';
import { probeFolder } from './store/folder/probe.js';
import { createApp } from './app/app.js';
import { createSession } from './app/session.js';
import { createJobFolderRunner } from './app/jobFolders.js';
import { foldFinished, ensureNextRepeats } from './app/fold.js';
import { runDailyBackup, saveBeforeRestore } from './app/dailyBackup.js';
import { createPhotoImport } from './app/photoImport.js';
import { decodePhoto } from './views/photoDecode.js';
import { writePhotos, installPhotoPaste } from './views/tagPhotos.js';
import { PHOTO_EXT } from './core/mrRequests.js';
import { restorableBackups } from './core/backup.js';
import { activePeople, forecastFor, flushPartsDrafts, saveErrorWords } from './views/shared.js';
import { putItemAway } from './views/taskList.js';
import { putAddAway } from './views/addTask.js';
import { createNotifier, notifySnapshot, ownChangeScope, OWN_CHANGE_MS } from './core/notify.js';
import { closeSearch, placeSearchResults } from './views/search.js';
import { tvView, fitTv, tvControls } from './views/tv.js';
import { adminView } from './views/admin.js';
import { jobsView } from './views/jobs.js';
import { historyView } from './views/history.js';
import { peopleView } from './views/people.js';
import { teamView } from './views/team.js';
import { settingsView, backupStatus } from './views/settings.js';
import { taskListView } from './views/taskList.js';
import { statsView } from './views/stats.js';
import { calendarView, leaveCalendar, closeLabSetup, openLabSetup } from './views/calendar.js';
import { createFlip } from './views/flip.js';
import { installMenus, closeMenu } from './views/menu.js';
import { createFocusKeeper } from './views/focus.js';
import { installDragDrop } from './views/dnd.js';
import { dropMine } from './views/mySpace.js';
import { folderScreen, waitingScreen, roleScreen, whoScreen, pinScreen, pcPanel, tvExitScreen } from './views/setup.js';

const LOADING_LIMIT_MS = 10000;
const JOBS_EVERY_MS = 5 * 60000;
const PHOTO_EVERY_MS = 60000; // tag photos inbox
const ADMIN_IDLE_MS = 30 * 60000;
const TEAM_RESET_MS = 10 * 60000;
// A finished card in My tasks moves down to "Done today" once the screen has been left alone this long.
const KEEP_PLACE_IDLE_MS = 45000;
const RETRY_FOLDER_MS = 10000;
const TV_EXIT_IDLE_MS = 60000;
// Moving the mouse or tapping the TV shows its controls (Exit TV mode, or the TV window's) for this long.
const TV_CONTROLS_MS = 10000;
// Pop-up notifications held back by the burst limit are let out this often.
const NOTIFY_TICK_MS = 5000;

const root = document.getElementById('app');
const lab = window.lab ? withFs(window.lab) : null;

/**
 * Electron's context bridge passes only an error's message, not its code, so the preload returns
 * plain {ok, value, code, message} results and they are turned back into errors here.
 */
function withFs(raw) {
  if (!raw.fsResults) return raw;
  const fs = {};
  for (const [op, fn] of Object.entries(raw.fs)) {
    fs[op] = async (...args) => {
      const r = await fn(...args);
      if (r.ok) return r.value;
      throw Object.assign(new Error(r.message), { code: r.code });
    };
  }
  return { ...raw, fs };
}
let config = {};
let version = '';
// A clicked pop-up notification: the main process brought the window to the front; the running board opens the card.
let onNoteClick = null;
if (lab && lab.notify) lab.notify.onClick((id) => { if (onNoteClick) onNoteClick(id); });
const screen = (tpl) => render(html`<div data-ready>${tpl}</div>`, root);

let retryTimer = null;
// The separate TV window (This PC → Open TV window): the same page with ?window=tv. It shows the TV board and only
// reads the data folder: no folder test, no housekeeping, its own id for anything it might note, and no TV-mode PIN
// (closing it is just closing the window).
const TV_WINDOW = new URLSearchParams(location.search).get('window') === 'tv';
if (TV_WINDOW) document.title = 'Lab Queue Board — TV screen';
let stopBoard = null; // set while a board runs; stops its drawing and housekeeping

async function boot() {
  retryTimer = null;
  root.textContent = '';
  if (!lab) { screen(html`<p style="padding:24px">This page runs inside the Lab Queue Board app.</p>`); return; }
  config = await lab.config.get();
  version = await lab.version().catch(() => '');
  if (TV_WINDOW) {
    if (!config.folder) { screen(html`<p class="tv-window-wait">Choose the data folder in the app's main window first.</p>`); return; }
    return startBoard({ ok: true, canDelete: false });
  }
  if (!config.folder) return chooseFolder();
  const probe = await probeFolder(lab.fs);
  if (!probe.ok) {
    let missing = true;
    try { await lab.fs.ready(); missing = false; } catch { missing = true; }
    if (missing) { // network drive not up yet (e.g. right after Windows starts): wait, don't re-run setup
      screen(waitingScreen({ folder: config.folder, onPick: () => chooseFolder() }));
      retryTimer = setTimeout(boot, RETRY_FOLDER_MS);
      return;
    }
    return chooseFolder(`This PC can't write to that folder (${probe.error}). Choose a folder everyone can change.`);
  }
  if (!config.role) return chooseRole();
  return startBoard(probe);
}

async function chooseFolder(error = null, { fromBoard = false } = {}) {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (stopBoard) { stopBoard(); stopBoard = null; }
  const onCancel = fromBoard ? () => lab.reload() : null;
  const draw = (busy, err) => screen(folderScreen({ folder: config.folder, error: err, busy, onPick: pick, onCancel }));
  async function pick() {
    draw(true, null);
    const folder = await lab.pickFolder();
    if (!folder) { draw(false, error); return; }
    const probe = await probeFolder(lab.fs); // runs against the picked folder; it is saved only if it works
    if (!probe.ok) {
      await lab.keepFolder(false);
      draw(false, `This PC can't create, rename and read files in that folder (${probe.error}).`);
      return;
    }
    config = { ...config, folder: await lab.keepFolder(true) };
    if (!config.role) chooseRole(); else lab.reload();
  }
  draw(false, error);
}

// fromBoard: opened from a running board (This PC, leaving TV, or "Use this PC as Team or TV instead"
// on the PIN screen): stop the board so it doesn't draw over this screen, and offer the way back.
/**
 * The admin PIN was just typed to change how this PC is used: remembered for a minute across the reload, so choosing
 * Admin opens unlocked instead of asking for the same PIN again (pass 1, #1). Kept in this window's session only.
 */
const PIN_OK_KEY = 'lqb-pin-ok';
const PIN_OK_MS = 60000;
function rememberPinOk() { try { sessionStorage.setItem(PIN_OK_KEY, String(Date.now())); } catch { /* no storage: ask again */ } }
function takePinOk() {
  try {
    const t = Number(sessionStorage.getItem(PIN_OK_KEY));
    sessionStorage.removeItem(PIN_OK_KEY);
    return Boolean(t) && Date.now() - t < PIN_OK_MS;
  } catch { return false; }
}

function chooseRole({ fromBoard = false, cancelLabel } = {}) {
  if (stopBoard) { stopBoard(); stopBoard = null; }
  screen(roleScreen({
    current: config.role,
    // A TV PC starts with Windows, so the wall TV comes back by itself after a power cut or an update (pass 1, #3).
    onPick: async (role) => { config = await lab.config.set(role === 'tv' ? { role, startWithWindows: true } : { role }); lab.reload(); },
    onCancel: fromBoard ? () => lab.reload() : null, cancelLabel,
  }));
}

async function startBoard(probe) {
  const role = TV_WINDOW ? 'tv' : config.role;
  let stopped = false;
  // What this PC changed lately, and when (pop-ups: a risk it just caused on that task or machine is not news;
  // one caused by someone else at the same moment still is).
  let ownChanges = [];
  let tvWindowOpen = false; // the separate TV window is open (main window only)
  const timers = [];
  const session = createSession({ resetAfterMs: role === 'team' && config.resetTeamName !== false ? TEAM_RESET_MS : null });
  if (role === 'admin' && config.person) session.select(config.person);
  const store = createFolderStore({ fs: lab.fs, pc: TV_WINDOW ? `${config.pcId}-tv` : config.pcId, by: () => session.current(), canDelete: probe.canDelete, onStatus: (st) => app && app.setStoreStatus(st) });
  let app = null;
  await store.start();
  // Every save made by this PC's app notes what it can have moved (core/notify.js ownChangeScope): a task this
  // change made At risk is not news here. Comments, "seen" marks and the like move no forecast, so they don't count.
  const ownStore = new Proxy(store, {
    get(target, key) {
      const v = target[key];
      if (typeof v !== 'function') return v;
      const fn = v.bind(target);
      if (key !== 'setDoc' && key !== 'updateDoc' && key !== 'deleteDoc') return fn;
      return (...args) => {
        const scope = app ? ownChangeScope(key === 'setDoc' ? 'set' : key === 'updateDoc' ? 'update' : 'delete', args[0], args[1], app.state) : null;
        if (scope) {
          const at = Date.now();
          ownChanges = [...ownChanges.filter((c) => at - c.at <= OWN_CHANGE_MS), { at, ...scope }];
        }
        return fn(...args);
      };
    },
  });
  app = createApp({ store: ownStore, me: { userId: session.current() }, role: role === 'tv' ? 'tv' : role });
  app.setStoreStatus(store.status);
  await app.ready;

  const ui = {
    timedOut: false, tab: 'board', add: null, toast: null, confirmDelete: null, drag: null,
    locked: role === 'admin' && !takePinOk(), lockedIdle: false, pinError: null, pcMenu: false, who: false, tvExit: false, view: role,
  };
  let lastActivity = Date.now();
  const ctx = {
    app, ui, store, config, draw: () => draw(), run: null, session,
    tabs: { tasklist: taskListView, calendar: calendarView, jobs: jobsView, history: historyView, stats: statsView, people: peopleView, settings: settingsView },
    backup: null,
    saveFile: (opts) => lab.saveFile(opts),
    // Tag photos: inbox count and this PC's reader (set up below, once the board is running).
    photos: { waiting: 0, status: null, error: null, hasKey: false, reader: role === 'admin' && Boolean(lab.claude), claude: lab.claude || null,
      phone: role === 'admin' && lab.phone ? lab.phone : null,
      run: async () => {}, refreshKey: async () => {},
      // Photos dropped on the Tag photos window or pasted into it, once the person presses Read: into the inbox, then read.
      addFiles: async (photos) => {
        const added = await writePhotos(lab.fs, photos);
        if (added) await ctx.photos.run({ force: true });
        return added;
      },
      // A photo from the data folder, for the Tag photos window ({b64, mime} or null).
      read: async (rel) => { try { return { b64: await lab.fs.readBase64(rel), mime: /\.png$/i.test(rel) ? 'image/png' : /\.webp$/i.test(rel) ? 'image/webp' : 'image/jpeg' }; } catch { return null; } } },
    // MR tags: print the sheet or save it as a PDF (electron/main.mjs lays it out in a hidden window).
    tags: lab.tags || null,
    // Job folders on M: (1.17.0): the rounds (set up below), and this PC's drive (electron/main.mjs checks every path).
    jobFolders: lab.jobs && role !== 'tv' && !TV_WINDOW ? createJobFolderRunner({ app, store, holder: config.pcId, drive: {
      status: () => lab.jobs.status(), pick: () => lab.jobs.pick(), open: (rel) => lab.jobs.open(rel),
      sync: async (req) => { const r = await lab.jobs.sync(req); if (!r.ok) throw Object.assign(new Error(r.message || r.code), { code: r.code }); return r.value; },
    } }) : null,
    // File links on cards: Browse, Open and Show in folder (electron/main.mjs checks every path).
    links: lab.links || null,
    listBackups: async () => {
      const files = (await lab.fs.list('backups')).filter((f) => !f.isDir);
      // The file time says when a daily copy was made ("Tue 1 Dec 2026, 7:02 am").
      const timed = await Promise.all(files.map(async (f) => ({ name: f.name, mtimeMs: await lab.fs.stat(`backups/${f.name}`).then((st) => st && st.mtimeMs, () => null) })));
      return restorableBackups(timed);
    },
    // This PC's own copies of the daily backups (admin PCs keep the last 14): {dir, list}.
    listLocalBackups: async () => {
      if (!lab.localBackups) return null;
      const r = await lab.localBackups.list();
      return { dir: r.dir, list: restorableBackups(r.files || []) };
    },
    readLocalBackup: async (name) => {
      const r = await lab.localBackups.read(name);
      if (!r.ok) throw Object.assign(new Error(r.message), { code: r.code });
      return r.value;
    },
    saveBeforeRestore: () => saveBeforeRestore({ app, fs: lab.fs }),
    readBackup: (name) => lab.fs.readText(`backups/${name}`),
    installUpdate: async () => {
      if (!(await Promise.resolve(lab.updates.install()).catch(() => false))) ctx.run(Promise.reject(Object.assign(new Error('update'), { code: 'update-failed' })));
    },
    openPcMenu: () => { ui.menu = null; ui.pcMenu = true; draw(); },
    lock: () => { ui.menu = null; ui.locked = true; draw(); },
    whoSwitch: () => { ui.menu = null; ui.who = true; draw(); },
    // After a name is picked: back to the top, where "Using this PC: <name>" and My tasks are. What the
    // last person had open when their name timed out comes back only if the same person picks their name.
    whoPicked: () => {
      const before = app.state.me.userId;
      // "Not you? Switch" in a card panel: the person who is really here carries on with that card (with their own
      // comment box; what was typed under the other name stays that person's draft).
      const fromCard = ui.switchFromCard; ui.switchFromCard = null;
      // Asked for a name to save something (pass 2, #2): stay where they were, so they can do it again right there.
      const toSave = ui.who === 'to-save';
      ui.who = false; syncMe();
      const now = app.state.me.userId;
      if (putAway && putAway.who === now) {
        ui.card = ui.card || putAway.card; ui.addItem = ui.addItem || putAway.addItem; ui.add = ui.add || putAway.add || null; ui.toast = null;
      } else if (putAway || (before && before !== now)) {
        // Someone else's open card and form are not theirs: the form is kept for the person who typed it.
        if (before && ui.addItem) putItemAway(ui, before);
        ui.card = null; ui.addItem = null; ui.toast = null; ui.confirmComplete = null;
      }
      if (fromCard && now && app.state.tasks.some((t) => t.id === fromCard)) ui.card = { id: fromCard };
      putAway = null;
      ui.placed = {}; // finished cards move down to "Done today" now (a natural break, not under a finger)
      if (toSave) { draw(); return; }
      ui.finMine = null; ui.customize = false; ui.bucketForm = null;
      ui.teamView = 'mine'; // back to My tasks for the person who just picked their name
      draw(); window.scrollTo(0, 0);
    },
    changePin: (oldPin, newPin) => app.changeAdminPin(oldPin, newPin),
  };
  ctx.run = (promise) => Promise.resolve(promise).then(
    () => { if (ui.toast) { ui.toast = null; draw(); } },
    (e) => {
      const code = (e && (e.code || e.message)) || 'unknown error';
      if (code === 'no-person') { ui.who = 'to-save'; ui.toast = null; } else ui.toast = saveErrorWords(e);
      // The redraw also puts any drop-down or number box that saves straight away back to the saved value, so an
      // unsaved choice never looks saved; an open panel or form shows the message itself (above the overlay).
      draw();
    },
  );

  // Leaving the TV or team role needs the admin PIN; with no PIN set yet there is nothing to check.
  // On the TV the PIN screen goes back to the board after a minute without typing, so a stray
  // Ctrl+Shift+Q can't leave the lab TV blank.
  let tvExitTimer = null;
  const armTvExitTimer = () => {
    clearTimeout(tvExitTimer);
    tvExitTimer = ui.tvExit && role === 'tv' ? setTimeout(() => { if (ui.tvExit) closeTvExit(); }, TV_EXIT_IDLE_MS) : null;
  };
  function closeTvExit() { ui.tvExit = false; ui.pinThen = null; ui.pinError = null; armTvExitTimer(); draw(); }
  async function leaveRole() {
    if (!app.hasAdminPin()) { if (role === 'tv') await lab.setTvMode(false); chooseRole({ fromBoard: true }); return; }
    ui.tvExit = true; ui.pinError = null; armTvExitTimer(); draw();
  }
  // What the last person had open (card panel with a comment draft, Add item form) when their name timed
  // out on a shared PC: put away, and given back only if the same person picks their name again.
  let putAway = null;
  /** Follow the PC's chosen person. True when the name has just timed out (and the last person's things were put away). */
  const syncMe = () => {
    const who = session.current();
    const before = app.state.me.userId;
    if (before === who) return false;
    // A parts-done number typed but not yet saved belongs to the person leaving: save it under their name first.
    if (before) flushPartsDrafts();
    app.setMe(who);
    if (!before || who) return false;
    // The name timed out: close everything that belonged to that person, so the next person to walk up
    // can't send it under their own name.
    // Add task too (pass 2, #3): technicians use it since 1.4.0.
    const open = Boolean(ui.card || ui.addItem || (role === 'team' && ui.add));
    putAway = open ? { who: before, card: ui.card, addItem: ui.addItem, add: role === 'team' ? ui.add : null } : null;
    if (role === 'team') ui.add = null;
    ui.card = null; ui.addItem = null; ui.confirmComplete = null; ui.who = false; ui.placed = {}; ui.menu = null; ui.teamView = 'mine'; ui.finMine = null; ui.customize = false; ui.bucketForm = null; ui.bucketGone = null;
    if (ui.teamCal) { leaveCalendar(ui); ui.teamCal = false; }
    ui.toast = open ? 'No one used this PC for 10 minutes, so the name was cleared and what was open was closed. Choose who you are to carry on.' : null;
    window.scrollTo(0, 0);
    return true;
  };
  // A tap that finds the name timed out only wakes the screen: what was under the finger has just closed or
  // changed, so the tap (and the click it makes) must not press whatever is drawn there now.
  const swallowClick = () => {
    const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    const done = () => window.removeEventListener('click', stop, { capture: true });
    window.addEventListener('click', stop, { capture: true, once: true });
    // The click (if the browser sends one at all) comes straight after the pointerup: never eat a later tap.
    window.addEventListener('pointerup', () => setTimeout(done, 0), { capture: true, once: true });
    setTimeout(done, 1000);
  };
  const activity = (e) => {
    lastActivity = Date.now();
    if (ui.tvExit) armTvExitTimer();
    // If the name has timed out, forget it before this click runs, so it isn't credited to the last person.
    session.touch();
    if (syncMe()) {
      e.preventDefault(); e.stopPropagation();
      if (e.type === 'pointerdown') swallowClick();
      draw();
    }
  };
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, activity, { capture: true }));
  window.addEventListener('keydown', (e) => {
    if (role === 'tv' && !TV_WINDOW && e.ctrlKey && e.shiftKey && (e.key === 'Q' || e.key === 'q')) leaveRole();
  });
  // The TV's way out, visible: any mouse move or tap shows "Exit TV mode…" (or the TV window's buttons) for a
  // few seconds. Nobody touches the lab TV in passing, so it stays out of sight the rest of the time.
  let tvControlsTimer = null;
  const showTvControls = () => {
    if (role !== 'tv' || ui.tvExit) return;
    clearTimeout(tvControlsTimer);
    tvControlsTimer = setTimeout(() => { ui.tvControls = false; draw(); }, TV_CONTROLS_MS);
    if (!ui.tvControls) { ui.tvControls = true; draw(); }
  };
  if (role === 'tv') ['pointermove', 'pointerdown'].forEach((ev) => window.addEventListener(ev, showTvControls));
  // Esc, the same in every dialog: first cancel an edit in progress in the card panel, otherwise close the
  // top-most dialog the way its Cancel / Close button would. Not while dragging: there Esc cancels the drag.
  function onEscape(e) {
    if (e.key !== 'Escape' || stopped || (dnd && dnd.active)) return;
    const c = ui.card;
    const close = (fn) => {
      // Leaving a field that saves when you leave it (the due date) saves it, as clicking Close would.
      const el = document.activeElement;
      if (el && el !== document.body && typeof el.blur === 'function') el.blur();
      fn(); draw();
    };
    if (ui.tvExit) return close(() => { ui.tvExit = false; ui.pinError = null; armTvExitTimer(); });
    if (role === 'admin' && (ui.locked || !app.hasAdminPin())) return undefined; // the PIN screen can't be dismissed
    // An inline confirm ("Delete this task?") has the focus: Esc cancels just that (views/focus.js), nothing else.
    const a = document.activeElement;
    if (a && a.closest && a.closest('[role="alertdialog"]')) return undefined;
    // An open "⋯" or "<name> ▾" menu closes first, and the focus goes back to its button.
    if (ui.menu && !ui.who && !ui.pcMenu) { e.preventDefault(); closeMenu(ctx, { back: true }); return undefined; }
    if (ui.who) {
      if (role === 'admin' && !session.current()) return undefined; // the admin must pick a name
      return close(() => { ui.who = false; ui.switchFromCard = null; });
    }
    if (ui.pcMenu) return close(() => { ui.pcMenu = false; });
    if (ui.search && ui.search.open) return close(() => closeSearch(ui));
    if (ui.jobEdit) return close(() => { ui.jobEdit = null; });
    // The Lab hours & down time drawer over the Calendar View (admin Calendar tab, or the team's Calendar).
    if (ui.cal && ui.cal.setup && !c && ((role === 'admin' && ui.tab === 'calendar') || (role === 'team' && ui.teamCal))) return close(() => closeLabSetup(ui));
    if (ui.bucketForm) return close(() => { ui.bucketForm = null; });
    if (ui.customize) return close(() => { ui.customize = false; });
    if (ui.owners) return close(() => { ui.owners = null; });
    if (ui.jobFolders) return close(() => { ui.jobFolders = null; });
    if (ui.mrTags) return close(() => { ui.mrTags = null; });
    if (ui.tagPhotos) return close(() => { ui.tagPhotos = null; });
    if (ui.add) return close(() => { putAddAway(ui, app.state.me.userId); });
    if (ui.addItem) return close(() => { putItemAway(ui, app.state.me.userId); });
    if (c) {
      const inner = ['confirmDelete', 'confirmRemoveLink', 'linkAdd', 'repeatEdit', 'jobEdit', 'renaming', 'editComment', 'editing'].find((k) => c[k]);
      if (inner) {
        e.preventDefault();
        c[inner] = inner === 'confirmDelete' || inner === 'renaming' || inner === 'editing' ? false : null;
        if (inner === 'editing') c.merging = false;
        draw();
        return undefined;
      }
      return close(() => { ui.card = null; });
    }
    if (ui.histCard) return close(() => { ui.histCard = null; });
    return undefined;
  }
  window.addEventListener('keydown', onEscape, { capture: true });
  // Quick search: Ctrl+K anywhere, or "/" when not typing in a box, puts the cursor in the header's search
  // box. Not while a dialog or panel is open (the box is behind it).
  const typing = (el) => el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
    || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)));
  function onSearchKey(e) {
    if (stopped || role === 'tv' || (dnd && dnd.active)) return;
    const ctrlK = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K');
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(document.activeElement);
    if (!ctrlK && !slash) return;
    const box = root.querySelector('input[name="quickSearch"]');
    if (!box || root.querySelector('.overlay')) return;
    e.preventDefault();
    box.focus(); box.select();
    if (ui.search && !ui.search.open) { ui.search.open = true; draw(); }
  }
  window.addEventListener('keydown', onSearchKey);
  window.addEventListener('hashchange', () => draw());
  if (role === 'tv' && !TV_WINDOW) lab.setTvMode(true);
  // In the TV window a double-click toggles full screen (F11 does too; Esc leaves it).
  if (TV_WINDOW && lab.tvWindow) root.addEventListener('dblclick', () => { lab.tvWindow.toggleFullScreen(); });
  // The main window's This PC panel says whether the TV window is open.
  if (!TV_WINDOW && lab.tvWindow) {
    Promise.resolve(lab.tvWindow.isOpen()).then((v) => { tvWindowOpen = Boolean(v); draw(); }).catch(() => {});
    lab.tvWindow.onChange((v) => { tvWindowOpen = v; if (!stopped) draw(); });
  }

  function boardView(now) {
    const hash = location.hash;
    if (role === 'admin' && hash === '#tv') {
      // Drawn as the TV's 1920 x 1080 board scaled to fit (what any 16:9 TV shows), under a bar with the way back.
      return html`<div class="tv-preview" data-tv-preview>
        <div class="tv-preview-bar"><span>Preview: what the lab TV shows</span>
          <button class="btn small exit-preview" data-exit-preview @click=${() => { location.hash = ''; }}>Back to admin</button></div>
        <div class="tv-stage">${tvView(app.state, { now, timedOut: ui.timedOut })}</div></div>`;
    }
    if (role === 'admin' && hash === '#team') return teamView(ctx, { previewAs: ui.previewPerson || '' });
    if (role === 'admin') return adminView(ctx);
    if (role === 'team') return teamView(ctx);
    return tvView(app.state, { now, timedOut: ui.timedOut });
  }

  function overlay() {
    const people = activePeople(app.state);
    if (ui.tvExit) {
      const onSubmit = async (pin) => {
        if (await app.checkAdminPin(pin)) {
          if (ui.pinThen === 'folder') { ui.tvExit = false; ui.pinThen = null; armTvExitTimer(); chooseFolder(null, { fromBoard: true }); return; }
          rememberPinOk();
          await lab.setTvMode(false);
          ui.tvExit = false; armTvExitTimer(); chooseRole({ fromBoard: true });
        } else { ui.pinError = 'That PIN is not right.'; draw(); }
      };
      if (role === 'tv') return tvExitScreen({ error: ui.pinError, onCancel: closeTvExit, onSubmit });
      return pinScreen({
        mode: 'unlock', error: ui.pinError,
        message: ui.pinThen === 'folder' ? 'Changing the data folder needs the admin PIN: every lab PC must use the same folder.' : 'Changing how this PC is used needs the admin PIN.',
        onCancel: closeTvExit, onSubmit,
      });
    }
    // Chose Admin by mistake: a role with fewer rights needs no PIN. Offered while this PC hasn't been
    // used as admin yet (no name chosen), not on the lock screen of a working admin PC.
    const switchRole = () => chooseRole({ fromBoard: true, cancelLabel: 'Back to the PIN' });
    if (role === 'admin' && !app.hasAdminPin()) {
      return pinScreen({
        mode: 'set', error: ui.pinError, onSwitchRole: switchRole,
        onSubmit: async (pin, confirm) => {
          if (pin !== confirm) { ui.pinError = "The two PINs don't match."; draw(); return; }
          try { await app.setAdminPin(pin); ui.locked = false; ui.pinError = null; } catch (e) { ui.pinError = e.code === 'bad-pin' ? 'Use 4 to 8 digits.' : `Couldn't save the PIN (${e.code || e.message}).`; }
          draw();
        },
      });
    }
    if (role === 'admin' && ui.locked) {
      return pinScreen({
        // Always a way to fewer rights (pass 1, #1): a shared tablet left in Admin and locked is not a dead end for the team.
        mode: 'unlock', error: ui.pinError, onSwitchRole: switchRole,
        switchWords: config.person ? 'Not the lab lead?' : 'Chose Admin by mistake?',
        message: ui.lockedIdle ? 'Locked after 30 minutes without use. Enter the admin PIN to carry on.' : null,
        onSubmit: async (pin) => {
          if (await app.checkAdminPin(pin)) { ui.locked = false; ui.lockedIdle = false; ui.pinError = null; lastActivity = Date.now(); } else ui.pinError = 'That PIN is not right.';
          draw();
        },
      });
    }
    if (role === 'admin' && (!session.current() || ui.who)) {
      return whoScreen({
        people, title: 'Which person are you?', allowAdd: true,
        note: ui.who === 'to-save' ? 'Nothing was saved yet: choose your name, then do it again.' : 'Your name is recorded on the tasks you add and change.',
        onPick: async (id) => { session.select(id); config = await lab.config.set({ person: id }); ctx.whoPicked(); },
        onAdd: async (label) => {
          const id = await app.addPerson({ userId: store.newId('people'), label });
          session.select(id); config = await lab.config.set({ person: id }); ctx.whoPicked();
        },
        onCancel: session.current() ? () => { ui.who = false; draw(); } : null,
      });
    }
    if (role === 'team' && ui.who) {
      return whoScreen({
        people, note: ui.who === 'to-save' ? 'Nothing was saved yet: choose your name, then do it again.' : null,
        onPick: (id) => { session.select(id); ctx.whoPicked(); },
        onCancel: () => { ui.who = false; ui.switchFromCard = null; draw(); },
      });
    }
    if (ui.pcMenu) {
      return pcPanel({
        config, version, needsPin: role !== 'admin' && app.hasAdminPin(),
        onRole: () => {
          ui.pcMenu = false;
          if (role === 'admin') chooseRole({ fromBoard: true }); else leaveRole();
        },
        // Another folder is another lab: on a team PC it needs the admin PIN, as the role does (pass 1, #8).
        onFolder: () => {
          ui.pcMenu = false;
          if (role !== 'admin' && app.hasAdminPin()) { ui.tvExit = true; ui.pinThen = 'folder'; ui.pinError = null; draw(); return; }
          chooseFolder(null, { fromBoard: true });
        },
        tvWindow: lab.tvWindow && role !== 'tv' ? {
          open: tvWindowOpen,
          onOpen: () => { Promise.resolve(lab.tvWindow.open()).catch(() => {}); },
          onClose: () => { Promise.resolve(lab.tvWindow.close()).catch(() => {}); },
        } : null,
        updates: ui.update ? {
          update: ui.update, version, checking: ui.updateChecking,
          onInstall: () => ctx.installUpdate(),
          onCheck: () => {
            ui.updateChecking = true; draw();
            Promise.resolve(lab.updates.check()).then((s) => { ui.update = s; }, () => {}).finally(() => { ui.updateChecking = false; draw(); });
          },
        } : null,
        onToggle: async (key, value) => {
          config = await lab.config.set({ [key]: value });
          ctx.config = config;
          if (key === 'resetTeamName') session.setResetAfter(value ? TEAM_RESET_MS : null);
          if (key === 'notifications' && value) { notifier.reset(); checkNotes(); } // start from now: nothing earlier pops up
          draw();
        },
        onClose: () => { ui.pcMenu = false; draw(); },
      });
    }
    return nothing;
  }

  // "⋯" and "<name> ▾" menus close on a press outside them.
  installMenus(root, ctx);
  // Ctrl+V in the Tag photos window adds a copied picture to the inbox.
  installPhotoPaste(ctx);
  // Auto-update (1.15.0): how it stands on this PC.
  if (lab.updates && !TV_WINDOW) {
    lab.updates.onChange((u) => { if (stopped) return; ui.update = u; draw(); });
    Promise.resolve(lab.updates.status()).then((u) => { ui.update = u; draw(); }, () => {});
  }
  // Cards slide to their new place whenever the order changes (arrows, dragging, or another PC).
  const flip = createFlip(root);
  // Keyboard focus survives redraws: into dialogs and back out, and on the same control of the same card (n3 E1 E2 E9).
  const focusKeeper = role === 'tv' ? null : createFocusKeeper(root);
  // Admin: drag cards to reorder them, to another machine (Board) or to another person (Task List).
  const dnd = role === 'admin' || role === 'team' ? installDragDrop(root, {
    onDrop: ({ id, kind, from, to, beforeId, lineSide, rect }) => {
      if (kind === 'my') { dropMine({ app, ui }, { id, from, to, beforeId }).then(() => draw(), (e) => ctx.run(Promise.reject(e))); return; }
      flip.hint(id, rect);
      if (kind === 'item' && ui.tl && ui.tl.byDue && from === to) { draw(); return; } // sorted by due date: order is fixed
      const target = kind === 'item' && to === 'open' ? null : to;
      // Dropped above an urgent job it can't pass (pass 1, #5): it lands below them, and the note says why.
      const moved = app.state.tasks.find((x) => x.id === id);
      const before = beforeId ? app.state.tasks.find((x) => x.id === beforeId) : null;
      if (kind === 'machine' && moved && before && before.urgent && !moved.urgent) {
        const note = 'Urgent jobs stay first, so it went below them. Mark it urgent to put it ahead.';
        ui.toast = note;
        setTimeout(() => { if (ui.toast === note) { ui.toast = null; draw(); } }, 8000);
      }
      app.dropTask(id, { to: target, beforeId, lineSide }).then(() => draw(), (e) => {
        if (e && e.code === 'time-missing') { ui.moveTime = { id, machine: to, tpp: '', setup: '', beforeId, lineSide }; draw(); return; }
        ctx.run(Promise.reject(e));
      });
    },
    onEnd: ({ id, rect }) => { flip.hint(id, rect); draw(); },
  }) : null;

  let whoOpen = false;
  function draw() {
    if (stopped) return;
    if ((dnd && dnd.active) || ui.calDragging) return; // redrawn when the drag ends
    const now = new Date();
    syncMe();
    ctx.config = config;
    ctx.backup = backupStatus(app.state, now);
    const body = (role === 'admin' && (ui.locked || !app.hasAdminPin())) || ui.tvExit ? nothing : boardView(now);
    if (focusKeeper) focusKeeper.before();
    flip.before();
    const controls = role === 'tv' && ui.tvControls && !ui.tvExit ? tvControls({
      inWindow: TV_WINDOW,
      onExit: () => { ui.tvControls = false; leaveRole(); },
      onFullScreen: () => { if (lab.tvWindow) lab.tvWindow.toggleFullScreen(); },
      onClose: () => { if (lab.tvWindow) lab.tvWindow.close(); },
    }) : nothing;
    screen(html`${body}${controls}${overlay()}`);
    flip.after();
    // The name picker just opened: put focus on the first name, so the keyboard (and Esc) work in it.
    const picker = root.querySelector('[data-who-dialog]');
    if (picker && !whoOpen) { const first = picker.querySelector('[data-who], input'); if (first) first.focus(); }
    whoOpen = Boolean(picker);
    if (focusKeeper) focusKeeper.after();
    placeSearchResults(root);
    // A menu that would run off the bottom of the screen opens upward instead (pass 2, #13).
    for (const m of root.querySelectorAll('.menu.right')) {
      m.classList.remove('up');
      const r = m.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 8 && r.top - r.height - 40 > 0) m.classList.add('up');
    }
    if (role === 'tv' || location.hash === '#tv') fitTv(root);
  }

  // ---- pop-up notifications (This PC → Show pop-up notifications; never on the TV) ----
  // Each new board state is compared with the last one (src/core/notify.js). The first state after start-up
  // (or a reload) is only remembered, so nothing that happened before is reported.
  const notifier = createNotifier();
  const noteTargets = new Map(); // notification id -> {kind, taskId, forUser}
  let notesReady = false;
  const notesOn = () => role !== 'tv' && Boolean(config.notifications) && Boolean(lab.notify);
  const showNotes = (notes) => {
    if (!notesOn()) return;
    for (const n of notes) {
      noteTargets.set(n.id, { kind: n.kind, taskId: n.taskId, forUser: n.forUser });
      while (noteTargets.size > 50) noteTargets.delete(noteTargets.keys().next().value);
      Promise.resolve(lab.notify.show({ id: n.id, title: n.title, body: n.body })).catch(() => {});
    }
  };
  const checkNotes = () => {
    if (stopped || !notesReady || role === 'tv') return;
    const now = new Date();
    // A task becoming At risk or Late (any task on the admin PC, the person's own on a team PC) needs the
    // forecast, worked out only while notifications are on.
    const risks = notesOn() ? forecastFor(app.state, now).risks : null;
    showNotes(notifier.update(notifySnapshot(app.state, risks), { me: app.state.me.userId, role, now: now.getTime(), ownChanges }));
  };
  app.confirmed.then(() => { notifier.reset(); notesReady = true; checkNotes(); });
  if (role !== 'tv') timers.push(setInterval(() => { if (notesReady && notesOn()) showNotes(notifier.tick({ me: app.state.me.userId, now: Date.now() })); }, NOTIFY_TICK_MS));
  onNoteClick = (id) => {
    const n = noteTargets.get(id);
    if (!n || stopped) return;
    // Only for the person it was meant for: if the name has timed out or changed, just show the board.
    if (n.forUser && n.forUser !== app.state.me.userId) { draw(); return; }
    if (n.kind === 'down' && role === 'admin') {
      if (ui.tab !== 'calendar') leaveCalendar(ui);
      ui.tab = 'calendar'; ui.card = null; ui.histCard = null;
      openLabSetup(ui); // straight to Machine down time
    } else if (n.taskId && app.state.tasks.some((t) => t.id === n.taskId)) {
      ui.histCard = null; ui.card = { id: n.taskId };
    }
    draw();
  };

  const unsubscribe = app.subscribe(() => { if (!stopped) { draw(); checkNotes(); } });
  stopBoard = () => { stopped = true; onNoteClick = null; clearTimeout(tvExitTimer); unsubscribe(); timers.forEach(clearInterval); store.stop(); window.removeEventListener('resize', draw); window.removeEventListener('keydown', onEscape, { capture: true }); window.removeEventListener('keydown', onSearchKey); };
  setTimeout(() => { if (!stopped) { ui.timedOut = true; draw(); } }, LOADING_LIMIT_MS);
  timers.push(setInterval(() => {
    if (role === 'admin' && !ui.locked && Date.now() - lastActivity > ADMIN_IDLE_MS) { ui.locked = true; ui.lockedIdle = true; }
    // Nobody is touching the screen: finished cards can move down to "Done today" without moving under a finger.
    if (ui.placed && Object.keys(ui.placed).length && Date.now() - lastActivity >= KEEP_PLACE_IDLE_MS) ui.placed = {};
    draw();
    if (role !== 'tv' && store.status.ok) app.fixMscClashes().catch(() => {}); // two PCs gave out the same MSC number (1.16.0)
    checkNotes(); // a task can become Late (or At risk) just with time passing
  }, 30000));
  window.addEventListener('resize', draw);
  draw();

  // Housekeeping on Admin and Team PCs that may delete files: fold finished work into history,
  // fold old change files into the snapshot, and the daily backup. Leases keep it to one PC at a time.
  if (role !== 'tv' && probe.canDelete) {
    if (role === 'admin') app.ensureDefaults().catch(() => {});
    const holder = config.pcId;
    const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
    const jobs = async () => {
      if (stopped || ctx.importing || !store.status.ok) return;
      try {
        await app.fillJobColors();
        await ensureNextRepeats(app);
        await foldFinished(app, store, holder, { finishedBefore: startOfToday() });
        await store.compact();
        await runDailyBackup({ app, store, fs: lab.fs, holder, canDelete: probe.canDelete });
        if (role === 'admin') await lab.mirrorBackup().catch(() => {});
        if (ui.foldError) { ui.foldError = null; draw(); }
      } catch (e) {
        ui.foldError = (e && (e.code || e.message)) || 'unknown error';
        draw();
      }
    };
    jobs();
    timers.push(setInterval(jobs, JOBS_EVERY_MS));
  }

  // Job folders on M: (1.17.0): one PC at a time makes them, keeps their names and counts the files.
  if (ctx.jobFolders) {
    const look = async () => { try { const s = await ctx.jobFolders.drive.status(); ctx.jobFolders.available = s.on && s.reachable; draw(); } catch { /* shown when the window is opened */ } };
    look();
    timers.push(setInterval(() => { if (!stopped && !ctx.importing) ctx.jobFolders.tick(); }, 5000));
  }

  // Tag photos (README, "Tag photos"): every Admin and Team PC counts the photos waiting in the inbox; an admin PC with
  // a Claude API key reads them, every minute and right after photos are added (one PC at a time, lease
  // locks/photo-inbox). Readings that fail are tried again later; the window says why.
  if (role !== 'tv') {
    const photos = ctx.photos;
    const count = async () => {
      try { photos.waiting = (await lab.fs.list('inbox')).filter((f) => !f.isDir && PHOTO_EXT.test(f.name)).length; } catch { photos.waiting = 0; }
    };
    const importer = role === 'admin' && lab.claude ? createPhotoImport({
      app, fs: lab.fs, decode: decodePhoto, readTag: (o) => lab.claude.readTag(o),
      lease: () => store.acquireLease('locks/photo-inbox', config.pcId, 5 * 60000),
    }) : null;
    photos.run = async ({ force = false } = {}) => {
      if (stopped || !store.status.ok) return;
      if (importer && photos.hasKey && session.current()) { // also while the screen is locked: photos keep coming from phones
        try { photos.status = await importer.runOnce({ force }); photos.error = null; } catch (e) { photos.error = (e && (e.code || e.message)) || 'unknown error'; }
      }
      await count();
      draw();
    };
    photos.refreshKey = async () => {
      if (!lab.claude) return;
      try { photos.hasKey = Boolean((await lab.claude.status()).hasKey); } catch { photos.hasKey = false; }
      draw();
    };
    // A photo from a phone has arrived: read it at once, and again if more came while that was going on.
    if (role === 'admin' && lab.phone) lab.phone.onPhoto(async () => { await photos.run(); if (photos.waiting) await photos.run(); });
    photos.refreshKey().then(() => photos.run());
    timers.push(setInterval(() => photos.run(), PHOTO_EVERY_MS));
  }
}

boot();
