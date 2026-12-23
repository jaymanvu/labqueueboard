// The "Today" line on each machine's waiting list (1.12.0): the team drags it to where they expect to get today. It only
// shows on the board and the TV; nothing is worked out from it. Mouse: press and move. Finger: the same, at once (the
// line itself doesn't scroll the page). Keyboard: focus it, then ↑ / ↓. Esc cancels a drag. Dropping it back where it
// was still marks it as set now ("we looked, it's right").
import { html, nothing } from 'lit-html';
import { fmtClock, fmtDay } from '../core/format.js';
import { nameOf } from './shared.js';

const START_PX = 4;
const EDGE_PX = 70;

/** "Today · set 8:12 am", or "Today · last set Tue 1 Dec" when nobody has touched it since. */
export function lineWords(line, now) {
  const d = new Date(line.at);
  return d.toDateString() === now.toDateString() ? `Today · set ${fmtClock(d)}` : `Today · last set ${fmtDay(d, { weekday: true })}`;
}

/** How many of the cards (their middles, top to bottom) are above y. */
export const cardsAbove = (mids, y) => mids.filter((m) => m < y).length;

export function todayLine(ctx, { machine, line, n, ids, can }, now) {
  const { app, run, ui } = ctx;
  const old = line && new Date(line.at).toDateString() !== now.toDateString();
  const words = line ? lineWords(line, now) : 'Drag down to mark today’s work';
  const set = (k) => app.setTodayLine(machine, k);
  const onKey = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const k = Math.max(0, Math.min(ids.length, n + (e.key === 'ArrowUp' ? -1 : 1)));
    if (k === n) return;
    run(set(k));
    setTimeout(() => { const el = document.querySelector(`[data-today-line="${machine}"]`); if (el) el.focus(); }, 0);
  };
  return html`<div class="today-line ${line ? '' : 'unset'} ${old ? 'old' : ''} ${can ? 'can' : ''}" data-today-line=${machine} data-line-at=${n}
      role=${can ? 'slider' : 'separator'} tabindex=${can ? '0' : nothing} aria-label=${`${machine}: today’s line`} aria-orientation=${can ? 'vertical' : nothing}
      aria-valuemin=${can ? '0' : nothing} aria-valuemax=${can ? String(ids.length) : nothing} aria-valuenow=${can ? String(n) : nothing}
      aria-valuetext=${can ? (line ? `${n} of ${ids.length} waiting jobs planned for today` : 'Not set') : nothing}
      title=${line ? `Set ${fmtDay(new Date(line.at), { weekday: true })}, ${fmtClock(new Date(line.at))}${line.by ? ` by ${nameOf(app.state, line.by)}` : ''}.${can ? ' Drag it to where today ends.' : ''}` : 'Drag it to where today ends'}
      @keydown=${can ? onKey : nothing} @pointerdown=${can ? (e) => startDrag(e, { ui, draw: ctx.draw, commit: (k) => run(set(k)) }) : nothing}>
    <i aria-hidden="true"></i><b>${words}</b></div>`;
}

function startDrag(e, { ui, draw, commit }) {
  if (e.button !== 0 || !e.isPrimary || ui.calDragging) return;
  const el = e.currentTarget;
  const col = el.closest('[data-col]');
  const y0 = e.clientY + window.scrollY;
  let y = e.clientY;
  let on = false;
  let raf = 0;
  let speed = 0;
  let rows = [];
  let from = 0;
  let k = 0;
  const h = el.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).marginTop) || 0) + (parseFloat(getComputedStyle(el).marginBottom) || 0);
  let mid = 0;

  const begin = () => {
    on = true;
    ui.calDragging = true; // nothing is redrawn while it moves (main.js draw)
    const r = el.getBoundingClientRect();
    mid = r.top + window.scrollY + r.height / 2;
    rows = [...col.querySelectorAll('article.row[data-status="waiting"]')].map((c) => { const b = c.getBoundingClientRect(); return { el: c, mid: b.top + window.scrollY + b.height / 2 }; });
    from = cardsAbove(rows.map((x) => x.mid), mid);
    for (const x of rows) x.el.classList.add('drag-shift');
    el.classList.add('dragging');
    document.body.classList.add('is-dragging');
  };
  const update = () => {
    const dy = y + window.scrollY - y0;
    const last = rows[rows.length - 1];
    const max = last ? last.mid + last.el.offsetHeight / 2 - mid : 0;
    const min = rows.length ? rows[0].mid - rows[0].el.offsetHeight / 2 - mid : 0;
    const shown = Math.max(Math.min(min, 0), Math.min(Math.max(max, 0), dy));
    el.style.transform = `translateY(${shown}px)`;
    k = cardsAbove(rows.map((x) => x.mid), mid + shown);
    rows.forEach((x, i) => { x.el.style.transform = i >= from && i < k ? `translateY(${-h}px)` : i < from && i >= k ? `translateY(${h}px)` : ''; });
    speed = y < EDGE_PX ? -Math.ceil((EDGE_PX - y) / 6) : y > window.innerHeight - EDGE_PX ? Math.ceil((y - (window.innerHeight - EDGE_PX)) / 6) : 0;
    if (speed && !raf) {
      const step = () => { if (!on || !speed) { raf = 0; return; } window.scrollBy(0, speed); update(); raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }
  };
  const end = (save) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', key, true);
    if (!on) return;
    on = false;
    cancelAnimationFrame(raf);
    for (const x of rows) { x.el.classList.remove('drag-shift'); x.el.style.transform = ''; }
    el.style.transform = '';
    el.classList.remove('dragging');
    document.body.classList.remove('is-dragging');
    ui.calDragging = false;
    if (save) commit(k);
    draw();
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    y = ev.clientY;
    if (!on) { if (Math.abs(y + window.scrollY - y0) < START_PX) return; begin(); }
    ev.preventDefault();
    update();
  };
  const up = (ev) => { if (ev.pointerId === e.pointerId) end(true); };
  const cancel = () => end(false);
  const key = (ev) => { if (ev.key === 'Escape' && on) { ev.preventDefault(); ev.stopPropagation(); end(false); } };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', key, true);
}
