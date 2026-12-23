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
  const tip = (label, text) => html`<span class="q" tabindex="0" role="note" aria-label=${label}>?<span class="tip" role="tooltip">${text}</span></span>`;
  /** One saved Reason list: machine tasks, or (1.13.0) Task List items. */
  const reasonPanel = ({ title, about, reasons, save, draft, cls }) => {
    const item = cls === 'item';
    const swap = (i, j) => { const a = [...reasons]; [a[i], a[j]] = [a[j], a[i]]; save(a); };
    const add = () => {
      const r = (p[draft] || '').trim();
      if (!r || r === OTHER_REASON || reasons.includes(r)) return;
      p[draft] = '';
      save([...reasons, r]);
    };
    return html`<section class="panel" data-reasons=${item ? 'items' : 'machines'}>
      <div class="panel-head"><div class="cal-title"><h2>${title}</h2>${tip(`About ${title}`, about)}</div>
        <span class="status-note">${reasons.length + 1} reasons</span></div>
      <div class="list">${reasons.map((r, i) => html`<div class="list-row" data-reason=${item ? nothing : r} data-item-reason=${item ? r : nothing}>
        <span class="grow">${r}</span>
        <button class="icon-btn row-act" data-reason-up aria-label="Move ${r} up" ?disabled=${i === 0} @click=${() => swap(i, i - 1)}>${upIcon}</button>
        <button class="icon-btn row-act" data-reason-down aria-label="Move ${r} down" ?disabled=${i === reasons.length - 1} @click=${() => swap(i, i + 1)}>${downIcon}</button>
        <button class="btn small quiet row-act" data-reason-remove aria-label="Remove ${r}" @click=${() => save(reasons.filter((x) => x !== r))}>Remove</button>
      </div>`)}
        <div class="list-row" ?data-reason-other=${!item}><span class="grow muted">${OTHER_REASON} (always last)</span></div></div>
      <div class="add-row"><input name=${draft} aria-label=${item ? 'Add a Task List reason' : 'Add reason'} placeholder="Add a reason" .value=${live(p[draft] || '')} @input=${(e) => { p[draft] = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') add(); }}>
        <button class="btn" data-add-reason=${item ? 'items' : ''} @click=${add}>Add</button></div>
    </section>`;
  };
  return html`<div class="two-panels people-page">
    <section class="panel">
      <div class="panel-head"><div class="cal-title"><h2>People</h2>${tip('About People', 'Names for the Assign lists and the "Who are you?" picker on each PC. Adding a removed name again brings that person back.')}</div>
        <span class="status-note">${active.length} on the lists</span></div>
      <div class="list">${active.map((x) => html`<div class="list-row" data-person=${x.id}>
        <span class="av" aria-hidden="true">${(x.label || '?').charAt(0).toUpperCase()}</span>
        <span class="grow"><strong>${x.label}</strong><span class="status-note sub" data-open-count>${app.openWorkFor(x.id) ? `${app.openWorkFor(x.id)} to do` : 'nothing to do'}</span></span>
        <button class="btn small quiet row-act" data-remove-person aria-label="Remove ${x.label}" @click=${() => startRemove(x)}>Remove</button>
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
      <div class="add-row"><input name="personName" aria-label="Add a person" placeholder="Add a person: name" .value=${live(p.name)} @input=${(e) => { p.name = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') addPerson(); }}>
        <button class="btn" data-add-person @click=${addPerson}>Add</button></div>
    </section>
    <div class="reason-panels">
    ${reasonPanel({ title: 'Machine reasons', about: 'The Reason list when adding a machine task. "Other" always stays last, with a free-text box.', reasons: state.reasons, save: (l) => run(app.setReasons(l)), draft: 'newReason', cls: '' })}
    ${reasonPanel({ title: 'Task List reasons', about: 'The Reason list for Task List items (optional on each item). "Other" always stays last, with a free-text box.', reasons: state.itemReasons, save: (l) => run(app.setItemReasons(l)), draft: 'newItemReason', cls: 'item' })}
    </div>
  </div>`;
}
