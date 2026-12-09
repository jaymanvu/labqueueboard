// Lab Queue Board — desktop app start-up. Runs inside Electron; `window.lab` (electron/preload.cjs)
// is the only way to reach the data folder and this PC's own settings.
import { render, html, nothing } from 'lit-html';
import { createFolderStore } from './store/folder/folderStore.js';
import { probeFolder } from './store/folder/probe.js';
import { createApp } from './app/app.js';
import { createSession } from './app/session.js';
import { foldFinished } from './app/fold.js';
import { runDailyBackup } from './app/dailyBackup.js';
import { tvView, fitTvColumns } from './views/tv.js';
import { adminView } from './views/admin.js';
import { jobsView } from './views/jobs.js';
import { historyView } from './views/history.js';
import { peopleView } from './views/people.js';
import { teamView } from './views/team.js';
import { settingsView, backupStatus } from './views/settings.js';
import { taskListView } from './views/taskList.js';
import { calendarView } from './views/calendar.js';
import { createFlip } from './views/flip.js';
import { installDragDrop } from './views/dnd.js';
import { folderScreen, waitingScreen, roleScreen, whoScreen, pinScreen, pcPanel } from './views/setup.js';

const LOADING_LIMIT_MS = 10000;
const JOBS_EVERY_MS = 5 * 60000;
const ADMIN_IDLE_MS = 30 * 60000;
const TEAM_RESET_MS = 10 * 60000;
const RETRY_FOLDER_MS = 10000;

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
const screen = (tpl) => render(html`<div data-ready>${tpl}</div>`, root);

let retryTimer = null;
let stopBoard = null; // set while a board runs; stops its drawing and housekeeping

