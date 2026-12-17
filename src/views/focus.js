// Keyboard focus that survives the screen being redrawn (n3 E1, E2, E9):
//  - a dialog (card panel, Add task, Add item…) takes the focus when it opens ([data-autofocus], else its first field),
//    keeps Tab inside it, and gives the focus back to what opened it when it closes;
//  - an inline confirm ("Delete this task?", role="alertdialog") takes the focus on its first button, and when it goes
//    the focus goes back to the button that asked ([data-return-to] names it);
//  - a control that is moved or redrawn (Move down, Status, Mark complete…) keeps the focus: the same control of the
//    same card (by its task id), or the nearest sensible one when that control is gone or switched off.

/** Elements a card or row is known by, most specific first. */
const SCOPES = ['data-task', 'data-item', 'data-my', 'data-hrow', 'data-change', 'data-comment', 'data-link', 'data-job', 'data-person', 'data-col', 'data-tl-group'];
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const esc = (v) => String(v).replace(/["\\]/g, '\\$&');
const visible = (el) => Boolean(el && el.isConnected && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
const usable = (el) => visible(el) && !el.disabled;

/** The top-most open modal dialog, or null. */
export function topDialog(root) {
  const all = root.querySelectorAll('[role="dialog"][aria-modal="true"]');
  return all.length ? all[all.length - 1] : null;
}

/** A way to find the focused control again after a redraw: its card (or row) and its own data attribute or name. */
function describe(el, root) {
  if (!el || el === document.body || !root.contains(el)) return null;
  const scopes = [];
  for (const a of SCOPES) {
    const s = el.closest(`[${a}]`);
    if (s) scopes.push(`[${a}="${esc(s.getAttribute(a))}"]`);
  }
  let ctrl = null;
  for (const attr of el.attributes) {
    if (attr.name.startsWith('data-') && !SCOPES.includes(attr.name) && !['data-flip', 'data-drag', 'data-drag-kind'].includes(attr.name)) {
      ctrl = attr.value ? `[${attr.name}="${esc(attr.value)}"]` : `[${attr.name}]`;
      break;
    }
  }
  if (!ctrl && el.getAttribute('name')) ctrl = `${el.tagName.toLowerCase()}[name="${esc(el.getAttribute('name'))}"]`;
  const ret = el.closest('[data-return-to]');
  const dialog = el.closest('[role="dialog"]');
  // Where the card was in its column: if it is gone (deleted, finished), the card now in its place gets the focus.
  const card = el.closest('[data-task],[data-item],[data-my]');
  const list = card && card.parentElement ? [...card.parentElement.children].filter((x) => x.matches('[data-task],[data-item],[data-my]')) : [];
  return { el, scopes, ctrl, returnTo: ret ? ret.getAttribute('data-return-to') : null, inDialog: Boolean(dialog), index: card ? list.indexOf(card) : -1 };
}

/** Find a described control again (or the best stand-in). */
function find(d, root) {
  if (!d) return null;
  if (usable(d.el) && root.contains(d.el)) return d.el;
  // A confirm that names its button in full ([data-remove-change="id"]) can be found anywhere on the page.
  if (d.returnTo && d.returnTo.startsWith('[')) { const back = root.querySelector(d.returnTo); if (usable(back)) return back; }
  for (const s of d.scopes) {
    const scope = root.querySelector(s);
    if (!scope) continue;
    const container = /^\[data-(col|tl-group)=/.test(s);
    if (!container && d.ctrl) { const same = scope.querySelector(d.ctrl) || (scope.matches(d.ctrl) ? scope : null); if (usable(same)) return same; }
    if (!container && d.returnTo && !d.returnTo.startsWith('[')) { const back = scope.querySelector(`[${d.returnTo}]`); if (usable(back)) return back; }
    // Move up at the top (or Move down at the bottom) is switched off: the other arrow, else the card's title button.
    if (!container && (d.ctrl === '[data-up]' || d.ctrl === '[data-down]')) { const other = scope.querySelector(d.ctrl === '[data-up]' ? '[data-down]' : '[data-up]'); if (usable(other)) return other; }
    if (!container) { const title = scope.querySelector('[data-open-card], [data-open-history]'); if (usable(title)) return title; continue; }
    // The card itself is gone: the card now in its place in the same column, or the column's heading.
    if (d.index >= 0) {
      const cards = [...scope.querySelectorAll('[data-task],[data-item],[data-my]')];
      const next = cards[Math.min(d.index, cards.length - 1)];
      const btn = next && next.querySelector('[data-open-card]');
      if (usable(btn)) return btn;
    }
    const head = scope.querySelector('h2, h3');
    if (head) { if (!head.hasAttribute('tabindex')) head.setAttribute('tabindex', '-1'); return head; }
  }
  // A confirm inside a dialog with no card around it (the card panel): its button is found in that dialog.
  if (d.returnTo && !d.returnTo.startsWith('[')) {
    const where = d.inDialog ? topDialog(root) : root;
    const back = where && where.querySelector(`[${d.returnTo}]`);
    if (usable(back)) return back;
  }
  return null;
}

const focusOn = (el) => {
  if (!el) return false;
  el.focus({ preventScroll: true });
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  return document.activeElement === el;
};

/**
 * Call before() just before a redraw and after() just after it. Also installs Tab trapping in dialogs and Esc on
 * inline confirms (role="alertdialog": its [data-confirm-cancel] button).
 */
export function createFocusKeeper(root) {
  let dialogKey = null;
  let opener = null; // what had the focus when the open dialog opened
  let confirms = new Set();
  let before = null;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const dlg = topDialog(root);
      if (!dlg) return;
      const items = [...dlg.querySelectorAll(FOCUSABLE)].filter(visible);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const a = document.activeElement;
      if (!dlg.contains(a)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    }
  });
  // Esc on an inline confirm cancels it (before any dialog under it is closed).
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const conf = document.activeElement && document.activeElement.closest && document.activeElement.closest('[role="alertdialog"]');
    const cancel = conf && conf.querySelector('[data-confirm-cancel]');
    if (!cancel) return;
    e.preventDefault(); e.stopImmediatePropagation();
    cancel.click();
  }, { capture: true });
  return {
    before() { before = describe(document.activeElement, root); },
    after() {
      const dlg = topDialog(root);
      const key = dlg ? (dlg.getAttribute('data-dialog') || dlg.getAttribute('aria-labelledby') || 'dialog') : null;
      const lost = !document.activeElement || document.activeElement === document.body || !root.contains(document.activeElement) || document.activeElement.disabled;
      if (key !== dialogKey) {
        if (dlg) {
          if (!dialogKey) opener = before && !before.inDialog ? before : opener;
          if (!dlg.contains(document.activeElement)) {
            const auto = dlg.querySelector('[data-autofocus]');
            const field = auto || [...dlg.querySelectorAll('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])')].find(visible)
              || [...dlg.querySelectorAll(FOCUSABLE)].find(visible);
            if (field && field.tagName && /^H[1-6]$/.test(field.tagName) && !field.hasAttribute('tabindex')) field.setAttribute('tabindex', '-1');
            focusOn(field);
          }
        } else if (opener) {
          if (lost) focusOn(find(opener, root));
          opener = null;
        }
        dialogKey = key;
        before = null;
      }
      // Inline confirms that have just appeared take the focus on their first button.
      const now = new Set();
      for (const c of root.querySelectorAll('[role="alertdialog"]')) {
        const id = c.getAttribute('data-confirm-id') || c.textContent.slice(0, 60);
        now.add(id);
        if (!confirms.has(id) && !c.contains(document.activeElement)) { focusOn(c.querySelector('button')); return void (confirms = now); }
      }
      confirms = now;
      // The focused control was moved or redrawn: put the focus back on it (or its stand-in).
      // A control switched off in this redraw (Move up at the top) still reports the focus until the browser drops it.
      const a = document.activeElement;
      const lostNow = !a || a === document.body || !root.contains(a) || a.disabled || !a.isConnected;
      if (before && lostNow) focusOn(find(before, root));
      before = null;
    },
  };
}
