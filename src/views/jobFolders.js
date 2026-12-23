// Job folders on M: (1.17.0): the lead's window (turning them on after seeing what would be made, and the jobs that need a
// decision), the line that points to it, and the Folder row on a card.
import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { ico, closeIcon } from './icons.js';
import { outsideClick, plural } from './shared.js';
import { hasSetups } from '../core/estimate.js';
import { parseRule, ruleWords, cleanReason } from '../node/folderNames.js';
import { countsItself, filesNeeded, folderReasonOf, getsFolder, sharesCount, subOf, doneFrom } from '../app/jobFolders.js';
import { isOther } from '../core/other.js';

const shownPath = (rel) => rel.split('/').join('\\');

/** Opens the window; while job folders are off it works out what turning them on would make. */
export function openJobFolders(ctx) {
  const { ui, draw } = ctx;
  ui.jobFolders = { busy: true, status: null, plan: null, error: null };
  draw();
  const w = ui.jobFolders;
  (async () => {
    try {
      w.status = await ctx.jobFolders.drive.status();
      if (w.status.on && w.status.reachable && !ctx.app.state.jobFolders.on) w.plan = await ctx.jobFolders.plan();
    } catch (e) { w.error = (e && (e.code || e.message)) || 'unknown error'; }
    w.busy = false; draw();
  })();
}

/** For the lead: job folders can be turned on, or some jobs need a folder chosen. "Later" puts it away until the app starts again. */
export function jobFoldersNote(ctx) {
  const { app, ui, draw } = ctx;
  if (app.role !== 'admin' || !ctx.jobFolders || !app.state.jobFolders) return nothing;
  const { on, issues } = app.state.jobFolders;
  const key = on ? `issues:${issues.map((i) => i.jobNumber).join()}` : 'off';
  if (ui.jobFoldersHidden === key || (on ? !issues.length : !ctx.jobFolders.available)) return nothing;
  return html`<div class="update-note" role="status" data-folders-note>
    <span>${on ? html`<strong>${plural(issues.length, 'job')} ${issues.length === 1 ? 'needs' : 'need'} you to choose a folder:</strong> ${issues.slice(0, 5).map((i) => i.jobNumber).join(', ')}${issues.length > 5 ? '…' : ''}`
      : html`<strong>Job folders are ready to turn on.</strong> See what would be made first.`}</span>
    <button class="btn small primary" data-folders-review @click=${() => openJobFolders(ctx)}>Review</button>
    <button class="btn small" data-folders-later @click=${() => { ui.jobFoldersHidden = key; draw(); }}>Later</button></div>`;
}

/** The folders a dry run names, by the folder they go in: "20261202 - MSC-000003 (Tool change), with Counted STLs in it". */
export function planned(make) {
  const by = new Map();
  for (const p of make) {
    const at = p.lastIndexOf('/');
    const [parent, name] = [p.slice(0, at), p.slice(at + 1)];
    const top = [...by.values()].flat().find((x) => x.path === parent);
    if (top) { top.inside.push(name); continue; }
    if (!by.has(parent)) by.set(parent, []);
    by.get(parent).push({ path: p, name, inside: [] });
  }
  return [...by].map(([parent, list]) => ({ parent, names: list.map((x) => (x.inside.length ? `${x.name}, with ${x.inside.join(' and ')} in it` : x.name)) }));
}

