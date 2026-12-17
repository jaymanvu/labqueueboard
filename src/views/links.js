// "Files" in the card panel (and read-only in History): links to files or folders on the lab's shared
// drive. Only the path is stored; Open and Show in folder go through the app (electron/main.mjs), which
// checks the path again and says "File not found" when it has gone.
import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { linkList, linkName, cleanLinkPath, linkProblemText, isLocalOnlyPath } from '../core/links.js';
import { nameOf, shortDate } from './shared.js';
import { ico } from './icons.js';
import { menuTrigger, menuList } from './menu.js';

/** Plain words for a failed Open / Show in folder. */
export function linkErrorText(r) {
  if (!r || r.ok) return null;
  if (r.code === 'not-found') return 'File not found. It may have been moved, renamed or deleted, or the shared drive isn’t connected on this PC.';
  if (r.code === 'runnable') return 'This is a program or script, so the board won’t open it. Use Show in folder instead.';
  if (r.code === 'bad-path') return 'This link isn’t a full path to a file or folder, so it can’t be opened.';
  if (r.code === 'no-app') return 'Files can only be opened in the Lab Queue Board app.';
  return `Windows couldn’t open it${r.message ? ` (${r.message})` : ''}.`;
}

const looksLikeFolder = (p) => !/\.[A-Za-z0-9]{1,6}$/.test(String(p).split(/[\\/]/).filter(Boolean).at(-1) || '');

/**
 * The Files section.
 * @param {object} ctx
 * @param {{holder: object, panel: object, canEdit?: boolean, onAdd?: Function, onRemove?: Function}} opts
 *   holder: the task or History record; panel: where this panel keeps its own state (ui.card or a History object).
 */
