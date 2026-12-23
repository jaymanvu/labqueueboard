import { html, nothing } from 'lit-html';
import { connectionBanner } from './banner.js';
import { updateNote } from './updates.js';
import { jobFoldersNote, jobFoldersDialog, openJobFolders } from './jobFolders.js';
import { boardView } from './board.js';
import { addTaskDialog, openAddForm } from './addTask.js';
import { ico } from './icons.js';
import { nameOf, panelOpen, avatar, titleOf, liveTasks, ordinal, requestSiblings, cardPlace } from './shared.js';
import { orderQueue } from '../core/tasks.js';

/**
 * After Add task: "3071 · Housing added to CMM · 26th in line · Show it" for 10 seconds, since on a long line the new
 * row lands below the fold (C2A5). Show it goes to the board, scrolls the row into view and marks it for a moment.
 */
/** "2238 · Gear added to Atos Q · 4th in line · Show it" after Add task (the lead's page and, since 1.4.0, the team's). */
export function addedNote(ctx) {
  const { app, ui, draw } = ctx;
  const n = ui.added;
  if (!n) return nothing;
  const t = app.state.tasks.find((x) => x.id === n.id);
  if (!t) return nothing;
  if (!n.timer) n.timer = setTimeout(() => { if (ui.added === n) { ui.added = null; draw(); } }, 10000);
  const pos = orderQueue(liveTasks(app.state), t.machine).filter((x) => x.status === 'waiting').findIndex((x) => x.id === t.id);
  const show = () => {
    ui.added = null;
    if (app.role === 'team') { if (ui.teamCal) { leaveCalendar(ui); ui.teamCal = false; } ui.teamView = 'board'; } else if (ui.tab !== 'board') { leaveCalendar(ui); ui.tab = 'board'; }
    draw();
    setTimeout(() => {
      const el = document.querySelector(`[data-col] [data-task="${t.id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('just-added');
      setTimeout(() => el.classList.remove('just-added'), 2500);
      const b = el.querySelector('[data-open-card]');
      if (b) b.focus({ preventScroll: true });
    }, 0);
  };
  return html`<div class="toast undo-toast added-toast" role="status" data-added-toast><span><strong>${titleOf(app.state, t)}</strong> added to ${t.machine}${pos >= 0 ? ` · ${ordinal(pos + 1)} in line` : ''}${n.more ? ` · and ${n.more} more ${n.more === 1 ? 'card' : 'cards'} (${requestSiblings(app.state, t).map((x) => cardPlace(x)).join(', ')})` : ''}</span>
    <button class="link-btn" data-show-added @click=${show}>Show it</button>
    <button class="icon-x" aria-label="Close" data-added-close @click=${() => { ui.added = null; draw(); }}>×</button></div>`;
}
import { addItemDialog, openItemForm } from './taskList.js';
import { cardDetail, historyDetail } from './cardDetail.js';
import { searchBox } from './search.js';
import { leaveCalendar, askBeforeLeaving } from './calendar.js';
import { menuTrigger, menuList } from './menu.js';
import { ownersDialog, openOwners } from './owners.js';
import { mrTagsDialog, openMrTags } from './mrTags.js';
import { tagPhotosDialog, openTagPhotos } from './tagPhotos.js';

/** The five tabs in the header; Job library, People & reasons and Settings are in the "<name> ▾" menu. */
export const TOP_TABS = [['board', 'Board'], ['tasklist', 'Task List'], ['calendar', 'Calendar'], ['history', 'History'], ['stats', 'Stats']];
export const MENU_TABS = [['jobs', 'Job library', 'book'], ['people', 'People & reasons', 'users'], ['settings', 'Settings', 'gear']];
export const ADMIN_TABS = [...TOP_TABS, ...MENU_TABS.map(([k, label]) => [k, label])];

/** The person the Task List is filtered to ('' for Everyone or Unassigned): a new item starts assigned to them. */
const filteredPerson = (ui) => (ui.tl && ui.tl.person && ui.tl.person !== 'open' ? ui.tl.person : '');

/** Go to a tab (leaving the Calendar View drops what wasn't saved there). */
function goTab(ctx, k) {
  const { ui, draw } = ctx;
  if (k !== ui.tab && ui.tab === 'calendar' && askBeforeLeaving(ui, ctx.app.state, () => { leaveCalendar(ui); ui.tab = k; draw(); })) { draw(); return; }
  if (k !== ui.tab) leaveCalendar(ui);
  ui.tab = k;
  draw();
}

/**
 * "<name> ▾": backup status, Lab setup (Job library, People & reasons, Settings), Preview (TV, Team), Switch person,
 * This PC and Lock. A failed backup puts a red dot on the button, so it is never hidden in the menu.
 */
function adminMenu(ctx) {
  const { app, ui } = ctx;
  const state = app.state;
  const me = state.me.userId;
  const bad = Boolean(ctx.backup && ctx.backup.bad);
  const trigger = me
    ? menuTrigger(ctx, 'me', {
      cls: `me${bad ? ' warn' : ''}`, attr: 'data-me-menu', label: `You: ${nameOf(state, me)}. Lab setup, preview, this PC and lock${bad ? ' — the backup needs attention' : ''}`,
      // The tooltip is on the button itself (the gear inside is hidden from screen readers), and the gear is a gear (C2A6).
      title: `${nameOf(state, me)} · Lab setup (Job library, People & reasons, Settings), preview, this PC and lock${bad ? ' — the backup needs attention' : ''}`,
      content: html`${avatar(state, me)}<span class="me-name"><span class="sr-only">You: </span>${nameOf(state, me)}</span>${bad ? html`<span class="warn-dot" aria-hidden="true"></span>` : nothing}<span class="me-setup" aria-hidden="true">${ico('gear', 14)}</span>${ico('chev', 14)}`,
    })
    : html`<button class="btn primary" data-who-switch @click=${ctx.whoSwitch}>Choose your name</button>`;
  const items = [
    ctx.backup ? { info: ctx.backup.text, backup: true, icon: ico(bad ? 'cloudBad' : 'cloud', 14) } : null,
    ctx.backup ? 'sep' : null,
    { heading: 'Lab setup' },
    ...MENU_TABS.map(([k, label, icon]) => ({ label, icon: ico(icon), attr: 'data-tab', value: k, checked: ui.tab === k, onSelect: () => goTab(ctx, k) })),
    ctx.jobFolders ? { label: 'Job folders…', icon: ico('file'), attr: 'data-open-job-folders', onSelect: () => openJobFolders(ctx) } : null,
    { label: 'Machine owners…', icon: ico('users'), attr: 'data-open-owners', onSelect: () => { openOwners(ui); ctx.draw(); } },
    'sep',
    { label: 'Print MR tags…', icon: ico('file'), attr: 'data-open-mr-tags', onSelect: () => { openMrTags(ui, state); ctx.draw(); } },
    { label: 'Print production QR codes…', icon: ico('file'), attr: 'data-open-prd-codes', onSelect: () => { openMrTags(ui, state, 'prd'); ctx.draw(); } },
    { label: 'Tag photos…', icon: ico('file'), attr: 'data-open-tag-photos', onSelect: () => { openTagPhotos(ui); ctx.draw(); } },
    'sep',
    { heading: 'Preview' },
    { label: 'TV screen', icon: ico('tv'), attr: 'data-preview', value: 'tv', onSelect: () => { location.hash = 'tv'; } },
    { label: 'Team view', icon: ico('users'), attr: 'data-preview', value: 'team', onSelect: () => { location.hash = 'team'; } },
    'sep',
    { label: 'Switch person…', icon: ico('switchUser'), attr: 'data-who-switch', sub: nameOf(state, me), onSelect: () => ctx.whoSwitch() },
    { label: 'This PC…', icon: ico('pc'), attr: 'data-open-pc', onSelect: () => ctx.openPcMenu() },
    { label: 'Lock', icon: ico('lock'), attr: 'data-lock', sub: 'PIN to reopen', onSelect: () => ctx.lock() },
  ];
  return html`<div class="menu-host">${trigger}${me ? menuList(ctx, 'me', items, { cls: 'me-menu', label: 'Lab setup and this PC' }) : nothing}</div>`;
}

/** Admin page: header, tabs, the chosen tab and the Add task dialog. */
export function adminView(ctx) {
  const { app, ui, draw, tabs = {} } = ctx;
  const state = app.state;
  const body = ui.tab === 'board' ? boardView(ctx) : tabs[ui.tab] ? tabs[ui.tab](ctx) : nothing;
  const menuTab = MENU_TABS.find(([k]) => k === ui.tab);
  return html`<div class="page app-page ${ui.tab === 'board' ? 'on-board' : ''}">${connectionBanner(state, ui)}${updateNote(ctx)}${jobFoldersNote(ctx)}
    <header class="hdr top" data-admin-head>
      <div class="brand">Metrology queue</div>
      <nav class="tabs" aria-label="Admin sections">
        ${TOP_TABS.map(([k, label]) => html`<button class="tab" data-tab=${k} aria-pressed=${ui.tab === k ? 'true' : 'false'} aria-current=${ui.tab === k ? 'page' : nothing} @click=${() => goTab(ctx, k)}>${label}</button>`)}
        ${menuTab ? html`<span class="tab on extra" aria-current="page" data-menu-tab=${menuTab[0]}>${menuTab[1]}</span>` : nothing}
      </nav>
      <div class="hdr-right">
        ${searchBox(ctx, { placeholder: 'Search jobs, parts, people' })}
        <button class="btn primary" data-add @click=${() => { if (ui.tab === 'tasklist') { ui.addItem = openItemForm(ui, state, filteredPerson(ui)); } else { ui.add = openAddForm(ui, state); } draw(); }}>${ico('plus')} ${ui.tab === 'tasklist' ? 'Add Task List item' : 'Add task'}</button>
        ${adminMenu(ctx)}
      </div>
    </header>
    <div class="page-in">
      ${ui.foldError ? html`<div class="toast" role="alert" data-fold-error>Couldn't move finished tasks into history (${ui.foldError}). They stay on the board, and this is tried again every 5 minutes.</div>` : nothing}
      ${ui.toast && !panelOpen(ui) ? html`<div class="toast" role="alert" data-toast>${ui.toast}</div>` : nothing}
      ${body}
    </div>
    ${addedNote(ctx)}
    ${ui.add ? addTaskDialog(ctx) : nothing}
    ${ui.addItem ? addItemDialog(ctx) : nothing}
    ${ui.card ? cardDetail(ctx) : nothing}
    ${ui.histCard && ui.tab !== 'history' ? historyDetail(ctx) : nothing}
    ${ui.owners ? ownersDialog(ctx) : nothing}
    ${ui.jobFolders ? jobFoldersDialog(ctx) : nothing}
    ${ui.mrTags ? mrTagsDialog(ctx) : nothing}
    ${ui.tagPhotos ? tagPhotosDialog(ctx) : nothing}
  </div>`;
}