/** One job that can't go on by itself: which folder is it, or may the usual folders be added to it. */
function issueRow(ctx, i, { decide }) {
  const { app, ui, draw } = ctx;
  const w = ui.jobFolders;
  const act = (p) => Promise.resolve(p).then(() => { w.error = null; ctx.jobFolders.tick({ force: true }); draw(); }, (e) => { w.error = (e && (e.code || e.message)) || 'unknown error'; draw(); });
  const choose = async () => {
    const r = await ctx.jobFolders.drive.pick();
    if (!r.ok) { w.error = r.code === 'outside' ? `That folder isn't inside ${w.status.root}.` : r.code; draw(); return; }
    if (r.value) await act(app.setJobFolder(i.jobNumber, r.value));
  };
  const job = app.state.jobs.get(i.jobNumber);
  return html`<div class="folder-issue" data-folder-issue=${i.jobNumber}><strong>${i.jobNumber}${job ? ` · ${job.partName}` : ''}</strong>
    ${i.state === 'dims' ? html`<p class="status-note">In <span class="fpath">${shownPath(i.jobPath)}</span> these would be made:</p>
        <ul class="fmake">${i.missing.map((m) => html`<li>${shownPath(m)}</li>`)}</ul>
        ${i.near.length ? html`<p class="status-note">Already there, and left alone: ${i.near.join(', ')}</p>` : nothing}`
      : html`<p class="status-note">${i.state === 'none' ? 'No folder in the year folders starts with this number.' : 'Several folders start with this number:'}</p>`}
    ${decide ? html`<div class="controls">
      ${i.state === 'dims' ? html`<button class="btn small primary" data-allow-folders @click=${() => act(app.allowJobFolders(i.jobNumber))}>Make these folders</button>` : nothing}
      ${i.state === 'several' ? i.options.map((o) => html`<button class="btn small" data-use-folder=${o} @click=${() => act(app.setJobFolder(i.jobNumber, o))}>${shownPath(o)}</button>`) : nothing}
      ${w.status && w.status.reachable ? html`<button class="btn small" data-choose-folder @click=${choose}>Choose ${i.state === 'none' ? 'its' : 'another'} folder…</button>` : nothing}</div>`
      : i.state === 'several' ? html`<ul class="fmake">${i.options.map((o) => html`<li>${shownPath(o)}</li>`)}</ul>` : nothing}</div>`;
}

export function jobFoldersDialog(ctx) {
  const { app, ui, draw } = ctx;
  const w = ui.jobFolders;
  const { on, issues } = app.state.jobFolders;
  const close = () => { ui.jobFolders = null; draw(); };
  const set = (v) => { w.sure = false; app.saveJobFolders({ on: v }).then(() => { if (v) ctx.jobFolders.tick({ force: true }); draw(); }, (e) => { w.error = e.code || e.message; draw(); }); };
  const root = w.status ? w.status.root : 'M:\\Engineering';
  const p = w.plan;
  return html`<div class="overlay" @click=${(e) => { if (outsideClick(e)) close(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="folders-title" data-dialog="job-folders">
      <div class="top"><h2 id="folders-title" tabindex="-1" data-autofocus>Job folders</h2><button class="icon-btn" aria-label="Close" data-close-folders @click=${close}>${closeIcon}</button></div>
      <p class="status-note">Every machine task gets a folder in its job on <span class="fpath">${root}</span>, and its files are counted from there. The app can look at files, make folders, and rename the words in brackets on a task’s folder. It can’t delete, move or change files.</p>
      ${w.error ? html`<p class="form-error" role="alert" data-folders-error>That didn’t work (${w.error}).</p>` : nothing}
      ${w.busy ? html`<p class="status-note" role="status">Looking at the folders…</p>` : w.status && !w.status.reachable
        ? html`<p class="form-error" data-folders-away>This PC can’t reach ${root}. ${on ? 'Another PC that can keeps the folders up to date.' : 'Open this on a PC that can, to see what would be made and turn it on.'}</p>` : nothing}
      ${on ? html`<p data-folders-on><strong>On.</strong> ${issues.length ? 'These jobs wait for you:' : 'Every task’s job folder was found.'}</p>
          ${issues.map((i) => issueRow(ctx, i, { decide: true }))}`
        : p ? html`<h3 class="fhead">${p.make.length ? `Turning it on makes ${plural(p.make.length, 'folder')}` : 'Turning it on makes no folders now'}</h3>
          ${p.make.length ? html`<div class="fmake-plan" data-folders-plan>${planned(p.make).map((g) => html`<p class="fpath">${shownPath(g.parent)}</p><ul class="fmake">${g.names.map((n) => html`<li>${n}</li>`)}</ul>`)}</div>` : nothing}
          ${p.issues.length ? html`<h3 class="fhead">${plural(p.issues.length, 'job')} you decide on afterwards</h3>${p.issues.map((i) => issueRow(ctx, i, { decide: false }))}` : nothing}
          <p class="status-note">A task without a tag number gets an MSC number for its folder.</p>
          ${p.failed ? html`<p class="form-error">Some folders couldn’t be read (${p.failed}).</p>` : nothing}` : nothing}
      <div class="actions"><button class="btn" @click=${close}>Close</button>
        ${on ? (w.sure ? html`<button class="btn" data-folders-off-sure @click=${() => set(false)}>Turn off (folders stay)</button>` : html`<button class="btn" data-folders-off @click=${() => { w.sure = true; draw(); }}>Turn off…</button>`)
          : html`<button class="btn primary" data-folders-turn-on ?disabled=${!p || Boolean(p.failed)} @click=${() => set(true)}>Turn on</button>`}</div>
    </div></div>`;
}

