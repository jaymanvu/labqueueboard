// Machine owners (1.12.0): who looks after each machine this week. The turns move on by themselves every Monday; the lead
// can change any single week. It only says who to ask: it gives nobody a job.
import { html, nothing } from 'lit-html';
import { MACHINES } from '../core/constants.js';
import { fmtDay } from '../core/format.js';
import { mondayOf, addWeeks, localDate, ownersIn, turnsFrom, NO_OWNER } from '../core/week.js';
import { nameOf, avatar, activePeople } from './shared.js';
import { ico } from './icons.js';

const WEEKS = 6;

export function openOwners(ui) { ui.owners = { order: null, dragging: null }; }

/** "Sam this week" under a machine's name. The lead's opens Machine owners; with nobody set, the lead sees a way to start. */
export function ownerChip(ctx, machine, now) {
  const { app, ui, draw } = ctx;
  const state = app.state;
  const lead = app.role === 'admin';
  const { id, swapped } = ownersIn(state.owners, state.people, mondayOf(now))[machine];
  const open = () => { openOwners(ui); draw(); };
  if (!id) return lead ? html`<div class="owner-line"><button class="owner-chip none" data-owner-set=${machine} @click=${open}>${ico('user', 14)} Set this week’s owner</button></div>` : nothing;
  const body = html`${avatar(state, id)}<strong>${nameOf(state, id)}</strong> <span>this week</span>`;
  const title = `${nameOf(state, id)} looks after ${machine} this week${swapped ? ' (changed for this week)' : ''}`;
  return html`<div class="owner-line">${lead
    ? html`<button class="owner-chip" data-owner=${id} title=${`${title}. Change…`} @click=${open}>${body}</button>`
    : html`<span class="owner-chip" data-owner=${id} title=${title}>${body}</span>`}</div>`;
}

/** At the top of My tasks: the machines I look after this week, then the others. */
export function ownersStrip(state, me, now) {
  const own = ownersIn(state.owners, state.people, mondayOf(now));
  const mine = MACHINES.filter((m) => me && own[m].id === me);
  const rest = MACHINES.filter((m) => own[m].id && !mine.includes(m));
  if (!mine.length && !rest.length) return nothing;
  return html`<p class="owners-strip ${mine.length ? 'mine-too' : ''}" data-owners-strip>
    ${mine.length ? html`<span data-my-machines>You look after <strong>${mine.join(' and ')}</strong> this week</span>` : html`<span>This week</span>`}
    ${rest.map((m) => html` <span class="os-other">${m}: ${nameOf(state, own[m].id)}</span>`)}</p>`;
}

