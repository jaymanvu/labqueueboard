import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { OTHER_REASON, OPEN_LABEL } from '../core/constants.js';
import { upIcon, downIcon } from './icons.js';
import { activePeople, plural } from './shared.js';

/** People & reasons tab. */
export function peopleView(ctx) {
  const { app, ui, draw, run, store } = ctx;
  const state = app.state;
  const p = (ui.people ||= { name: '', newReason: '', removing: null, reassignTo: '', itemsTo: '' });
  const active = activePeople(state);
  const addPerson = () => {
    const label = p.name.trim();
    if (!label) return;
    if (active.some((x) => x.label.toLowerCase() === label.toLowerCase())) { ui.toast = `${label} is already on the list.`; draw(); return; }
    p.name = '';
    run(app.addPerson({ userId: store.newId('people'), label }));
  };
  // Always confirm: removing takes the person off every pick list. Unfinished work goes to Unassigned or to someone else.
  const startRemove = (x) => { p.removing = x.id; p.reassignTo = ''; p.itemsTo = ''; draw(); };
  // Machine jobs and Task List items can go to different people (n3 L6): one person runs the CMM, another takes the paperwork.
  const remove = (x) => {
    const self = x.id === state.me.userId;
    p.removing = null;
    run(app.removePerson(x.id, { reassignTo: p.reassignTo || null, itemsTo: p.itemsTo || null }).then(() => { if (self) ctx.whoSwitch(); }));
  };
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
        <span class="status-note">Names for the Assign lists and the "Who are you?" picker on each PC. Adding a removed name again brings that person back.</span></div>
      <div class="list">${active.map((x) => html`<div class="list-row" data-person=${x.id}>
        <span class="avatar" aria-hidden="true">${(x.label || '?').charAt(0).toUpperCase()}</span>
        <span class="grow"><strong>${x.label}</strong><br><span class="status-note" data-open-count>${app.openWorkFor(x.id) ? `${app.openWorkFor(x.id)} to do` : 'nothing to do'}</span></span>
        <button class="btn small" data-remove-person aria-label="Remove ${x.label}" @click=${() => startRemove(x)}>Remove</button>
      </div>
      ${p.removing === x.id ? (() => {
        const n = app.openWorkSplit(x.id);
        const others = active.filter((y) => y.id !== x.id);
        const opts = html`<option value="">${OPEN_LABEL}</option>${others.map((y) => html`<option value=${y.id}>${y.label}</option>`)}`;
        const pick = (key, attr) => (attr === 'jobs'
          ? html`<select data-reassign aria-label="Machine jobs go to" .value=${p[key]} @change=${(e) => { p[key] = e.target.value; }}>${opts}</select>`
          : html`<select data-reassign-items aria-label="Task List items go to" .value=${p[key]} @change=${(e) => { p[key] = e.target.value; }}>${opts}</select>`);
        return html`<div class="confirm stack" role="alertdialog" aria-label=${`Remove ${x.label}?`} data-confirm-id=${`remove-${x.id}`} data-return-to=${`[data-person="${x.id}"] [data-remove-person]`} data-remove-confirm>
          <span>Remove ${x.label}? They leave the pick lists; their finished work and history keep their name.</span>
          ${x.id === state.me.userId ? html`<span data-remove-self>You are using this PC as ${x.label}: you will be asked to choose another name.</span>` : nothing}
          ${n.jobs ? html`<label class="reassign-row" data-reassign-jobs>Their ${plural(n.jobs, 'unfinished machine job')} go to ${pick('reassignTo', 'jobs')}</label>` : nothing}
          ${n.items ? html`<label class="reassign-row" data-reassign-items-row>Their ${plural(n.items, 'open Task List item')} go to ${pick('itemsTo', 'items')}</label>` : nothing}
          <span class="controls"><button class="btn small danger" data-confirm-remove @click=${() => remove(x)}>Remove ${x.label}</button>
            <button class="btn small" data-cancel-remove data-confirm-cancel @click=${() => { p.removing = null; draw(); }}>Cancel</button></span></div>`;
      })() : nothing}`)}</div>
      <div class="controls"><label class="field grow">Add a person<input name="personName" placeholder="Name" .value=${live(p.name)} @input=${(e) => { p.name = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') addPerson(); }}></label>
        <button class="btn small primary" data-add-person @click=${addPerson}>Add</button></div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Reasons</h2><span class="status-note">The Reason list when adding a machine task. "Other" always stays last, with a free-text box.</span></div>
      <div class="list">${reasons.map((r, i) => html`<div class="list-row" data-reason=${r}>
        <span class="grow">${r}</span>
        <button class="icon-btn" data-reason-up aria-label="Move ${r} up" ?disabled=${i === 0} @click=${() => { const a = [...reasons]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setReasons(a); }}>${upIcon}</button>
        <button class="icon-btn" data-reason-down aria-label="Move ${r} down" ?disabled=${i === reasons.length - 1} @click=${() => { const a = [...reasons]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; setReasons(a); }}>${downIcon}</button>
        <button class="btn small" data-reason-remove aria-label="Remove ${r}" @click=${() => setReasons(reasons.filter((x) => x !== r))}>Remove</button>
      </div>`)}
        <div class="list-row" data-reason-other><span class="grow muted">${OTHER_REASON} (always last)</span></div></div>
      <div class="controls"><label class="field grow">Add reason<input name="newReason" .value=${live(p.newReason)} @input=${(e) => { p.newReason = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') addReason(); }}></label>
        <button class="btn small primary" data-add-reason @click=${addReason}>Add</button></div>
    </section>
  </div>`;
}