async function boot() {
  retryTimer = null;
  root.textContent = '';
  if (!lab) { screen(html`<p style="padding:24px">This page runs inside the Lab Queue Board app.</p>`); return; }
  config = await lab.config.get();
  version = await lab.version().catch(() => '');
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

function chooseRole() {
  screen(roleScreen({
    current: config.role,
    onPick: async (role) => { config = await lab.config.set({ role }); lab.reload(); },
  }));
}

async function startBoard(probe) {
  const role = config.role;
  let stopped = false;
  const timers = [];
  const session = createSession({ resetAfterMs: role === 'team' && config.resetTeamName !== false ? TEAM_RESET_MS : null });
  if (role === 'admin' && config.person) session.select(config.person);
  const store = createFolderStore({ fs: lab.fs, pc: config.pcId, by: () => session.current(), canDelete: probe.canDelete, onStatus: (st) => app && app.setStoreStatus(st) });
  let app = null;
  await store.start();
  app = createApp({ store, me: { userId: session.current() }, role: role === 'tv' ? 'tv' : role });
  app.setStoreStatus(store.status);
  await app.ready;

  const ui = {
    timedOut: false, tab: 'board', add: null, toast: null, confirmDelete: null, drag: null,
    locked: role === 'admin', pinError: null, pcMenu: false, who: false, tvExit: false, view: role,
  };
  let lastActivity = Date.now();
  const ctx = {
    app, ui, store, config, draw: () => draw(), run: null, session,
    tabs: { tasklist: taskListView, calendar: calendarView, jobs: jobsView, history: historyView, people: peopleView, settings: settingsView },
    backup: null,
    saveFile: (opts) => lab.saveFile(opts),
    listBackups: async () => (await lab.fs.list('backups')).map((f) => f.name).filter((n) => /^board-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse(),
    readBackup: (name) => lab.fs.readText(`backups/${name}`),
    openPcMenu: () => { ui.pcMenu = true; draw(); },
    lock: () => { ui.locked = true; draw(); },
    whoSwitch: () => { ui.who = true; draw(); },
    changePin: (oldPin, newPin) => app.changeAdminPin(oldPin, newPin),
  };
  ctx.run = (promise) => Promise.resolve(promise).then(
    () => { if (ui.toast) { ui.toast = null; draw(); } },
    (e) => {
      const code = (e && (e.code || e.message)) || 'unknown error';
      if (code === 'folder-unavailable') ui.toast = "Couldn't save — the data folder can't be reached. Try again when it's back.";
      else if (code === 'read-only') ui.toast = 'This PC is read-only until the app is updated.';
      else if (code === 'no-person') { ui.who = true; ui.toast = null; }
      else if (code === 'not-allowed' || code === 'not-yours') ui.toast = "That's not something this role can change.";
      else ui.toast = `Couldn't save — try again. (${code})`;
      draw();
    },
  );

  // Leaving the TV or team role needs the admin PIN; with no PIN set yet there is nothing to check.
  async function leaveRole() {
    if (!app.hasAdminPin()) { if (role === 'tv') await lab.setTvMode(false); chooseRole(); return; }
    ui.tvExit = true; ui.pinError = null; draw();
  }
  const syncMe = () => { const who = session.current(); if (app.state.me.userId !== who) app.setMe(who); };
  const activity = () => {
    lastActivity = Date.now();
    // If the name has timed out, forget it before this click runs, so it isn't credited to the last person.
    const before = app.state.me.userId;
    session.touch(); syncMe();
    if (before && !app.state.me.userId) draw();
  };
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, activity, { capture: true }));
  window.addEventListener('keydown', (e) => {
    if (role === 'tv' && e.ctrlKey && e.shiftKey && (e.key === 'Q' || e.key === 'q')) leaveRole();
  });
  window.addEventListener('hashchange', () => draw());
  if (role === 'tv') lab.setTvMode(true);

  function boardView(now) {
    const hash = location.hash;
    if (role === 'admin' && hash === '#tv') {
      return html`${tvView(app.state, { now, timedOut: ui.timedOut })}<button class="btn small exit-preview" data-exit-preview @click=${() => { location.hash = ''; }}>Back to admin</button>`;
    }
    if (role === 'admin' && hash === '#team') return teamView(ctx, { previewAs: ui.previewPerson || '' });
    if (role === 'admin') return adminView(ctx);
    if (role === 'team') return teamView(ctx);
    return tvView(app.state, { now, timedOut: ui.timedOut });
  }

  function overlay() {
    const people = app.state.people.filter((p) => p.active !== false);
    if (ui.tvExit) {
      return pinScreen({
        mode: 'unlock', error: ui.pinError,
        onCancel: () => { ui.tvExit = false; draw(); },
        onSubmit: async (pin) => {
          if (await app.checkAdminPin(pin)) { await lab.setTvMode(false); ui.tvExit = false; chooseRole(); } else { ui.pinError = 'That PIN is not right.'; draw(); }
        },
      });
    }
    if (role === 'admin' && !app.hasAdminPin()) {
      return pinScreen({
        mode: 'set', error: ui.pinError,
        onSubmit: async (pin, confirm) => {
          if (pin !== confirm) { ui.pinError = "The two PINs don't match."; draw(); return; }
          try { await app.setAdminPin(pin); ui.locked = false; ui.pinError = null; } catch (e) { ui.pinError = e.code === 'bad-pin' ? 'Use 4 to 8 digits.' : `Couldn't save the PIN (${e.code || e.message}).`; }
          draw();
        },
      });
    }
    if (role === 'admin' && ui.locked) {
      return pinScreen({
        mode: 'unlock', error: ui.pinError,
        onSubmit: async (pin) => {
          if (await app.checkAdminPin(pin)) { ui.locked = false; ui.pinError = null; lastActivity = Date.now(); } else ui.pinError = 'That PIN is not right.';
          draw();
        },
      });
    }
    if (role === 'admin' && (!session.current() || ui.who)) {
      return whoScreen({
        people, title: 'Which person are you?', note: 'Your name is recorded on the tasks you add and change.', allowAdd: true,
        onPick: async (id) => { session.select(id); config = await lab.config.set({ person: id }); ui.who = false; syncMe(); draw(); },
        onAdd: async (label) => {
          const id = store.newId('people');
          await app.addPerson({ userId: id, label });
          session.select(id); config = await lab.config.set({ person: id }); ui.who = false; syncMe(); draw();
        },
        onCancel: session.current() ? () => { ui.who = false; draw(); } : null,
      });
    }
    if (role === 'team' && ui.who) {
      return whoScreen({
        people, onPick: (id) => { session.select(id); ui.who = false; syncMe(); draw(); },
        onCancel: () => { ui.who = false; draw(); },
      });
    }
    if (ui.pcMenu) {
      return pcPanel({
        config, version,
        onRole: () => {
          ui.pcMenu = false;
          if (role === 'admin') chooseRole(); else leaveRole();
        },
        onFolder: () => { ui.pcMenu = false; chooseFolder(null, { fromBoard: true }); },
        onToggle: async (key, value) => {
          config = await lab.config.set({ [key]: value });
          ctx.config = config;
          if (key === 'resetTeamName') session.setResetAfter(value ? TEAM_RESET_MS : null);
          draw();
        },
        onClose: () => { ui.pcMenu = false; draw(); },
      });
    }
    return nothing;
  }

  // Cards slide to their new place whenever the order changes (arrows, dragging, or another PC).
  const flip = createFlip(root);
  // Admin: drag cards to reorder them, to another machine (Board) or to another person (Task List).
  const dnd = role === 'admin' ? installDragDrop(root, {
    onDrop: ({ id, kind, from, to, beforeId, rect }) => {
      flip.hint(id, rect);
      if (kind === 'item' && ui.tl && ui.tl.byDue && from === to) { draw(); return; } // sorted by due date: order is fixed
      const target = kind === 'item' && to === 'open' ? null : to;
      app.dropTask(id, { to: target, beforeId }).then(() => draw(), (e) => {
        if (e && e.code === 'time-missing') { ui.moveTime = { id, machine: to, tpp: '', setup: '', beforeId }; draw(); return; }
        ctx.run(Promise.reject(e));
      });
    },
    onEnd: ({ id, rect }) => { flip.hint(id, rect); draw(); },
  }) : null;

  function draw() {
    if (stopped) return;
    if (dnd && dnd.active) return; // redrawn when the drag ends
    const now = new Date();
    syncMe();
    ctx.config = config;
    ctx.backup = backupStatus(app.state, now);
    const body = (role === 'admin' && (ui.locked || !app.hasAdminPin())) || ui.tvExit ? nothing : boardView(now);
    flip.before();
    screen(html`${body}${overlay()}`);
    flip.after();
    if (role === 'tv' || location.hash === '#tv') fitTvColumns(root);
  }

  const unsubscribe = app.subscribe(() => { if (!stopped) draw(); });
  stopBoard = () => { stopped = true; unsubscribe(); timers.forEach(clearInterval); store.stop(); window.removeEventListener('resize', draw); };
  setTimeout(() => { if (!stopped) { ui.timedOut = true; draw(); } }, LOADING_LIMIT_MS);
  timers.push(setInterval(() => {
    if (role === 'admin' && !ui.locked && Date.now() - lastActivity > ADMIN_IDLE_MS) ui.locked = true;
    draw();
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
}

boot();