/** The card's Folder row: the Folder Reason (what its brackets say), Open folder, and what was counted in it. c: the panel's own state. */
export function folderRow(ctx, t, c, { can, done }) {
  const { app, draw, run } = ctx;
  const f = app.state.jobFolders;
  if (!f || !f.on || !getsFolder(t)) return nothing;
  const words = folderReasonOf(t);
  const issue = f.issues.find((i) => i.jobNumber === t.jobNumber);
  const has = t.folder && t.folder.path;
  const save = () => { const text = c.folderEdit.text; c.folderEdit = null; run(app.setFolderReason(t.id, text)); };
  const open = () => ctx.jobFolders.drive.open(t.folder.path).then((r) => { c.folderError = r.ok ? null : r.code === 'not-found' ? 'This PC can’t find the folder.' : 'The folder could not be opened.'; draw(); });
  return html`<dt class="dt-top">Folder Reason</dt><dd data-folder-row>${c.folderEdit
    ? html`<div class="controls"><input name="folderReason" aria-label="Folder Reason" .value=${live(c.folderEdit.text)} placeholder="Blank = the task's reason"
          @input=${(e) => { c.folderEdit.text = e.target.value; draw(); }} @keydown=${(e) => { if (e.key === 'Enter') save(); }}>
        <button class="btn small primary" data-save-folder-reason @click=${save}>Save</button>
        <button class="btn small" data-cancel-folder-reason @click=${() => { c.folderEdit = null; draw(); }}>Cancel</button></div>
        <p class="status-note">The folder’s name will say (${cleanReason(c.folderEdit.text.trim() || folderReasonOf({ ...t, folderReason: null }))}).</p>`
    : html`<div class="dd wrap"><span data-folder-reason>${words || '—'}</span>${can('folderReason') ? html` <button class="link-btn" data-edit-folder-reason @click=${() => {
      c.folderEdit = { text: t.folderReason ?? words }; draw(); setTimeout(() => { const el = document.querySelector('input[name="folderReason"]'); if (el) el.focus(); }, 0);
    }}>Change…</button>` : nothing}${has && ctx.jobFolders ? html` <button class="link-btn" data-open-folder title=${shownPath(t.folder.path)} @click=${open}>${ico('link', 13)} Open folder</button>` : nothing}</div>`}
    <p class="status-note" data-folder-note>${has ? t.folder.path.split('/').pop() : issue ? 'Waiting for the lead to choose this job’s folder' : 'Its folder is made by the next PC that can reach M:'}</p>
    ${c.folderError ? html`<p class="form-error" role="alert">${c.folderError}</p>` : nothing}
    ${has && !isOther(t) && subOf(t) && !done ? countLine(ctx, t) : nothing}</dd>`;
}

function countLine(ctx, t) {
  const { app, run } = ctx;
  if (sharesCount(app.state, t)) return html`<p class="status-note" data-folder-count>Another task has the same number, so this one’s files are counted by hand.</p>`;
  const units = (t.counted && t.counted.units) || 0;
  const cmm = subOf(t) === 'cmm';
  const rule = cmm ? parseRule((app.state.jobs.get(t.jobNumber) || {}).cmmCount) || { xls: 1 } : null;
  const what = cmm ? (units === 1 ? 'CMM measurement' : 'CMM measurements') : units === 1 ? 'STL' : 'STLs';
  const own = countsItself(t);
  const n = doneFrom(t, units);
  return html`<p class="status-note" data-folder-count title=${cmm ? `One measurement is ${ruleWords(rule)} (set in the Job library)` : 'One STL is one part'}>
    ${units} of ${filesNeeded(t)} ${what} in the folder${hasSetups(t) ? ` (${t.parts} parts × ${t.setups.length} setups)` : ''}${own ? '' : html` · done was set by hand
      <button class="link-btn" data-count-folder @click=${() => run(app.countFromFolder(t.id))}>Use the folder’s count (${n})</button>`}</p>`;
}
