// Quick search in the admin and team headers: live machine tasks, Task List items and History, with
// arrow keys + Enter. Ctrl+K (or "/" when not typing) puts the cursor in it (src/main.js); Esc closes it.
import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { MACHINES, STATUS_LABEL, TASK_LIST, GENERAL_JOB, OPEN_LABEL } from '../core/constants.js';
import { orderQueue } from '../core/tasks.js';
import { itemJob } from '../core/cards.js';
import { quickSearch, boardTie } from '../core/search.js';
import { historyRecords } from '../app/app.js';
import { titleView, liveTasks, nameOf, reasonText, titleOf, ordinal, shortDate, dateLabel, statusLabel, doneByText, forecastFor, riskChip } from './shared.js';
import { searchIcon } from './icons.js';

/** Results shown per group; the rest are counted ("and 4 more"). */
const PER_GROUP = 8;

const partName = (state, jn) => {
  const job = state.jobs.get(jn);
  return job ? job.partName : jn === GENERAL_JOB ? 'General / odd jobs' : '';
};

/** The words a flagged job is found by: "late", or "at risk". */
const riskWords = (r) => (!r ? null : r.state === 'late' ? 'late' : 'at risk');

/**
 * Search results for the query, grouped: On the board, Task List, History.
 * @returns {{key: string, title: string, items: object[], more: number}[]}
 */
export function searchGroups(state, query) {
  const liveNow = liveTasks(state);
  const board = liveNow.filter((t) => MACHINES.includes(t.machine));
  const items = liveNow.filter((t) => t.machine === TASK_LIST);
  // Newest first, so the latest work on a job comes before older records of the same rank.
  const history = [...historyRecords(state)].sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0));
  // Equal matches on the board: running, paused, urgent waiting, waiting, then by place in line.
  const queues = new Map(MACHINES.map((m) => [m, orderQueue(liveNow, m).map((x) => x.id)]));
  const placeOf = (t) => queues.get(t.machine).indexOf(t.id);
  const { risks } = forecastFor(state);
  const whereOnBoard = (t) => {
    if (t.status === 'in_progress') return `${t.machine} · running now`;
    if (t.status === 'paused') return `${t.machine} · paused`;
    const pos = orderQueue(liveNow, t.machine).filter((x) => x.status === 'waiting').findIndex((x) => x.id === t.id);
    return pos >= 0 ? `${t.machine} · ${ordinal(pos + 1)} in line` : t.machine;
  };
  const groups = [
    {
      key: 'board', title: 'On the board',
      found: quickSearch(query, board, (t) => ({
        // "at risk" and "late" find the jobs flagged At risk / Late for their Needed by date.
        job: t.jobNumber, texts: [partName(state, t.jobNumber), t.title, t.mr, reasonText(t), t.requestedBy, t.assignee ? nameOf(state, t.assignee) : null, t.machine, riskWords(risks.get(t.id))],
      }), boardTie(placeOf)),
      item: (t) => ({
        kind: 'task', id: t.id, task: t, title: titleView(state, t), status: STATUS_LABEL[t.status], statusKey: t.status, risk: risks.get(t.id) || null,
        where: `${whereOnBoard(t)} · ${t.assignee ? nameOf(state, t.assignee) : OPEN_LABEL}`,
      }),
    },
    {
      key: 'tasklist', title: 'Task List',
      found: quickSearch(query, items, (t) => ({ job: itemJob(t), texts: [t.title, t.description, reasonText(t)] })),
      item: (t) => ({
        kind: 'task', id: t.id, task: t, title: titleView(state, t), status: statusLabel(t), statusKey: t.status,
        where: `Task List · ${nameOf(state, t.assignee)} · ${itemJob(t)} ${partName(state, itemJob(t))}${t.dueDate ? ` · due ${dateLabel(t.dueDate)}` : ''}`,
      }),
    },
    {
      key: 'history', title: 'History',
      found: quickSearch(query, history, (r) => ({
        job: r.jobNumber, texts: [partName(state, r.jobNumber), r.title, r.mr, r.machine, r.assignee ? nameOf(state, r.assignee) : null, r.doneBy ? nameOf(state, r.doneBy) : null],
      })),
      item: (r) => ({
        kind: 'history', id: r.taskId, record: r, title: titleView(state, r), status: 'Done', statusKey: 'done',
        where: `Finished ${shortDate(r.finishedAt)} · ${r.machine} · ${r.assignee ? doneByText(state, r, r.doneBy) : nameOf(state, r.doneBy)}`,
      }),
    },
  ];
  return groups.filter((g) => g.found.length).map((g) => {
    const hidden = g.found.slice(PER_GROUP).map(({ entry }) => entry);
    const jobs = new Set(hidden.map((e) => (g.key === 'tasklist' ? itemJob(e) : e.jobNumber)));
    return {
      key: g.key, title: g.title, items: g.found.slice(0, PER_GROUP).map(({ entry }) => g.item(entry)), more: hidden.length,
      // When every hidden match is on one job, more of the number won't help: say what will.
      moreJob: hidden.length && jobs.size === 1 ? [...jobs][0] : null,
    };
  });
}

