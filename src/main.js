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

const LOADING_LIMIT_MS = 10000;
const FOLD_EVERY_MS = 5 * 60000;

async function boot() {
  const root = document.getElementById('app');
  root.textContent = ''; // lit-html renders after existing children; drop the loading note
  const api = globalThis.claude;
  const [db, user] = api ? await Promise.all([api.use('db'), api.use('user')]) : [null, null];
  if (!db) {
    render(html`<p style="padding:24px" data-ready>Sign in to claude.ai with your lab account to see the board.</p>`, root);
    return;
  }
  const [userId, isOwner, canEdit, canWrite] = user
    ? await Promise.all([user.id(), user.isOwner(), user.canEdit(), user.can('data.write')])
    : [null, false, false, false];
  const role = roleFor({ isOwner, canEdit, canWrite });
  const store = createArtifactDbAdapter(db);
  const app = createApp({ store, me: { userId }, role });
  const ui = { timedOut: false, view: role === 'admin' && location.hash === '#tv' ? 'tv' : role, tab: 'board', add: null, toast: null, confirmDelete: null, drag: null };
  let downloadsApi;
  const ctx = {
    app, ui, store, user, draw: () => draw(), run: null,
    tabs: { jobs: jobsView, history: historyView, people: peopleView },
    downloads: async () => (downloadsApi ??= await api.use('downloads')),
  };
  ctx.run = (promise) => Promise.resolve(promise).then(
    () => { if (ui.toast) { ui.toast = null; draw(); } },
    (e) => { ui.toast = `Couldn't save — try again. (${(e && (e.code || e.message)) || 'unknown error'})`; draw(); },
  );
  window.addEventListener('hashchange', () => { if (role === 'admin') { ui.view = location.hash === '#tv' ? 'tv' : 'admin'; draw(); } });

  function draw() {
    const now = new Date();
    const view = ui.view === 'admin' ? adminView(ctx) : ui.view === 'team' ? teamView(ctx) : tvView(app.state, { now, timedOut: ui.timedOut });
    render(html`<div data-ready>${view}</div>`, root);
    if (ui.view === 'tv') fitTvColumns(root);
  }
  app.subscribe(draw);
  setTimeout(() => { ui.timedOut = true; draw(); }, LOADING_LIMIT_MS);
  setInterval(draw, 30000);
  window.addEventListener('resize', draw);
  draw();

  if (role === 'admin') {
    await app.ready;
    app.ensureDefaults().catch(() => {});
    const holder = `tab-${Math.random().toString(36).slice(2)}`;
    const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
    const fold = () => foldFinished(app, store, holder, { finishedBefore: startOfToday() }).catch(() => {});
    fold();
    setInterval(fold, FOLD_EVERY_MS);
  }
}

boot();
