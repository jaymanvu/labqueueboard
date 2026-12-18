// Small pop-up menus ("⋯" on a card or a column, the "<name> ▾" menu in the header).
//  - One menu is open at a time: ui.menu = {id, page}. A menu can have pages (Assign to… → the list of people).
//  - The trigger is a button with aria-haspopup / aria-expanded; the menu is drawn next to it, inside the same card
//    or column, so the card's data-* attributes still scope its items (tests and the focus keeper find them there).
//  - Keyboard: opening puts the focus on the first item; ↑ / ↓ / Home / End move; Esc closes and gives the focus back
//    to the trigger; Tab closes. A click outside closes it. Items that only move a card (Move up / Move down) keep the
//    menu open, so they can be pressed again; everything else closes it.
import { html, nothing } from 'lit-html';
import { unsafeStatic, html as staticHtml } from 'lit-html/static.js';

const ITEM = '[role="menuitem"]:not([disabled]),[role="menuitemradio"]:not([disabled]),[role="menuitemcheckbox"]:not([disabled])';
const esc = (v) => String(v).replace(/["\\]/g, '\\$&');

export const isOpen = (ui, id) => Boolean(ui.menu && ui.menu.id === id);
export const menuPage = (ui, id) => (isOpen(ui, id) ? ui.menu.page || 'main' : null);

/** Focus the first item of the open menu (after a redraw). */
export function focusMenu(root, id, which = 'first') {
  const m = root.querySelector(`[data-menu="${esc(id)}"]`);
  if (!m) return;
  const items = [...m.querySelectorAll(ITEM)];
  const el = which === 'last' ? items[items.length - 1] : items[0];
  if (el) el.focus({ preventScroll: true });
}

/** Close the open menu; back: put the focus back on its trigger. */
export function closeMenu(ctx, { back = false, draw = true } = {}) {
  const { ui } = ctx;
  const id = ui.menu && ui.menu.id;
  ui.menu = null;
  if (draw) ctx.draw();
  if (back && id) {
    const t = document.querySelector(`[data-menu-trigger="${esc(id)}"]`);
    if (t) t.focus({ preventScroll: true });
  }
}

export function openMenu(ctx, id, page = 'main', which = 'first') {
  ctx.ui.menu = { id, page };
  ctx.draw();
  focusMenu(document, id, which);
}

/** Go to another page of the open menu (Assign to… → people), with the focus on its first item. */
export function menuGo(ctx, page) {
  if (!ctx.ui.menu) return;
  const id = ctx.ui.menu.id;
  ctx.ui.menu = { id, page };
  ctx.draw();
  focusMenu(document, id);
}

/**
 * The trigger button. attrs: one extra data attribute for it (e.g. 'data-card-menu'), set to `value` ('' = no value).
 * label: its accessible name. content: what it shows.
 */
export function menuTrigger(ctx, id, { label, content, cls = 'kebab', attr = 'data-menu-btn', value = '', title = null, disabled = false } = {}) {
  const open = isOpen(ctx.ui, id);
  const toggle = (e) => {
    e.stopPropagation();
    if (open) closeMenu(ctx);
    else openMenu(ctx, id);
  };
  const keydown = (e) => {
    // Alt+↑ / Alt+↓ moves the card the button belongs to (the card handles it); a plain arrow opens the menu.
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation();
      openMenu(ctx, id, 'main', e.key === 'ArrowUp' ? 'last' : 'first');
    }
  };
  const a = unsafeStatic(safeAttr(attr));
  return staticHtml`<button class="${cls}${open ? ' on' : ''}" ${a}=${value} data-menu-trigger=${id} aria-haspopup="menu" aria-expanded=${open ? 'true' : 'false'}
    aria-label=${label} title=${title || label} ?disabled=${disabled} @click=${toggle} @keydown=${keydown}>${content}</button>`;
}

const safeAttr = (a) => (String(a || '').replace(/[^a-z0-9-]/gi, '') || 'data-menu-item');

/**
 * The menu itself. items: an array of
 *   {label, attr?, value?, icon?, sub?, danger?, disabled?, keepOpen?, onSelect, checked?, aria?} | 'sep' | {heading} | {info}
 * extra: anything drawn under the items (an inline confirm).
 */
export function menuList(ctx, id, items, { cls = '', label = 'Menu', extra = nothing, align = 'right' } = {}) {
  if (!isOpen(ctx.ui, id)) return nothing;
  const keydown = (e) => {
    const list = [...e.currentTarget.querySelectorAll(ITEM)];
    const i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!list.length) return;
      const n = e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      list[n].focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (list.length) list[e.key === 'Home' ? 0 : list.length - 1].focus();
    } else if (e.key === 'Tab') {
      closeMenu(ctx);
    }
  };
  return html`<div class="menu ${cls} ${align}" data-menu=${id} @keydown=${keydown} @click=${(e) => e.stopPropagation()}>
    <div role="menu" aria-label=${label}>
      ${items.map((it) => {
        if (!it) return nothing;
        if (it === 'sep') return html`<div class="sep" role="separator"></div>`;
        if (it.heading) return html`<div class="lbl" role="presentation">${it.heading}</div>`;
        if (it.info) return html`<div class="info" role="presentation" ?data-backup=${it.backup} data-backup-status=${it.backup ? '' : nothing}>${it.icon || nothing}<span>${it.info}</span></div>`;
        const select = (e) => {
          e.stopPropagation();
          if (it.disabled) return;
          const closes = !it.keepOpen && !it.page;
          if (closes) ctx.ui.menu = null;
          it.onSelect(e);
          // Whatever the item opened or changed shows at once (pass 2, #1: Start… and Open details waited for the next redraw).
          if (closes) ctx.draw();
        };
        const role = it.checked === undefined ? 'menuitem' : 'menuitemradio';
        const a = unsafeStatic(safeAttr(it.attr));
        return staticHtml`<button class="mi ${it.danger ? 'danger' : ''}" ${a}=${it.value ?? ''} role=${role} aria-checked=${it.checked === undefined ? nothing : it.checked ? 'true' : 'false'}
            aria-label=${it.aria || nothing} ?disabled=${Boolean(it.disabled)} tabindex="-1" @click=${select}>
          ${it.icon || html`<span class="mi-ico"></span>`}<span class="mi-label">${it.label}</span>${it.sub ? html`<span class="sub ${/^(Enter|Esc|Alt |Ctrl)/.test(it.sub) ? 'key' : ''}">${it.sub}</span>` : nothing}</button>`;
      })}
    </div>${extra}</div>`;
}

/**
 * Close the open menu on a pointer press outside it (and outside its trigger). Installed once by main.js.
 */
export function installMenus(root, ctx) {
  window.addEventListener('pointerdown', (e) => {
    const m = ctx.ui.menu;
    if (!m) return;
    const t = e.target;
    if (t.closest && (t.closest(`[data-menu="${esc(m.id)}"]`) || t.closest(`[data-menu-trigger="${esc(m.id)}"]`))) return;
    ctx.ui.menu = null;
    ctx.draw();
  }, true);
}