export function ownersDialog(ctx) {
  const { app, ui, run, draw } = ctx;
  const state = app.state;
  const f = ui.owners;
  const week0 = mondayOf(new Date());
  const people = activePeople(state);
  const saved = turnsFrom(state.owners, state.people, week0);
  const turns = f.order || saved;
  const off = people.filter((p) => !turns.includes(p.id));
  const close = () => { ui.owners = null; draw(); };
  const save = (ids) => { f.order = ids; draw(); run(app.setOwnerTurns(ids).finally(() => { f.order = null; draw(); })); };

  const cell = (week, m, o) => html`<td><label class="owner-pick ${o.swapped ? 'swapped' : ''}" data-swapped=${o.swapped ? m : nothing}>
      <select data-owner-week=${week} data-owner-machine=${m} aria-label=${`${m}, week of ${fmtDay(localDate(week))}`}
        @change=${(e) => { const v = e.target.value; run(app.setOwner(week, m, v === NO_OWNER ? null : v)); }}>
        ${people.map((p) => html`<option value=${p.id} ?selected=${o.id === p.id} .selected=${o.id === p.id}>${p.label}</option>`)}
        <option value=${NO_OWNER} ?selected=${!o.id} .selected=${!o.id}>No one</option></select>
      ${o.swapped ? html`<span class="swap-note">changed</span>` : nothing}</label></td>`;

  // Drag a name along the row to change the order (a finger works too); ← and → do the same from the keyboard.
  const grab = (id) => (e) => {
    if (e.button !== 0 || !e.isPrimary || e.target.closest('button')) return;
    const x0 = e.clientX; const y0 = e.clientY;
    let order = [...turns];
    let on = false;
    const move = (ev) => {
      if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      on = true; f.dragging = id;
      const over = document.elementFromPoint(ev.clientX, ev.clientY);
      const pill = over && over.closest('[data-turn]');
      const to = pill ? pill.getAttribute('data-turn') : null;
      if (to && to !== id) {
        const r = pill.getBoundingClientRect();
        const i = order.indexOf(to);
        const right = order.indexOf(id) < i;
        // Past the middle of the name it goes over, so names of different widths don't flicker back and forth.
        if (right ? ev.clientX > r.left + r.width / 2 : ev.clientX < r.left + r.width / 2) { order = order.filter((x) => x !== id); order.splice(i, 0, id); }
      }
      f.order = order; draw();
    };
    const end = (keep) => () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
      f.dragging = null;
      if (!on) return;
      if (keep && order.join() !== saved.join()) save(order); else { f.order = null; draw(); }
    };
    const up = end(true); const cancel = end(false);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
  };
  const byKey = (id) => (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.target !== e.currentTarget) return;
    e.preventDefault();
    const i = turns.indexOf(id); const j = i + (e.key === 'ArrowLeft' ? -1 : 1);
    if (j < 0 || j >= turns.length) return;
    const order = turns.filter((x) => x !== id); order.splice(j, 0, id);
    save(order);
    setTimeout(() => { const el = document.querySelector(`[data-turn="${id}"]`); if (el) el.focus(); }, 0);
  };
  const swapsHere = turns.length || Object.keys(state.owners.swaps).length;

  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dialog owners-dialog" role="dialog" aria-modal="true" aria-labelledby="owners-title" data-dialog="owners">
      <h2 id="owners-title">Machine owners</h2>
      <p class="status-note">${turns.length ? 'Moves on by itself every Monday. Pick a different name to change just that week.' : 'Add the people who take turns below. The turns then move on by themselves every Monday.'}</p>
      ${swapsHere ? html`<div class="owners-scroll"><table class="owners-table"><thead><tr><th>Week of</th>${MACHINES.map((m) => html`<th>${m}</th>`)}</tr></thead>
        <tbody>${Array.from({ length: WEEKS }, (_, i) => addWeeks(week0, i)).map((w, i) => {
          const o = ownersIn({ ...state.owners, ...(f.order ? { turns: f.order, start: week0 } : {}) }, state.people, w);
          return html`<tr class=${i ? '' : 'on'} data-week=${w}><td>${i ? fmtDay(localDate(w)) : html`<strong>This week</strong> · ${fmtDay(localDate(w))}`}</td>${MACHINES.map((m) => cell(w, m, o[m]))}</tr>`;
        })}</tbody></table></div>` : nothing}
      <h3>Who takes turns</h3>
      <div class="turns" data-turns>${turns.map((id, i) => html`<span class="turn-pill ${f.dragging === id ? 'held' : ''}" data-turn=${id} tabindex="0" role="group"
          aria-label=${`${i + 1}. ${nameOf(state, id)}. Left and right arrows change the order`} @pointerdown=${grab(id)} @keydown=${byKey(id)}>
          <span class="grip" aria-hidden="true">${ico('grip', 14)}</span>${i + 1}. ${nameOf(state, id)}
          <button class="icon-x" data-turn-remove=${id} aria-label=${`Take ${nameOf(state, id)} out of the turns`} @click=${() => save(turns.filter((x) => x !== id))}>×</button></span>`)}
        ${off.length ? html`<label class="turn-add"><span class="sr-only">Add a person to the turns</span><select data-turn-add @change=${(e) => { const v = e.target.value; e.target.value = ''; if (v) save([...turns, v]); }}>
          <option value="">+ Add person</option>${off.map((p) => html`<option value=${p.id}>${p.label}</option>`)}</select></label>` : nothing}</div>
      <p class="status-note">${turns.length ? `Number 1 has ${MACHINES[0]} this week${turns.length > 1 ? `, number 2 ${MACHINES[1]}` : ''}${turns.length > 2 ? `, number 3 ${MACHINES[2]}` : ''}. Drag a name to change the order. ` : ''}Looking after a machine doesn’t give anyone its jobs.</p>
      <div class="actions"><button class="btn primary" data-close-owners @click=${close}>Done</button></div>
    </div></div>`;
}
