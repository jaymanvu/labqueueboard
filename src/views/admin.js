import { html, nothing } from 'lit-html';
import { connectionBanner } from './banner.js';
import { boardView } from './board.js';
import { addTaskDialog, newAddForm } from './addTask.js';
import { plusIcon } from './icons.js';

export const ADMIN_TABS = [['board', 'Board'], ['jobs', 'Job library'], ['history', 'History'], ['people', 'People & reasons'], ['settings', 'Settings']];

/** Admin page: header, tabs, the chosen tab and the Add task dialog. */
export function adminView(ctx) {
  const { app, ui, draw, tabs = {} } = ctx;
  const state = app.state;
  const body = ui.tab === 'board' ? boardView(ctx) : tabs[ui.tab] ? tabs[ui.tab](ctx) : nothing;
  return html`<div class="page">${connectionBanner(state, ui)}
    <div class="page-in">
      <header class="top">
        <div class="top-left"><h1>Metrology queue</h1><span class="role-chip">Admin</span>
          <nav class="tabs" aria-label="Admin sections">
            ${ADMIN_TABS.map(([k, label]) => html`<button data-tab=${k} aria-pressed=${ui.tab === k ? 'true' : 'false'} @click=${() => { ui.tab = k; draw(); }}>${label}</button>`)}
          </nav></div>
        <div class="top-right">
          <span class="status-note ${ctx.backup && ctx.backup.bad ? 'bad' : ''}" data-backup>${ctx.backup ? ctx.backup.text : 'Backups run from the desktop app on the admin PC'}</span>
          <span class="status-note">Preview:</span>
          <button class="btn small" data-preview="tv" @click=${() => { location.hash = 'tv'; }}>TV</button>
          <button class="btn small" data-preview="team" @click=${() => { location.hash = 'team'; }}>Team</button>
          <button class="btn primary" data-add @click=${() => { ui.add = newAddForm(state); draw(); }}>${plusIcon} Add task</button>
        </div>
      </header>
      ${ui.quota ? html`<div class="toast" role="alert" data-quota>The board's database is full, so changes can't be saved. Archive the oldest history weeks to the server folder to make room.
        <button class="btn small" data-archive-now @click=${ctx.archiveNow}>Archive oldest weeks now</button></div>` : nothing}
      ${ui.foldError ? html`<div class="toast" role="alert" data-fold-error>Couldn't move finished tasks into history (${ui.foldError}). They stay on the board, and this is tried again every 5 minutes.</div>` : nothing}
      ${ui.toast ? html`<div class="toast" role="alert" data-toast>${ui.toast}</div>` : nothing}
      ${body}
    </div>
    ${ui.add ? addTaskDialog(ctx) : nothing}
  </div>`;
}
