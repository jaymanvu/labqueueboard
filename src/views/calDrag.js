// Calendar View (1.8.0): drag a waiting bar (or its label) left or right to change its place in its machine's line.
// Mouse: press and move. Touch: press and hold, then move (a quick swipe still scrolls). A line shows where it will
// land; the same rules as the board: running and paused jobs stay where they are, and urgent jobs stay first. Esc
// cancels. Nothing is redrawn while a bar is dragged (ui.calDragging).
import { isDone, orderQueue } from '../core/tasks.js';
import { canRunQueue } from '../core/cards.js';
import { liveTasks, ordinal } from './shared.js';

const START_PX = 6;
const HOLD_MS = 280;
const SLOP_PX = 8;
const EDGE_PX = 50;

/** True when this person may drag this task on the timeline. */
export function canDragBar(app, t) {
  return Boolean(t) && t.status === 'waiting' && canRunQueue({ role: app.role, me: app.state.me.userId }) && !isDone(t, app.state.completions).done;
}

/**
 * Where a bar lands. bars: the bars on show in the lane as {id, mid}, left to right; queue: the machine's whole line in
 * order; x: the pointer. Returns the task it goes just before (null = the end), kept among waiting tasks of its urgency.
 */
export function landingInLane(task, queue, bars, x) {
  const rest = queue.filter((t) => t.id !== task.id);
  const same = rest.filter((t) => t.status === 'waiting' && Boolean(t.urgent) === Boolean(task.urgent));
  const mids = new Map(bars.map((b) => [b.id, b.mid]));
  const shown = same.filter((t) => mids.has(t.id));
  const next = shown.find((t) => x < mids.get(t.id));
  if (next) return next.id;
  // After the last one on show: just before whatever follows it in the line (which may not be on show).
  const last = shown.length ? shown[shown.length - 1] : null;
  if (last) { const i = rest.indexOf(last); return rest[i + 1] ? rest[i + 1].id : null; }
  const after = rest.find((t) => t.status === 'waiting' && Boolean(task.urgent) && !t.urgent);
  return same.length ? same[0].id : after ? after.id : null;
}

/** The bar nearest a screen x in a lane, within 24 px (a finger is wider than a 4 px job), or null. */
export function nearestBar(lane, clientX) {
  let best = null;
  let bestD = 25;
  for (const el of lane.querySelectorAll('[data-block]')) {
    const r = el.getBoundingClientRect();
    const d = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
    if (d < bestD) { bestD = d; best = el; }
  }
  return best;
}