/**
 * Open a result: a live card opens the card panel, a History record its read-only panel. The search box keeps what
 * was typed, and when the panel closes the focus comes back to it with the text selected (to look up the next one).
 */
export function openResult(ctx, item) {
  const { ui, draw } = ctx;
  if (ui.search) { ui.search.open = false; ui.search.sel = 0; ui.search.reselect = true; }
  if (item.kind === 'history') { ui.card = null; ui.histCard = item.record; } else { ui.histCard = null; ui.card = { id: item.id }; }
  draw();
}

/**
 * After render: keep the results on screen. They open where the page's style puts them (under the box); on a
 * narrow window (a 1024 px tablet, where the header wraps) they are moved sideways just enough to stay inside it,
 * and they are never wider than the window less 16 px each side.
 */
export function placeSearchResults(root, win = window) {
  const panel = root.querySelector('[data-search-results]');
  if (!panel) return;
  panel.style.left = ''; panel.style.right = '';
  panel.style.width = `${Math.min(560, win.innerWidth - 32)}px`;
  const r = panel.getBoundingClientRect();
  const shift = r.left < 16 ? 16 - r.left : r.right > win.innerWidth - 16 ? win.innerWidth - 16 - r.right : 0;
  if (!shift) return;
  const box = panel.parentElement.getBoundingClientRect();
  panel.style.left = `${r.left - box.left + shift}px`;
  panel.style.right = 'auto';
}

export function closeSearch(ui) {
  if (!ui.search) return;
  ui.search.open = false; ui.search.q = ''; ui.search.sel = 0;
}

/** The search box and, while something is typed, its results under it. */
export function searchBox(ctx, { placeholder = 'Search job, part, person…' } = {}) {
  const { app, ui, draw } = ctx;
  const s = (ui.search ||= { q: '', open: false, sel: 0 });
  const groups = s.open && s.q.trim() ? searchGroups(app.state, s.q) : null;
  const flat = groups ? groups.flatMap((g) => g.items) : [];
  if (s.sel >= flat.length) s.sel = Math.max(0, flat.length - 1);
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!s.open && s.q.trim()) { s.open = true; draw(); return; } // the results of the last search again
      if (!flat.length) return;
      s.open = true;
      s.sel = (s.sel + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length;
      draw();
      const sel = document.querySelector('[data-result][aria-selected="true"]');
      if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flat[s.sel]) openResult(ctx, flat[s.sel]);
    }
  };
  let n = -1;
  return html`<div class="qs" data-quick-search @focusout=${(e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    if (s.open) { s.open = false; draw(); }
  }}>
    <span class="qs-icon">${searchIcon}</span>
    <input type="search" name="quickSearch" autocomplete="off" spellcheck="false" aria-label="Search the board, Task List and History"
      placeholder=${placeholder} role="combobox" aria-autocomplete="list" aria-expanded=${groups ? 'true' : 'false'} aria-controls="qs-results"
      .value=${live(s.q)}
      @input=${(e) => { s.q = e.target.value; s.open = true; s.sel = 0; draw(); }}
      @focus=${(e) => {
        // Back from a result's panel: the last search is selected, and the results open again on typing or an arrow key.
        if (s.reselect) { s.reselect = false; e.target.select(); return; }
        if (!s.open) { s.open = true; draw(); }
      }}
      @keydown=${onKey}>
    <kbd class="qs-key" title="Press Ctrl+K or / to search">Ctrl&nbsp;K</kbd>
    ${groups ? html`<div class="qs-results" id="qs-results" role="listbox" aria-label="Search results" data-search-results>
      ${groups.length ? groups.map((g) => html`<div class="qs-group" data-result-group=${g.key}>
        <div class="label">${g.title}</div>
        ${g.items.map((it) => {
          n += 1;
          const i = n;
          return html`<button type="button" class="qs-row" role="option" tabindex="-1" aria-selected=${i === s.sel ? 'true' : 'false'}
            data-result=${it.id} data-result-kind=${it.kind}
            @mousedown=${(e) => e.preventDefault()} @mousemove=${() => { if (s.sel !== i) { s.sel = i; draw(); } }}
            @click=${() => openResult(ctx, it)}>
            <span class="qs-title"><strong>${it.title}</strong>${it.statusKey === 'waiting' ? html`<span class="sr-only">${it.status}</span>` : html`<span class="chip ${it.statusKey}">${it.status}</span>`}${riskChip(it.risk)}</span>
            <span class="qs-where">${it.where}</span></button>`;
        })}
        ${g.more ? html`<div class="qs-more" data-more-hint>${g.moreJob
          ? `and ${g.more} more for job ${g.moreJob} — add a person or machine after the number to narrow it down, e.g. “${g.moreJob} cmm”`
          : `and ${g.more} more — type more of the name or number to narrow it down`}</div>` : nothing}
      </div>`) : html`<p class="empty" data-search-empty>Nothing found for “${s.q.trim()}”.</p>`}
    </div>` : nothing}
  </div>`;
}
