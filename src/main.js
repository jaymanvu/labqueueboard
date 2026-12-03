import { render, html } from 'lit-html';
import { createArtifactDbAdapter } from './store/artifactDb.js';
import { createApp } from './app/app.js';
import { roleFor } from './app/role.js';
import { foldFinished } from './app/fold.js';
import { tvView, fitTvColumns } from './views/tv.js';
import { adminView } from './views/admin.js';
import { jobsView } from './views/jobs.js';
import { historyView } from './views/history.js';
import { peopleView } from './views/people.js';
import { teamView } from './views/team.js';
import { settingsView, backupStatus } from './views/settings.js';
import { startBackupRunner } from './desktop/backupRunner.js';

const LOADING_LIMIT_MS = 10000;
const FOLD_EVERY_MS = 5 * 60000;

async function boot() {
  const root = document.getElementById('app');
  root.textContent = ''; // lit-html renders after existing children; drop the loading note
  const api = globalThis.claude;
  const [db, user, desktop] = api ? await Promise.all([api.use('db'), api.use('user'), api.use('desktop')]) : [null, null, null];
  if (!db) {
    render(html`<p style="padding:24px" data-ready>Sign in to claude.ai with your lab account to see the board.</p>`, root);
    return;
  }
  const [userId, isOwner, canEdit, canWrite] = user
    ? await Promise.all([user.id(), user.isOwner(), user.canEdit(), user.can('data.write')])
    : [null, false, false, false];
  const role = roleFor({ isOwner, canEdit, canWrite, isPerson: false });
  const store = createArtifactDbAdapter(db);
  const app = createApp({ store, me: { userId }, role });
  // Contributors and the TV's Viewer account look the same to can("data.write") when the root rule
  // is admin-only, so a non-admin is a team member exactly when they're on the People list.
  const viewFor = () => {
    if (role === 'admin') return location.hash === '#tv' ? 'tv' : location.hash === '#team' ? 'team-preview' : 'admin';
    const isPerson = app.state.people.some((p) => p.id === userId && p.active !== false);
    return roleFor({ isOwner: false, canEdit: false, canWrite, isPerson });
  };
  const syncOnline = () => app.setOffline(navigator.onLine === false);
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();
  let reloadScheduled = false;
  app.subscribe((st) => {
    // A dead subscription never recovers by itself; reload a minute later so an unattended TV comes back.
    if (!st.connection.ok && !reloadScheduled) { reloadScheduled = true; setTimeout(() => location.reload(), 60000); }
  });
  const ui = { timedOut: false, view: viewFor(), tab: 'board', add: null, toast: null, confirmDelete: null, drag: null };
  let downloadsApi;
  const ctx = {
    app, ui, store, user, draw: () => draw(), run: null,
    tabs: { jobs: jobsView, history: historyView, people: peopleView, settings: settingsView },
    desktop, runner: null, needsPermission: false, backup: null,
    downloads: async () => (downloadsApi ??= await api.use('downloads')),
  };
  ctx.run = (promise) => Promise.resolve(promise).then(
    () => { if (ui.toast) { ui.toast = null; draw(); } },
    (e) => {
      const code = (e && (e.code || e.message)) || 'unknown error';
      if (code === 'quota_exceeded') ui.quota = true;
      else if (code === 'resource_exhausted') ui.toast = 'Too many changes at once — wait a moment and try again.';
      else ui.toast = `Couldn't save — try again. (${code})`;
      draw();
    },
  );
  ctx.archiveNow = async () => {
    if (!ctx.runner) { ui.toast = 'Open the installed desktop app on the admin PC to archive old history to the server folder.'; draw(); return; }
    try { await ctx.runner.archiveOldest(); ui.quota = false; } catch (e) { ui.toast = `Couldn't archive — ${e.message}`; }
    draw();
  };
  let runnerStatus = null;
  const startRunner = () => {
    if (ctx.runner) return;
    ctx.runner = startBackupRunner({ app, store, desktop, onStatus: (st) => { runnerStatus = st; draw(); } });
  };
  ctx.allowFolderAccess = async () => {
    const r = await desktop.permissions.request(['full-access']).catch(() => null);
    ctx.needsPermission = !(r && r['full-access'] === 'granted');
    if (!ctx.needsPermission) startRunner();
    draw();
  };
  window.addEventListener('hashchange', () => draw());

  function draw() {
    const now = new Date();
    ui.view = viewFor();
    ctx.backup = backupStatus(app.state, runnerStatus, Boolean(desktop && desktop.fs), now);
    const view = ui.view === 'admin' ? adminView(ctx)
      : ui.view === 'team' ? teamView(ctx)
      : ui.view === 'team-preview' ? teamView(ctx, { previewAs: ui.previewPerson || '' })
      : html`${tvView(app.state, { now, timedOut: ui.timedOut })}${role === 'admin'
          ? html`<button class="btn small exit-preview" data-exit-preview @click=${() => { location.hash = ''; }}>Back to admin</button>` : ''}`;
    render(html`<div data-ready>${view}</div>`, root);
    if (ui.view === 'tv') fitTvColumns(root);
  }
  app.subscribe(draw);
  setTimeout(() => { ui.timedOut = true; draw(); }, LOADING_LIMIT_MS);
  setInterval(draw, 30000);
  window.addEventListener('resize', draw);
  draw();

  if (role === 'admin') {
    await app.confirmed; // never fold or back up from a cached copy of the board
    app.ensureDefaults().catch(() => {});
    const holder = `tab-${Math.random().toString(36).slice(2)}`;
    const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
    const fold = () => (ctx.importing ? Promise.resolve(0) : foldFinished(app, store, holder, { finishedBefore: startOfToday() }).then(
      () => { if (ui.foldError) { ui.foldError = null; draw(); } },
      (e) => { ui.foldError = (e && (e.code || e.message)) || 'unknown error'; draw(); },
    ));
    fold();
    setInterval(fold, FOLD_EVERY_MS);
    if (desktop && desktop.fs) {
      const perm = await desktop.permissions.state('full-access').catch(() => 'unavailable');
      if (perm === 'granted') startRunner();
      else { ctx.needsPermission = true; draw(); }
    }
  }
}

boot();
