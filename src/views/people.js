import { html, nothing } from 'lit-html';
import { OTHER_REASON } from '../core/constants.js';
import { upIcon } from './icons.js';

/** People & reasons tab. */
export function peopleView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const p = (ui.people ||= { query: '', results: [], newReason: '' });
  const active = state.people.filter((x) => x.active !== false);
  const known = new Set(active.map((x) => x.id));
  async function search(q) {
    p.query = q;
    draw();
    if (!ctx.user || !q.trim()) { p.results = []; draw(); return; }
    try { p.results = await ctx.user.search(q.trim()); } catch { p.results = []; }
    draw();
  }
  const reasons = state.reasons;
  const setReasons = (list) => run(app.setReasons(list));
  const addReason = () => {
    const r = p.newReason.trim();
    if (!r || r === OTHER_REASON || reasons.includes(r)) return;
    p.newReason = '';
    setReasons([...reasons, r]);
  };
  return html`<div class="two-panels">
    <section class="panel">
      <div class="panel-head"><h2>People</h2>
        <span class="status-note">Names in the Assign lists. What each person can change comes from how the board is shared with their claude.ai account.</span></div>
      <div class="list">${active.map((x) => html`<div class="list-row" data-person=${x.id}>
        <span class="avatar" aria-hidden="true">${(x.label || '?').charAt(0).toUpperCase()}</span>
        <span class="grow"><strong>${x.label}</strong><br><span class="status-note">${state.tasks.filter((t) => t.assignee === x.id).length} tasks on the board</span></span>
        <button class="btn small" data-remove-person aria-label="Remove ${x.label}" @click=${() => run(app.removePerson(x.id))}>Remove</button>
      </div>`)}</div>
      <label class="field">Add a person from your organization<input name="personSearch" placeholder="Type a name" .value=${p.query} @input=${(e) => search(e.target.value)}></label>
      ${p.results.length ? html`<div class="list">${p.results.filter((r) => !known.has(r.id)).map((r) => html`<div class="list-row">
        <span class="grow">${r.name || 'Unnamed member'}</span>
        <button class="btn small primary" data-add-person=${r.id} @click=${() => { p.query = ''; p.results = []; run(app.addPerson({ userId: r.id, label: r.name || 'Unnamed member' })); }}>Add</button>
      </div>`)}</div>` : nothing}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Reasons</h2><span class="status-note">The Reason list when adding a task. "Other" always stays last, with a free-text box.</span></div>
      <div class="list">${reasons.map((r, i) => html`<div class="list-row" data-reason=${r}>
        <span class="grow">${r}</span>
        <button class="icon-btn" data-reason-up aria-label="Move ${r} up" ?disabled=${i === 0} @click=${() => { const a = [...reasons]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setReasons(a); }}>${upIcon}</button>
        <button class="btn small" data-reason-remove aria-label="Remove ${r}" @click=${() => setReasons(reasons.filter((x) => x !== r))}>Remove</button>
      </div>`)}
        <div class="list-row" data-reason-other><span class="grow muted">${OTHER_REASON} (always last)</span></div></div>
      <div class="controls"><label class="field grow">Add reason<input name="newReason" .value=${p.newReason} @input=${(e) => { p.newReason = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') addReason(); }}></label>
        <button class="btn small primary" data-add-reason @click=${addReason}>Add</button></div>
    </section>
  </div>`;
}
