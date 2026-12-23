// Drag and drop for queue cards, with the mouse or a finger (pointer events, so it works on touch
// screens too). Cards carry data-drag=<task id> and data-drag-kind; the columns they can land in carry
// data-drop=<key> and data-drop-kind. A card only lands in a column of its own kind, and, when it has
// data-drag-to="key|key", only in those columns (the others are dimmed while it is dragged).
//
// Mouse: press on the card (not on a button or menu) and move. Touch: press and hold for a moment, then
// move; a quick swipe still scrolls the page. While dragging, a copy follows the pointer and the other
// cards slide apart to open a gap where it will land. Esc cancels.
//
// The gap only opens where the card can really land: queues keep In progress, Paused, then Waiting
// (urgent above the rest), so a card is placed among the cards of its own kind (data-status and
// data-urgent on each card), never above an urgent card it can't pass.

const MOUSE_START_PX = 6;
const TOUCH_HOLD_MS = 280;
const TOUCH_SLOP_PX = 8;
const EDGE_PX = 70;
const NEAR_ZONE_PX = 90;
// Press here and a drag can't start (the title opens the card, so it may start a drag; the click after a drag is dropped).
const NO_DRAG = 'button:not(.card-open), select, input, textarea, a, label, [contenteditable], [data-menu]';

// Where a card sits in a queue's shown order: In progress, Paused, Waiting urgent, Waiting.
const ORDER = { in_progress: 0, paused: 1 };
export function orderOf(el) {
  const status = el.getAttribute('data-status');
  if (status in ORDER) return ORDER[status];
  return el.getAttribute('data-urgent') === 'true' ? 2 : 3;
}

/**
 * The card the dragged one will land just above (null = the end), kept inside the dragged card's own
 * group: a waiting card goes among the waiting cards of the same urgency; a running or paused card
 * stays where it is in its own column and goes to the end of its group in another column.
 * cards: the column's cards in shown order, without the dragged one.
 */
export function landingBefore(d, isHome, cards, py) {
  const mine = cards.filter((k) => k.order === d.order);
  const afterGroup = cards.find((k) => k.order > d.order) || null;
  if (!d.waiting) return isHome ? cards.find((k) => k.id === d.nextId) || null : afterGroup;
  return mine.find((k) => py < k.mid) || afterGroup;
}

