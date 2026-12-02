import { render, html } from 'lit-html';
import { createArtifactDbAdapter } from './store/artifactDb.js';
import { createApp } from './app/app.js';
import { roleFor } from './app/role.js';
import { foldFinished } from './app/fold.js';
import { tvView, fitTvColumns } from './views/tv.js';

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
  const ui = { timedOut: false, view: role === 'admin' && location.hash === '#tv' ? 'tv' : role };
  window.addEventListener('hashchange', () => { if (role === 'admin') { ui.view = location.hash === '#tv' ? 'tv' : 'admin'; draw(); } });

  function draw() {
    const now = new Date();
    render(html`<div data-ready>${tvView(app.state, { now, timedOut: ui.timedOut })}</div>`, root);
    fitTvColumns(root);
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
    const fold = () => foldFinished(app, store, holder).catch(() => {});
    fold();
    setInterval(fold, FOLD_EVERY_MS);
  }
}

boot();