export function filesSection(ctx, { holder, panel: c, canEdit = false, onAdd = null, onRemove = null }) {
  const { app, draw } = ctx;
  const state = app.state;
  const links = linkList(holder);
  const act = async (link, action) => {
    c.linkMsg = null;
    const r = ctx.links && ctx.links[action] ? await ctx.links[action](link.path).catch((e) => ({ ok: false, code: 'open-failed', message: e && e.message })) : { ok: false, code: 'no-app' };
    c.linkMsg = r && r.ok ? null : { id: link.id, text: linkErrorText(r) };
    draw();
  };
  const form = c.linkAdd;
  const browse = async (kind) => {
    const p = await ctx.links.pick(kind).catch(() => null);
    if (!p || c.linkAdd !== form) return;
    form.path = p; form.error = null; draw();
  };
  const save = () => {
    const p = cleanLinkPath(form.path);
    const problem = linkProblemText(p);
    if (problem) { form.error = problem; draw(); return; }
    if (links.some((l) => l.path.toLowerCase() === p.toLowerCase())) { form.error = 'This file or folder is already linked on this card.'; draw(); return; }
    if (form.busy) return;
    // On this PC's own disk: the other PCs can't open it. Say so once; "Add anyway" goes ahead.
    if (isLocalOnlyPath(p) && form.localOk !== p) { form.localWarn = p; form.error = null; draw(); return; }
    form.busy = true; form.error = null; form.localWarn = null; draw();
    onAdd({ path: p, label: form.label.trim() }).then(
      () => { if (c.linkAdd === form) c.linkAdd = null; draw(); },
      (e) => {
        form.busy = false;
        const code = e && e.code;
        if (code === 'link-exists') form.error = 'This file or folder is already linked on this card.';
        else if (code === 'bad-path' || code === 'runnable-link') form.error = linkProblemText(p) || 'That path can’t be linked.';
        else { c.linkAdd = form; ctx.run(Promise.reject(e)); return; }
        draw();
      },
    );
  };
  const linkMenu = (l) => {
    const id = `link:${l.id}`;
    return html`<span class="menu-host">${menuTrigger(ctx, id, { cls: 'ib', attr: 'data-link-menu', value: l.id, label: `${linkName(l)}: more`, content: ico('kebab', 18) })}
      ${menuList(ctx, id, [
        { label: 'Show in folder', icon: ico('folder'), attr: 'data-link-show', onSelect: () => act(l, 'show') },
        canEdit ? 'sep' : null,
        canEdit ? { label: 'Remove link…', icon: ico('trash'), attr: 'data-link-remove', danger: true, onSelect: () => { c.confirmRemoveLink = l.id; draw(); } } : null,
      ], { cls: 'link-menu', label: `${linkName(l)}: more` })}</span>`;
  };
  return html`<section class="block detail-block" data-files>
    <div class="bh panel-head"><h3>Files</h3>
      ${canEdit && !form ? html`<button class="link small-link right" data-link-new @click=${() => { c.linkAdd = { path: '', label: '', error: null, busy: false }; draw(); }}>${ico('plus', 14)} Add link</button>` : nothing}</div>
    ${links.length ? html`<ul class="links">${links.map((l) => html`<li class="link-row file" data-link=${l.id}>
        <span class="link-icon fi">${ico(looksLikeFolder(l.path) ? 'folder' : 'file')}</span>
        <div class="link-text"><strong data-link-name>${linkName(l)}</strong>
          <span class="link-path fpath" data-link-path>${l.path}</span>
          ${l.addedBy ? html`<span class="status-note link-by">Added by ${nameOf(state, l.addedBy)}${l.addedAt ? ` · ${shortDate(l.addedAt)}` : ''}</span>` : nothing}</div>
        <div class="link-actions">
          <button class="btn small ghost" data-link-open @click=${() => act(l, 'open')}>Open</button>
          ${linkMenu(l)}
        </div>
        ${canEdit && c.confirmRemoveLink === l.id ? html`<span class="confirm link-msg" role="alertdialog" aria-label="Remove this link?" data-confirm-id=${`remove-link-${l.id}`} data-return-to="data-link-menu" data-link-remove-confirm>Remove this link? The file itself is not touched.
                <button class="btn small danger" data-link-remove-yes @click=${() => { c.confirmRemoveLink = null; ctx.run(onRemove(l.id)); }}>Remove link</button>
                <button class="btn small" data-link-remove-no data-confirm-cancel @click=${() => { c.confirmRemoveLink = null; draw(); }}>Cancel</button></span>` : nothing}
        ${c.linkMsg && c.linkMsg.id === l.id ? html`<p class="form-error link-msg" role="alert" data-link-error>${c.linkMsg.text}</p>` : nothing}
      </li>`)}</ul>`
      : form ? nothing : html`<p class="empty ph" data-no-links>No files linked.${canEdit ? ' Add the GOM report, CAD or inspection sheet so everyone can open it from here.' : ''}</p>`}
    ${form ? html`<div class="link-add" data-link-add>
        <label class="big-field">Path to the file or folder
          <input name="linkPath" autocomplete="off" spellcheck="false" placeholder="S:\\Jobs\\2238\\GOM report.pdf  or  \\\\server\\share\\folder" .value=${live(form.path)}
            @input=${(e) => { form.path = e.target.value; if (form.error || form.localWarn) { form.error = null; form.localWarn = null; draw(); } }}
            @keydown=${(e) => { if (e.key === 'Enter') save(); }}></label>
        ${ctx.links && ctx.links.pick ? html`<div class="controls">
          <button class="btn small" data-link-browse="file" @click=${() => browse('file')}>Browse for a file…</button>
          <button class="btn small" data-link-browse="folder" @click=${() => browse('folder')}>Browse for a folder…</button></div>` : nothing}
        <label class="big-field">Name to show (optional)
          <input name="linkLabel" autocomplete="off" maxlength="120" placeholder="e.g. GOM report, CAD, inspection sheet" .value=${live(form.label)}
            @input=${(e) => { form.label = e.target.value; }} @keydown=${(e) => { if (e.key === 'Enter') save(); }}></label>
        <p class="status-note">Only the path is saved on the card. The file stays where it is on the shared drive.</p>
        ${form.error ? html`<p class="form-error" role="alert" data-link-form-error>${form.error}</p>` : nothing}
        ${form.localWarn ? html`<div class="note missing" role="alert" data-link-local-warn>
            <strong>This is on this PC only.</strong>
            <span>Other PCs in the lab can’t open a file on this PC’s own drive or Desktop. Copy it to the shared drive (S:) and link that instead, or add it anyway.</span>
            <div class="controls"><button class="btn small" data-link-local-yes @click=${() => { form.localOk = form.localWarn; save(); }}>Add anyway</button></div>
          </div>` : nothing}
        <div class="actions"><button class="btn" data-link-cancel @click=${() => { c.linkAdd = null; draw(); }}>Cancel</button>
          <button class="btn primary" data-link-save ?disabled=${form.busy} @click=${save}>Add link</button></div>
      </div>` : nothing}
  </section>`;
}