export function installDragDrop(root, { onDrop, onEnd }) {
  let pending = null;
  let drag = null;
  let swallowClick = false;

  const kidsOf = (zone, sy) => [...zone.children].map((el) => {
    const r = el.getBoundingClientRect();
    const id = el.hasAttribute('data-drag') ? el.getAttribute('data-drag') : null;
    return { el, top: r.top + sy, mid: r.top + sy + r.height / 2, id, order: id ? orderOf(el) : null, line: el.hasAttribute('data-today-line') };
  });

  function begin(x, y) {
    const { card, id, kind, touch } = pending;
    clearTimeout(pending.timer);
    pending = null;
    const zones = [...root.querySelectorAll('[data-drop]')].filter((z) => z.getAttribute('data-drop-kind') === kind);
    const home = card.closest('[data-drop]');
    if (!zones.length || !home) return;
    const sx = window.scrollX;
    const sy = window.scrollY;
    const rect = card.getBoundingClientRect();
    const zoneStyle = getComputedStyle(home);
    const cardStyle = getComputedStyle(card);
    const spacing = (parseFloat(zoneStyle.rowGap) || 0) + (parseFloat(cardStyle.marginTop) || 0) + (parseFloat(cardStyle.marginBottom) || 0);
    const ghost = card.cloneNode(true);
    ghost.removeAttribute('data-drag');
    ghost.removeAttribute('data-flip');
    ghost.classList.add('drag-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, margin: '0' });
    document.body.appendChild(ghost);
    card.classList.add('drag-source');
    document.body.classList.add('is-dragging');
    const allowed = card.hasAttribute('data-drag-to') ? card.getAttribute('data-drag-to').split('|') : null;
    const info = zones.map((z) => {
      const r = z.getBoundingClientRect();
      const key = z.getAttribute('data-drop');
      const blocked = Boolean(allowed) && z !== home && !allowed.includes(key);
      if (blocked) z.classList.add('no-drop');
      return { z, key, blocked, left: r.left + sx, right: r.right + sx, top: r.top + sy, bottom: r.bottom + sy, pad: z.style.paddingBottom, kids: kidsOf(z, sy) };
    });
    const homeInfo = info.find((zi) => zi.z === home);
    const homeCards = homeInfo.kids.filter((k) => k.id);
    const at = homeCards.findIndex((k) => k.id === id);
    drag = {
      id, kind, card, ghost, info, homeInfo, x, y, touch, order: orderOf(card), waiting: card.getAttribute('data-status') === 'waiting',
      from: homeInfo.key,
      nextId: homeCards[at + 1] ? homeCards[at + 1].id : null,
      offX: x - rect.left, offY: y - rect.top, startLeft: rect.left, startTop: rect.top,
      gap: rect.height + spacing, target: null, scroll: 0, raf: 0,
    };
    for (const zi of info) for (const k of zi.kids) if (k.el !== card) k.el.classList.add('drag-shift');
    if (touch && navigator.vibrate) navigator.vibrate(8);
    update(x, y);
  }

  // The column under the pointer, by where the columns were when the drag began. A column that is the
  // drop target grows by one card (the gap), which pushes the columns below it down; its extra space only
  // counts while it is already the target and the pointer is over no other column, or a card dragged
  // over a column in the first row would keep landing there instead of in the column under the pointer.
  function zoneAt(px, py) {
    const inside = (zi, extra) => px >= zi.left && px <= zi.right && py >= zi.top && py <= zi.bottom + extra;
    const under = drag.info.find((zi) => inside(zi, 0));
    if (under) return under;
    const current = drag.target && drag.info.find((zi) => zi.key === drag.target.key);
    if (current && inside(current, drag.gap)) return current;
    let best = null;
    let bestD = Infinity;
    for (const zi of drag.info) {
      const dx = px < zi.left ? zi.left - px : px > zi.right ? px - zi.right : 0;
      const dy = py < zi.top ? zi.top - py : py > zi.bottom + drag.gap ? py - zi.bottom - drag.gap : 0;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = zi; }
    }
    return bestD <= NEAR_ZONE_PX ? best : null;
  }

  function update(x, y) {
    const d = drag;
    d.x = x; d.y = y;
    d.ghost.style.transform = `translate(${x - d.offX - d.startLeft}px, ${y - d.offY - d.startTop}px) rotate(.6deg)`;
    const px = x + window.scrollX;
    const py = y + window.scrollY;
    const over = zoneAt(px, py);
    const zi = over && !over.blocked ? over : null;
    let insertAt = -1;
    let beforeId = null;
    let lineSide = null;
    if (zi) {
      const cards = zi.kids.filter((k) => k.id && k.el !== d.card);
      const before = landingBefore(d, zi === d.homeInfo, cards, py);
      beforeId = before ? before.id : null;
      if (before) insertAt = zi.kids.indexOf(before);
      // After the last card: everything that follows it (Done list, "Nothing here") moves down.
      // No cards: everything after the column heading (its first child) moves down.
      else insertAt = cards.length ? zi.kids.indexOf(cards[cards.length - 1]) + 1 : 1;
      // Right at the machine's Today line (1.12.0): it lands on the side of the line the pointer is on.
      const line = d.waiting ? zi.kids.findIndex((k) => k.line) : -1;
      if (line >= 0) {
        const between = zi.kids.slice(Math.min(line + 1, insertAt), Math.max(line, insertAt));
        if (between.every((k) => k.el === d.card)) {
          lineSide = py < zi.kids[line].mid ? 'above' : 'below';
          insertAt = lineSide === 'above' ? line : line + 1;
        }
      }
    }
    d.target = zi ? { key: zi.key, beforeId, lineSide } : null;
    const src = d.homeInfo.kids.findIndex((k) => k.el === d.card);
    for (const z of d.info) {
      const isTarget = z === zi;
      const isHome = z === d.homeInfo;
      z.kids.forEach((k, i) => {
        if (k.el === d.card) return;
        let shift = 0;
        if (isTarget && isHome) {
          if ((k.id || k.line) && i < src && i >= insertAt) shift = d.gap;
          else if ((k.id || k.line) && i > src && i < insertAt) shift = -d.gap;
        } else if (isTarget) {
          if (i >= insertAt) shift = d.gap;
        } else if (isHome && i > src) shift = -d.gap;
        k.el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
      z.z.style.paddingBottom = isTarget && !isHome ? `calc(${getComputedStyle(z.z).paddingTop} + ${d.gap}px)` : z.pad;
    }
    // Scroll the page when the pointer is near the top or bottom edge.
    const speed = y < EDGE_PX ? -Math.ceil((EDGE_PX - y) / 6) : y > window.innerHeight - EDGE_PX ? Math.ceil((y - (window.innerHeight - EDGE_PX)) / 6) : 0;
    d.scroll = speed;
    if (speed && !d.raf) {
      const step = () => {
        if (!drag || !drag.scroll) { if (drag) drag.raf = 0; return; }
        window.scrollBy(0, drag.scroll);
        update(drag.x, drag.y);
        drag.raf = requestAnimationFrame(step);
      };
      d.raf = requestAnimationFrame(step);
    }
  }

  function finish(commit) {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    const rect = d.ghost.getBoundingClientRect();
    for (const z of d.info) {
      z.z.style.paddingBottom = z.pad;
      z.z.classList.remove('no-drop');
      for (const k of z.kids) { k.el.style.transition = 'none'; k.el.style.transform = ''; k.el.classList.remove('drag-shift'); }
    }
    root.getBoundingClientRect();
    for (const z of d.info) for (const k of z.kids) k.el.style.transition = '';
    d.ghost.remove();
    d.card.classList.remove('drag-source');
    document.body.classList.remove('is-dragging');
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 80);
    const t = d.target;
    const lineAt = d.homeInfo.kids.findIndex((k) => k.line);
    const wasSide = d.homeInfo.kids.findIndex((k) => k.el === d.card) < lineAt ? 'above' : 'below';
    const moved = t && (t.key !== d.from || (t.beforeId !== d.nextId && t.beforeId !== d.id) || (t.lineSide && t.lineSide !== wasSide));
    if (commit && moved) onDrop({ id: d.id, kind: d.kind, from: d.from, to: t.key, beforeId: t.beforeId, lineSide: t.lineSide, rect });
    else onEnd({ id: d.id, rect });
  }

  function cancelPending() { if (pending) { clearTimeout(pending.timer); pending = null; } }

  root.addEventListener('pointerdown', (e) => {
    if (drag || pending || e.button !== 0 || !e.isPrimary) return;
    const card = e.target.closest('[data-drag]');
    if (!card || !root.contains(card) || e.target.closest(NO_DRAG)) return;
    const touch = e.pointerType === 'touch';
    pending = { card, id: card.getAttribute('data-drag'), kind: card.getAttribute('data-drag-kind'), x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pointerId: e.pointerId, touch };
    if (touch) {
      card.classList.add('drag-hold');
      pending.timer = setTimeout(() => { card.classList.remove('drag-hold'); if (pending) begin(pending.x, pending.y); }, TOUCH_HOLD_MS);
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (pending && e.pointerId === pending.pointerId) {
      pending.x = e.clientX; pending.y = e.clientY;
      const dist = Math.hypot(e.clientX - pending.x0, e.clientY - pending.y0);
      if (pending.touch) { if (dist > TOUCH_SLOP_PX) { pending.card.classList.remove('drag-hold'); cancelPending(); } } // a swipe: let it scroll
      else if (dist > MOUSE_START_PX) { e.preventDefault(); begin(e.clientX, e.clientY); }
      return;
    }
    if (drag) { e.preventDefault(); update(e.clientX, e.clientY); }
  }, { passive: false });
  window.addEventListener('pointerup', () => { if (pending) { pending.card.classList.remove('drag-hold'); cancelPending(); } if (drag) finish(true); });
  window.addEventListener('pointercancel', () => { if (pending) { pending.card.classList.remove('drag-hold'); cancelPending(); } if (drag) finish(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) finish(false); });
  window.addEventListener('blur', () => { if (drag) finish(false); });
  document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (pending || drag) e.preventDefault(); });
  // Only the click that ends the drag is ignored: a new press is meant, however soon it comes.
  window.addEventListener('pointerdown', () => { swallowClick = false; }, true);
  window.addEventListener('click', (e) => { if (swallowClick) { e.preventDefault(); e.stopPropagation(); swallowClick = false; } }, true);
  root.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest('[data-drag]')) e.preventDefault(); });

  return { get active() { return Boolean(drag); }, cancel: () => finish(false) };
}