export const barPointerDown = (ctx) => (e) => {
  const { app, ui } = ctx;
  const under = e.target.closest('[data-lane]');
  const bar = e.target.closest('[data-block], [data-callout]') || (e.pointerType === 'touch' && under && !e.target.closest('button') ? nearestBar(under, e.clientX) : null);
  if (!bar || e.button !== 0 || !e.isPrimary || ui.calDragging) return;
  const id = bar.getAttribute('data-block') || bar.getAttribute('data-callout');
  const task = app.state.tasks.find((t) => t.id === id);
  if (!canDragBar(app, task)) return;
  const lane = bar.closest('[data-lane]');
  const scroll = bar.closest('[data-cal-scroll]');
  const touch = e.pointerType === 'touch';
  const x0 = e.clientX;
  const y0 = e.clientY;
  let at = { x: x0, y: y0 };
  let drag = null;
  let timer = null;

  function begin() {
    clearTimeout(timer);
    const queue = orderQueue(liveTasks(app.state), task.machine);
    const r = bar.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'cal-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    const line = document.createElement('div');
    line.className = 'cal-drop-line';
    line.setAttribute('data-cal-drop-line', '');
    document.body.append(ghost, line);
    const mine = [...lane.querySelectorAll('[data-block], [data-callout]')].filter((el) => (el.getAttribute('data-block') || el.getAttribute('data-callout')) === id);
    for (const el of mine) el.classList.add('cal-lifted');
    document.body.classList.add('is-dragging');
    drag = { queue, ghost, line, mine, beforeId: undefined, raf: 0, h: r.height };
    ui.calDragging = true;
    if (touch && navigator.vibrate) navigator.vibrate(8);
    update();
  }

  function update() {
    const bars = new Map();
    for (const el of lane.querySelectorAll('[data-block]')) {
      const key = el.getAttribute('data-block');
      const r = el.getBoundingClientRect();
      const b = bars.get(key);
      if (b) b.right = Math.max(b.right, r.right); else bars.set(key, { id: key, left: r.left, right: r.right });
    }
    const list = [...bars.values()].map((b) => ({ ...b, mid: (b.left + b.right) / 2 }));
    const view = scroll.getBoundingClientRect();
    const lr = lane.getBoundingClientRect();
    // Taken well above or below its lane: put back where it was.
    const inLane = at.y > lr.top - 40 && at.y < lr.bottom + 40;
    drag.beforeId = inLane ? landingInLane(task, drag.queue, list, at.x) : undefined;
    const rest = drag.queue.filter((t) => t.id !== id);
    const pos = drag.beforeId ? rest.findIndex((t) => t.id === drag.beforeId) : rest.length;
    // The line: at the start of the bar it goes before, or the end of the one it goes after.
    const prev = rest.slice(0, pos).reverse().find((t) => bars.has(t.id));
    const next = drag.beforeId && bars.get(drag.beforeId);
    const x = next && next.id !== id ? next.left : prev ? bars.get(prev.id).right : bars.get(id) ? bars.get(id).left : at.x;
    const seen = inLane && x >= view.left - 2 && x <= view.right + 2;
    drag.line.style.cssText = `left:${x - 2}px;top:${lr.top + 2}px;height:${Math.min(lr.height, drag.h + 40) - 4}px;display:${seen ? 'block' : 'none'}`;
    const waitingBefore = rest.slice(0, pos).filter((t) => t.status === 'waiting').length;
    drag.ghost.textContent = `${task.jobNumber} · ${inLane ? `${ordinal(waitingBefore + 1)} in line` : 'back where it was'}`;
    drag.ghost.style.transform = `translate(${at.x + 12}px, ${at.y - 34}px)`;
    const speed = at.x < view.left + EDGE_PX ? -Math.ceil((view.left + EDGE_PX - at.x) / 5) : at.x > view.right - EDGE_PX ? Math.ceil((at.x - view.right + EDGE_PX) / 5) : 0;
    cancelAnimationFrame(drag.raf);
    if (speed && inLane) {
      drag.raf = requestAnimationFrame(() => {
        if (!drag) return;
        const was = scroll.scrollLeft;
        scroll.scrollLeft += Math.max(-24, Math.min(24, speed));
        if (scroll.scrollLeft !== was) update();
      });
    }
  }

  function stop(commit) {
    clearTimeout(timer);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('pointerdown', second, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', cancel);
    document.removeEventListener('touchmove', hold);
    window.removeEventListener('contextmenu', menu, true);
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    d.ghost.remove(); d.line.remove();
    for (const el of d.mine) el.classList.remove('cal-lifted');
    document.body.classList.remove('is-dragging');
    ui.calDragging = false;
    // The click that follows a drag doesn't open the card.
    const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    // Only the click that ends the drag is ignored: a new press is meant, however soon it comes.
    const stop = () => { window.removeEventListener('click', swallow, true); window.removeEventListener('pointerdown', stop, true); };
    window.addEventListener('click', swallow, true);
    window.addEventListener('pointerdown', stop, true);
    setTimeout(stop, 80);
    ctx.draw();
    if (commit && d.beforeId !== undefined) ctx.run(app.moveTo(id, d.beforeId));
  }
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    at = { x: ev.clientX, y: ev.clientY };
    if (drag) { ev.preventDefault(); update(); return; }
    const dist = Math.hypot(at.x - x0, at.y - y0);
    if (touch ? dist > SLOP_PX : false) stop(false); // a swipe: let it scroll
    else if (!touch && dist > START_PX) begin();
  };
  const up = (ev) => { if (ev.pointerId === e.pointerId) stop(true); };
  const cancel = () => stop(false);
  const second = (ev) => { if (ev.pointerId !== e.pointerId) stop(false); }; // a second finger: a pinch, not a drag
  const key = (ev) => { if (ev.key === 'Escape' && drag) { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
  const hold = (ev) => { if (drag && ev.cancelable) ev.preventDefault(); };
  const menu = (ev) => { if (touch || drag) ev.preventDefault(); };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('pointerdown', second, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', cancel);
  document.addEventListener('touchmove', hold, { passive: false });
  window.addEventListener('contextmenu', menu, true);
  if (touch) timer = setTimeout(begin, HOLD_MS);
};
