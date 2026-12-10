// A drop-down that saves straight away (Assigned, Status, Machine on a card).
//  - It always shows what is saved: if a save fails (the data folder can't be reached), the next redraw puts it back
//    to the saved value instead of leaving the new choice on screen as if it were saved (n3 E4).
//  - With the keyboard, the arrow keys on a closed drop-down only move the choice; it is saved on Enter or on leaving
//    the box (Esc puts it back), so stepping through Waiting → In progress → Paused doesn't save each one (n3 E10).
import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { unsafeStatic, html as staticHtml } from 'lit-html/static.js';

/** Choices made with the keyboard but not saved yet, by key: {value, stored}. */
const pending = new Map();
const KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * @param {{key: string, stored: string, options: Array<[string, string]>, onSave: (value: string, el: HTMLSelectElement) => void,
 *   attrs?: string, label?: string}} o  attrs: one data attribute (e.g. 'data-status') the tests and focus keeper find it by
 */
export function savedSelect({ key, stored, options, onSave, attrs = '', label = '' }) {
  const p = pending.get(key);
  // A pending keyboard choice is dropped once the saved value changes underneath it (another PC).
  if (p && p.stored !== stored) pending.delete(key);
  const shown = pending.has(key) ? pending.get(key).value : stored;
  const commit = (el) => {
    const q = pending.get(key);
    pending.delete(key);
    if (!q || q.value === stored) return;
    onSave(q.value, el);
  };
  const keydown = (e) => {
    const el = e.target;
    if (KEYS.has(e.key) || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) el.dataset.keyboard = '1';
    if (e.key === 'Enter' && pending.has(key)) { e.preventDefault(); commit(el); }
    if (e.key === 'Escape' && pending.has(key)) { e.preventDefault(); e.stopPropagation(); pending.delete(key); el.value = stored; }
  };
  const pointer = (e) => { delete e.target.dataset.keyboard; };
  const change = (e) => {
    const el = e.target;
    if (el.dataset.keyboard) { pending.set(key, { value: el.value, stored }); return; }
    onSave(el.value, el);
  };
  const blur = (e) => { delete e.target.dataset.keyboard; if (pending.has(key)) commit(e.target); };
  const tag = unsafeStatic(attrs.replace(/[^a-z0-9-]/gi, '') || 'data-select');
  return staticHtml`<select ${tag} aria-label=${label || nothing} .value=${live(shown)} @change=${change} @keydown=${keydown}
      @pointerdown=${pointer} @blur=${blur}>
    ${options.map(([v, text]) => html`<option value=${v} ?selected=${v === shown}>${text}</option>`)}</select>`;
}
