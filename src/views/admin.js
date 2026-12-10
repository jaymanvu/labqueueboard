import { html, nothing } from 'lit-html';
import { connectionBanner } from './banner.js';
import { boardView } from './board.js';
import { addTaskDialog, newAddForm } from './addTask.js';
import { plusIcon } from './icons.js';
import { nameOf, panelOpen } from './shared.js';
import { addItemDialog, openItemForm } from './taskList.js';
import { cardDetail, historyDetail } from './cardDetail.js';
import { searchBox } from './search.js';
import { leaveCalendar } from './calendar.js';

export const ADMIN_TABS = [['board', 'Board'], ['tasklist', 'Task List'], ['calendar', 'Calendar View'], ['jobs', 'Job library'], ['history', 'History'], ['stats', 'Stats'], ['people', 'People & reasons'], ['settings', 'Settings']];

/** The person the Task List is filtered to ('' for Everyone or Unassigned): a new item starts assigned to them. */
const filteredPerson = (ui) => (ui.tl && ui.tl.person && ui.tl.person !== 'open' ? ui.tl.person : '');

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
            ${ADMIN_TABS.map(([k, label]) => html`<button data-tab=${k} aria-pressed=${ui.tab === k ? 'true' : 'false'} @click=${() => { if (k !== ui.tab) leaveCalendar(ui); ui.tab = k; draw(); }}>${label}</button>`)}
          </nav></div>
        <div class="top-right">
          ${searchBox(ctx)}
          <span class="status-note ${ctx.backup && ctx.backup.bad ? 'bad' : ''}" data-backup>${ctx.backup ? ctx.backup.text : ''}</span>
          ${state.me.userId
            ? html`<button class="btn small" data-who-switch title="Your name is recorded on the changes you make. Click to change it." @click=${ctx.whoSwitch}>You: <strong>${nameOf(state, state.me.userId)}</strong></button>`
            : html`<button class="btn small primary" data-who-switch @click=${ctx.whoSwitch}>Choose your name</button>`}
          <span class="status-note">Preview:</span>
          <button class="btn small" data-preview="tv" @click=${() => { location.hash = 'tv'; }}>TV</button>
          <button class="btn small" data-preview="team" @click=${() => { location.hash = 'team'; }}>Team</button>
          <button class="btn small" data-open-pc @click=${ctx.openPcMenu}>This PC</button>
          <button class="btn small" data-lock @click=${ctx.lock}>Lock</button>
          <button class="btn primary" data-add @click=${() => { if (ui.tab === 'tasklist') { ui.addItem = openItemForm(ui, state, filteredPerson(ui)); } else { ui.add = newAddForm(state); } draw(); }}>${plusIcon} ${ui.tab === 'tasklist' ? 'Add Task List item' : 'Add task'}</button>
        </div>
      </header>
      ${ui.foldError ? html`<div class="toast" role="alert" data-fold-error>Couldn't move finished tasks into history (${ui.foldError}). They stay on the board, and this is tried again every 5 minutes.</div>` : nothing}
      ${ui.toast && !panelOpen(ui) ? html`<div class="toast" role="alert" data-toast>${ui.toast}</div>` : nothing}
      ${body}
    </div>
    ${ui.add ? addTaskDialog(ctx) : nothing}
    ${ui.addItem ? addItemDialog(ctx) : nothing}
    ${ui.card ? cardDetail(ctx) : nothing}
    ${ui.histCard && ui.tab !== 'history' ? historyDetail(ctx) : nothing}
  </div>`;
}
