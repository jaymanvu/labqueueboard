// Tag photos window ("<name> ▾" → Tag photos…, or the "tag photos to check" bar on the board): requests read from
// photos of MR tags. A person checks the ones that couldn't go to Unassigned by themselves, with the photo beside what
// Claude read: correct a field, add it to Unassigned (the Add task form, filled in), mark it an extra bag of another
// request, or say it isn't a request.
import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { qrSvg } from '../core/mrTags.js';
import { posterHtml } from '../core/phonePoster.js';
import { closeIcon, ico } from './icons.js';
import { nameOf, outsideClick, panelNotice, plural, saveErrorWords } from './shared.js';
import { newAddForm } from './addTask.js';
import { fmtDay, fmtClock } from '../core/format.js';
import { UNASSIGNED } from '../core/constants.js';
import { KIND_LABEL, kindOf } from '../core/jobs.js';
import { CHECK_TYPES, FIELD_LABEL, fieldsOf, isPrd, autoProblems, extrasOf, parentOf, taskFrom, toCheck } from '../core/mrRequests.js';

const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${fmtDay(d, { weekday: true })}, ${fmtClock(d)}`; };
const LISTS = [['check', 'To check'], ['added', 'Added'], ['extra', 'Extra bags'], ['dismissed', 'Not requests']];

export function openTagPhotos(ui, select = null) {
  ui.menu = null;
  ui.tagPhotos = { list: 'check', sel: select, edit: null, extraOf: '', mrText: '', busy: false, error: null, img: {}, dragOver: false, dropMsg: null, pending: [], phone: null };
}

/**
 * Photos pasted with Ctrl+V while the Tag photos window is open (installed once by main.js). Text pasted into a box
 * stays text; only images are taken.
 */
export function installPhotoPaste(ctx) {
  window.addEventListener('paste', (e) => {
    const f = ctx.ui.tagPhotos;
    if (!f || !e.clipboardData || !(ctx.photos && ctx.photos.addFiles)) return;
    const { files } = filesOf(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    takeFiles(ctx, files);
  });
}

/**
 * Dropped or pasted photos wait in "Ready to add", with a thumbnail and ×, until the person presses Read: nothing goes
 * to the inbox before that, in case the wrong file was pasted.
 */
async function takeFiles(ctx, files) {
  const f = ctx.ui.tagPhotos;
  if (!f) return;
  const { ok, refused } = await checkPhotoFiles(files);
  if (ctx.ui.tagPhotos !== f) return;
  f.pending = [...(f.pending || []), ...ok.map((p) => ({ ...p, key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` }))];
  f.dropMsg = refused.length ? { bad: true, text: refused.join(' ') } : null;
  ctx.draw();
}

async function readPending(ctx) {
  const f = ctx.ui.tagPhotos;
  const list = f.pending || [];
  if (!list.length) return;
  f.busy = true; f.dropMsg = null; ctx.draw();
  try {
    const added = await ctx.photos.addFiles(list);
    f.pending = [];
    f.dropMsg = { bad: false, text: `${added === 1 ? '1 photo' : `${added} photos`} added to the inbox and being read.` };
  } catch (e) {
    f.dropMsg = { bad: true, text: `Couldn't add the photos: ${saveErrorWords(e)}` };
  }
  f.busy = false;
  ctx.draw();
}

/** "Ready to add": the photos dropped or pasted, each with a thumbnail and ×, and Read / Clear. */
function pendingList(ctx) {
  const f = ctx.ui.tagPhotos;
  const list = f.pending || [];
  if (!list.length) return nothing;
  return html`<section class="tag-pending" data-tag-pending aria-label="Ready to add">
    <div class="tag-pending-head"><strong>Ready to add · ${list.length}</strong>
      <span class="status-note">Check these are the right photos; nothing is read until you press Read.</span></div>
    <ul>${list.map((p) => html`<li data-tag-pending-item=${p.name}><img src=${`data:${p.type};base64,${p.b64}`} alt=${p.name}>
      <span title=${p.name}>${p.name}</span>
      <button class="icon-btn" aria-label=${`Remove ${p.name}`} data-tag-pending-remove @click=${() => { f.pending = f.pending.filter((x) => x.key !== p.key); ctx.draw(); }}>${closeIcon}</button></li>`)}</ul>
    <div class="actions tag-actions"><button class="btn primary" data-tag-pending-read ?disabled=${f.busy} @click=${() => readPending(ctx)}>Read ${list.length === 1 ? '1 photo' : `${list.length} photos`}</button>
      <button class="btn" data-tag-pending-clear ?disabled=${f.busy} @click=${() => { f.pending = []; ctx.draw(); }}>Clear</button></div>
  </section>`;
}

/** "3 tag photos to check" above the board, when there is something to look at. */
export function tagPhotosBar(ctx) {
  const { app, ui, draw } = ctx;
  const n = toCheck(app.state.mrRequests || []).length;
  const waiting = (ctx.photos && ctx.photos.waiting) || 0;
  if (!n && !waiting) return nothing;
  return html`<button class="tag-bar" data-tag-bar @click=${() => { openTagPhotos(ui); draw(); }}>${ico('file', 16)}
    ${n ? html`<strong>${plural(n, 'tag photo')} to check</strong>` : nothing}${n && waiting ? ' · ' : ''}${waiting ? `${plural(waiting, 'photo')} waiting to be read` : ''}</button>`;
}

/** The inbox line: who reads the photos and what went wrong. */
function inboxLine(ctx) {
  const p = ctx.photos || {};
  const s = p.status || {};
  const waiting = p.waiting || 0;
  const reader = p.reader ? (p.hasKey ? 'This PC reads new photos every minute.' : 'This PC can read the photos once a Claude API key is saved in Settings → Tag photo reading.')
    : 'Photos are read by the lab lead’s PC (an admin PC with a Claude API key).';
  return html`<div class="tag-inbox" data-tag-inbox>
    <p><strong>${waiting ? `${plural(waiting, 'photo')} waiting in the inbox` : 'The inbox is empty'}</strong> · ${reader}
      Photos put in the data folder’s <code>inbox</code> folder are read as they come; photos added here wait for you to press Read.</p>
    ${s.stopped ? html`<p class="form-error" data-tag-stopped>${s.stopped.message}</p>` : nothing}
    ${p.error ? html`<p class="form-error">Couldn’t read the inbox (${p.error}).</p>` : nothing}
    ${(s.failing || []).length ? html`<p class="status-note" data-tag-failing>Not read yet, tried again later: ${s.failing.map((f) => html`<span>${f.name} (${f.message})</span> `)}</p>` : nothing}
    ${(s.others || []).length ? html`<p class="status-note" data-tag-others>The app can’t open ${s.others.join(', ')}. iPhones: Settings → Camera → Formats → Most Compatible saves JPEG.</p>` : nothing}
  </div>`;
}

/** "Use a phone": this PC receives photos from phones on the lab's network; the QR code opens the page on the phone. */
function phonePanel(ctx) {
  const f = ctx.ui.tagPhotos;
  const p = f.phone;
  if (!p) return nothing;
  const st = p.st;
  const change = async (opts) => {
    p.busy = true; p.renew = false; p.posterMsg = null; ctx.draw();
    try { p.st = await ctx.photos.phone.set(opts); } catch (e) { p.st = { on: false, addresses: [], error: String((e && e.message) || e) }; }
    p.busy = false; ctx.draw();
  };
  const at = st && (st.addresses.find((a) => a.address === p.address) || st.addresses[0]);
  const place = (a) => (a.name === 'pc-name' ? `This PC's name (${a.address})` : `${a.name} (${a.address})`);
  /** The poster for the drop-off station, with the address chosen now; remembered, so the app can say when it is out of date. */
  const poster = async (mode) => {
    p.busy = true; p.posterMsg = null; ctx.draw();
    try {
      const wifi = (p.wifi ?? st.wifi ?? '').trim();
      const r = await ctx.tags.output({ html: posterHtml({ url: at.url, wifi }), mode, defaultName: 'Tag photos poster.pdf' });
      if (r && r.ok) {
        p.st = await ctx.photos.phone.set({ wifi, poster: at.address });
        p.posterMsg = { bad: false, text: `${mode === 'pdf' ? `Saved${r.path ? ` (${r.path})` : ''}` : 'Sent to the printer'}. Scan it with a phone before you laminate it.` };
      } else if (r && r.code !== 'cancelled') p.posterMsg = { bad: true, text: `Couldn't ${mode === 'pdf' ? 'save' : 'print'} the poster${r.message ? ` (${r.message})` : ''}.` };
    } catch (e) { p.posterMsg = { bad: true, text: `Couldn't make the poster (${(e && e.message) || e}).` }; }
    p.busy = false; ctx.draw();
  };
  return html`<section class="phone-panel" data-phone-panel aria-label="Photos from a phone">
    ${!st ? html`<p class="status-note">One moment…</p>` : !st.on ? html`<div class="phone-words"><h3>Take tag photos with a phone</h3>
        <p>The phone opens a page from this PC, takes the photos and sends them straight here. Nothing to install on the phone; it has to be on the lab's Wi-Fi.</p>
        <p class="status-note">Windows may ask whether Lab Queue Board can use the network: allow it on <strong>private</strong> networks. The page can only send photos. It can't see or change the board.</p>
        ${st.error ? html`<p class="form-error" role="alert" data-phone-error>${st.error}</p>` : nothing}
        <div class="actions tag-actions"><button class="btn primary" data-phone-on ?disabled=${p.busy} @click=${() => change({ on: true })}>Turn on</button></div></div>`
      : html`${at ? html`<div class="phone-qr" data-phone-qr=${at.url}>${unsafeHTML(qrSvg(at.url))}</div>` : nothing}
        <div class="phone-words"><h3>${at ? 'Scan this with the phone’s camera' : 'This PC isn’t on a network'}</h3>
          ${at ? html`<ol><li>Connect the phone to the lab's Wi-Fi.</li><li>Scan the code and open the page.</li><li>Take the photos, check them, press <strong>Send</strong>. They are read at once.</li></ol>
            <p class="status-note">Add the page to the phone's home screen to open it next time without scanning. This PC has to be on, with Lab Queue Board open.</p>
            ${st.addresses.length > 1 ? html`<label class="field">Address in the QR code. If the page doesn't open, try another:<select data-phone-address @change=${(e) => { p.address = e.target.value; ctx.draw(); }}>
              ${st.addresses.map((a) => html`<option value=${a.address} ?selected=${a.address === at.address}>${place(a)}</option>`)}</select></label>` : nothing}
            <div class="phone-poster" data-phone-poster><h4>Poster for the drop-off station</h4>
              ${st.poster && !st.poster.works ? html`<p class="form-error" role="alert" data-poster-old>The poster you printed no longer works: ${st.addresses.some((a) => a.address === st.poster.address) ? 'a new code was made since' : `this PC's address was ${st.poster.address} then`}. Print a new one.</p>` : nothing}
              <p class="status-note">${at.name === 'pc-name' ? "It uses this PC's name, so it keeps working if the address changes. Not every network lets phones find a PC by its name: try it first." : "It uses this PC's address now. If the address changes, the poster stops working: ask IT for a fixed address, or try this PC's name above."}</p>
              <label class="field">Wi-Fi name to print (optional; blank leaves a line to write on)<input maxlength="60" data-phone-wifi .value=${p.wifi ?? st.wifi ?? ''} @input=${(e) => { p.wifi = e.target.value; }}></label>
              ${p.posterMsg ? html`<p class=${p.posterMsg.bad ? 'form-error' : 'mr-done'} role="status" data-poster-msg>${p.posterMsg.text}</p>` : nothing}
              <div class="actions tag-actions"><button class="btn primary" data-poster-print ?disabled=${p.busy || !ctx.tags} @click=${() => poster('print')}>Print poster…</button>
                <button class="btn" data-poster-pdf ?disabled=${p.busy || !ctx.tags} @click=${() => poster('pdf')}>Save as PDF…</button></div></div>`
          : html`<p>Connect this PC to the lab's network, then open this again.</p>`}
          <details><summary>The page doesn't open on the phone</summary><p class="status-note">Check that the phone uses the lab's Wi-Fi, not mobile data or a guest network. Then check that Windows Firewall allows Lab Queue Board on this network (IT may have to). Address: <code data-phone-url>${at ? at.url : 'none'}</code></p></details>
          <div class="actions tag-actions"><button class="btn" data-phone-off ?disabled=${p.busy} @click=${() => change({ on: false })}>Turn off</button>
            ${p.renew ? html`<span class="status-note">Phones that have the page now must scan again${st.poster ? ', and the poster has to be printed again' : ''}.</span><button class="btn" data-phone-renew-yes ?disabled=${p.busy} @click=${() => change({ on: true, renew: true })}>Make a new code</button><button class="btn" @click=${() => { p.renew = false; ctx.draw(); }}>Keep this one</button>`
              : html`<button class="btn" data-phone-renew ?disabled=${p.busy} @click=${() => { p.renew = true; ctx.draw(); }}>New code…</button>`}</div></div>`}
  </section>`;
}

/** Open or close "Use a phone" (its state is asked for each time it opens). */
async function togglePhone(ctx) {
  const f = ctx.ui.tagPhotos;
  if (f.phone) { f.phone = null; ctx.draw(); return; }
  const p = (f.phone = { st: null, busy: false, renew: false, address: null });
  ctx.draw();
  try { p.st = await ctx.photos.phone.status(); } catch (e) { p.st = { on: false, addresses: [], error: String((e && e.message) || e) }; }
  ctx.draw();
}

export function tagPhotosDialog(ctx) {
  const { app, ui, draw } = ctx;
  const f = ui.tagPhotos;
  const state = app.state;
  const all = state.mrRequests || [];
  const lists = {
    check: toCheck(all),
    added: all.filter((r) => r.status === 'added').sort((a, b) => (String(a.addedAt) < String(b.addedAt) ? 1 : -1)).slice(0, 30),
    extra: all.filter((r) => r.status === 'extra').sort((a, b) => (String(a.readAt) < String(b.readAt) ? 1 : -1)).slice(0, 30),
    dismissed: all.filter((r) => r.status === 'dismissed').sort((a, b) => (String(a.dismissedAt) < String(b.dismissedAt) ? 1 : -1)).slice(0, 30),
  };
  const rows = lists[f.list] || [];
  // A tag the window picked by itself (not one a person clicked) is let go once it leaves this list: while photos are
  // being read, a clean tag is in To check only for a moment before it goes to Unassigned.
  if (f.sel && f.sel === f.autoSel && !rows.some((r) => r.id === f.sel)) f.sel = null;
  const req = all.find((r) => r.id === f.sel) || rows[0] || null;
  if (req && f.sel !== req.id) { f.sel = req.id; f.autoSel = req.id; f.edit = null; }
  const close = () => { ui.tagPhotos = null; draw(); };
  const act = async (fn, after) => {
    f.busy = true; f.error = null; draw();
    try { const r = await fn(); if (after) after(r); } catch (e) { f.error = errorWords(e); }
    f.busy = false; draw();
  };

  // The photo, read from the data folder once and kept while the window is open.
  const pic = req && req.photos && req.photos.length ? req.photos[req.photos.length - 1] : null;
  // A tag from a photo of several shows its own close-up first; "Whole photo" switches.
  const showWhole = Boolean(f.whole) || !(pic && pic.crop);
  const path = pic ? (showWhole ? pic.path : pic.crop) : null;
  if (path && f.img[path] === undefined && ctx.photos && ctx.photos.read) {
    f.img[path] = null;
    ctx.photos.read(path).then((r) => { f.img[path] = r ? `data:${r.mime};base64,${r.b64}` : false; draw(); });
  }
  const src = path ? f.img[path] : false;

  const edit = req ? (f.edit && f.edit.id === req.id ? f.edit : (f.edit = { id: req.id, fields: { ...Object.fromEntries(fieldsOf(req).map((k) => [k, (req.fields || {})[k] || ''])) } })) : null;
  const dirty = req && fieldsOf(req).some((k) => edit.fields[k] !== ((req.fields || {})[k] || ''));
  const save = () => act(() => app.updateMrRequest(req.id, edit.fields));
  const toUnassigned = () => act(async () => {
    if (dirty) await app.updateMrRequest(req.id, edit.fields);
    const cur = app.state.mrRequests.find((r) => r.id === req.id) || req;
    const t = taskFrom(cur, app.state);
    const form = newAddForm(app.state);
    const fl = cur.fields || {};
    Object.assign(form, {
      machine: UNASSIGNED, job: t.jobNumber || '',
      // A production check is one shot.
      ...(isPrd(cur) ? { qty: '1', unit: 'shots' } : { qty: fl.parts || fl.shots || '', unit: !fl.parts && fl.shots ? 'shots' : 'parts' }),
      reason: t.reason, reasonOther: t.reasonOther || '', requestedBy: t.requestedBy, description: t.description, fromMr: cur.id, mr: cur.mr || null,
      neededBy: t.neededBy || '',
    });
    ui.tagPhotos = null;
    ui.add = form;
  });
  const problems = req && req.status === 'check' ? autoProblems(req, state) : [];
  const parent = req ? parentOf(req, all) : null;
  const extras = req ? extrasOf(req, all) : [];
  const field = (k) => {
    const unsure = (req.unsure || []).includes(k) && edit.fields[k] === ((req.fields || {})[k] || '');
    return html`<label class="field tag-f ${unsure ? 'unsure' : ''}" data-tag-field=${k}>${FIELD_LABEL[k]}${unsure ? html` <span class="unsure-chip">not sure</span>` : nothing}
      ${k === 'reason'
        ? html`<textarea rows="3" .value=${edit.fields[k]} @input=${(e) => { edit.fields[k] = e.target.value; draw(); }}></textarea>`
        : k === 'checkType' ? html`<select @change=${(e) => { edit.fields[k] = e.target.value; draw(); }}>
            <option value="" ?selected=${!edit.fields[k]}>Not marked</option>
            ${Object.entries(CHECK_TYPES).map(([v, label]) => html`<option value=${v} ?selected=${edit.fields[k] === v}>${label} (${v})</option>`)}</select>`
        : k === 'neededBy' ? html`<input type="date" .value=${edit.fields[k]} @input=${(e) => { edit.fields[k] = e.target.value; draw(); }}>`
        : html`<input .value=${edit.fields[k]} inputmode=${k === 'shots' || k === 'parts' || k === 'parentMr' ? 'numeric' : nothing} @input=${(e) => { edit.fields[k] = e.target.value; draw(); }}>`}</label>`;
  };

  // Add photos… (pick files), drag and drop anywhere on the window (File Explorer, the Photos app, another program) or
  // Ctrl+V: all wait in Ready to add until Read.
  const canAdd = Boolean(ctx.photos && ctx.photos.addFiles);
  const over = (e) => { if (!canAdd) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; if (!f.dragOver) { f.dragOver = true; draw(); } };
  const leave = (e) => { if (f.dragOver && !e.currentTarget.contains(e.relatedTarget)) { f.dragOver = false; draw(); } };
  const drop = (e) => {
    if (!canAdd) return;
    e.preventDefault();
    f.dragOver = false;
    const { files, link } = filesOf(e.dataTransfer);
    if (files.length) takeFiles(ctx, files);
    else { f.dropMsg = { bad: true, text: link ? 'That was a link to a picture, not the picture itself (a web page gives only its address). Save the picture to the PC first, then drag the file in.' : 'Nothing to add: drop photo files.' }; draw(); }
  };
  return html`<div class="overlay" @click=${(e) => {
    if (!outsideClick(e)) return;
    // Corrections not saved yet: stay open and say so, as Add task and the job editor do (1.7.1).
    if (dirty) { f.error = 'Your changes to this tag aren’t saved yet, so the window stayed open. Save changes or Undo changes first, or × to close without saving.'; draw(); return; }
    // Photos waiting in Ready to add would be lost the same way.
    if ((f.pending || []).length) { f.dropMsg = { bad: true, text: 'Photos are waiting in Ready to add, so the window stayed open. Read them or Clear them first, or × to close without them.' }; draw(); return; }
    close();
  }}>
    <div class="dialog tag-dialog ${f.dragOver ? 'drag-over' : ''}" role="dialog" aria-modal="true" aria-labelledby="tag-title" data-dialog="tag-photos"
      @dragover=${over} @dragenter=${over} @dragleave=${leave} @drop=${drop}>
      <div class="top"><h2 id="tag-title">Tag photos</h2>
        ${canAdd ? html`<label class="btn tag-pick" data-tag-add>${ico('plus', 16)} Add photos…<input type="file" multiple accept="image/jpeg,image/png,image/webp,.heic,.heif" class="sr-only" data-tag-file
          @change=${(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) takeFiles(ctx, files); }}></label>` : nothing}
        ${ctx.photos && ctx.photos.phone ? html`<button class="btn" data-tag-phone aria-expanded=${f.phone ? 'true' : 'false'} @click=${() => togglePhone(ctx)}>Use a phone…</button>` : nothing}
        ${ctx.photos && ctx.photos.reader && ctx.photos.hasKey ? html`<button class="btn" data-tag-run ?disabled=${f.busy} @click=${() => act(() => ctx.photos.run({ force: true }))}>Read now</button>` : nothing}
        <button class="icon-btn" aria-label="Close" title="Close (Esc)" @click=${close}>${closeIcon}</button></div>
      ${panelNotice(ctx, { toast: false })}
      ${phonePanel(ctx)}
      ${inboxLine(ctx)}
      ${canAdd ? html`<div class="tag-drop ${f.dragOver ? 'on' : ''}" data-tag-drop>${f.dragOver ? 'Drop the photos to add them' : html`Drag photos here from another window, or paste one with <kbd>Ctrl</kbd>+<kbd>V</kbd>. You check them before they're read.`}</div>` : nothing}
      ${f.dropMsg ? html`<p class=${f.dropMsg.bad ? 'form-error' : 'mr-done'} role="status" data-tag-drop-msg>${f.dropMsg.text}</p>` : nothing}
      ${pendingList(ctx)}
      <div class="seg tag-lists" role="group" aria-label="Show">${LISTS.map(([k, label]) => html`<button data-tag-list=${k} aria-pressed=${f.list === k ? 'true' : 'false'}
        @click=${() => { f.list = k; f.sel = null; f.edit = null; draw(); }}>${label}${k === 'check' ? ` · ${lists.check.length}` : ''}</button>`)}</div>
      ${f.error ? html`<p class="form-error" role="alert" data-tag-error>${f.error}</p>` : nothing}
      <div class="tag-body">
        <ul class="tag-rows" aria-label="Requests">${rows.length ? rows.map((r) => html`<li><button class="tag-row ${req && r.id === req.id ? 'on' : ''}" data-tag-row=${r.id}
            @click=${() => { f.sel = r.id; f.autoSel = null; f.edit = null; f.extraOf = ''; draw(); }}>
            <strong>${r.mr || 'No number yet'}</strong><span>${(r.fields && r.fields.jobNumber) || 'no job'} · ${isPrd(r) ? CHECK_TYPES[r.fields && r.fields.checkType] || 'production check' : (r.fields && r.fields.requester) || 'no requester'}</span>
            ${r.status === 'check' && r.fields && r.fields.parentMr ? html`<span class="muted">Extra bag of ${r.fields.parentMr} (not in yet)</span>` : nothing}</button></li>`)
          : html`<li class="status-note">${f.list === 'check' ? 'Nothing to check.' : 'None yet.'}</li>`}</ul>
        ${req ? html`<div class="tag-detail" data-tag-detail=${req.id}>
          <figure class="tag-photo">${src ? html`<img src=${src} alt=${`Photo of tag ${req.mr || ''}`} data-tag-img>` : html`<div class="tag-noimg">${src === false ? 'The photo can’t be shown.' : 'Loading the photo…'}</div>`}
            ${pic && pic.crop ? html`<div class="seg two tag-view" role="group" aria-label="Show">
              <button data-tag-view="tag" aria-pressed=${showWhole ? 'false' : 'true'} @click=${() => { f.whole = false; draw(); }}>This tag</button>
              <button data-tag-view="whole" aria-pressed=${showWhole ? 'true' : 'false'} @click=${() => { f.whole = true; draw(); }}>Whole photo</button></div>` : nothing}
            <figcaption class="status-note">${pic && pic.tags > 1 ? html`<strong data-tag-where>${pic.tags} tags in this photo${pic.where ? ` · this one: ${pic.where}` : ''}</strong><br>` : nothing}
              ${req.mrFrom === 'qr' ? 'Number from the QR code' : req.mrFrom === 'printed' ? 'Number read from the printed text (no QR found): check it' : req.mrFrom === 'paired' ? 'Number from the only QR code left in the photo: check it' : req.mrFrom === 'typed' ? 'Number typed in' : 'No number found'}
              · read ${when(req.readAt)}${req.photos && req.photos.length > 1 ? ` · ${req.photos.length} photos` : ''}</figcaption></figure>
          <div class="tag-form">
            ${!req.mr ? html`<div class="tag-mr"><label class="field">Tag number (from the tag)<input data-tag-mr placeholder=${isPrd(req) ? 'PRD-000123' : 'MR-000123'} .value=${f.mrText} @input=${(e) => { f.mrText = e.target.value; draw(); }}></label>
              <button class="btn" data-tag-mr-save ?disabled=${f.busy || !f.mrText.trim()} @click=${() => act(() => app.setMrNumber(req.id, f.mrText), (mr) => { f.sel = mr; f.mrText = ''; })}>Save number</button></div>` : nothing}
            ${req.status === 'check' && problems.length ? html`<ul class="tag-problems" data-tag-problems>${problems.map((p) => html`<li>${p}</li>`)}</ul>` : nothing}
            ${req.note ? html`<p class="note missing" data-tag-note>${req.note}</p>` : nothing}
            ${isPrd(req) ? html`<div class="grid2">${['jobNumber', 'checkType', 'runStart', 'sampleDate', 'sampleTime'].map(field)}</div>
              <p class="status-note">Production check: one shot${state.jobs.get(edit.fields.jobNumber) && state.jobs.get(edit.fields.jobNumber).partsPerShot ? ` (${plural(Number(state.jobs.get(edit.fields.jobNumber).partsPerShot), 'part')} on job ${edit.fields.jobNumber})` : ''}.</p>`
            : html`<div class="grid2">${['jobNumber', 'requester', 'shots', 'parts', 'dueDate', 'neededBy', 'dateRun', 'dateDroppedOff'].map(field)}</div>
            ${field('reason')}${field('parentMr')}`}
            ${dirty ? html`<div class="actions"><button class="btn" data-tag-save ?disabled=${f.busy} @click=${save}>Save changes</button>
              <button class="btn" @click=${() => { f.edit = null; draw(); }}>Undo changes</button></div>` : nothing}
            ${req.status === 'check' ? html`<div class="actions tag-actions">
                <button class="btn primary" data-tag-unassigned ?disabled=${f.busy} @click=${toUnassigned}>Add to Unassigned…</button>
                <button class="btn" data-tag-dismiss ?disabled=${f.busy} @click=${() => act(() => app.dismissMrRequest(req.id))}>Not a request</button></div>
              ${isPrd(req) ? nothing : html`<div class="tag-extra"><label class="field">Extra bag of<input data-tag-extra-of placeholder="MR-000123" .value=${f.extraOf} @input=${(e) => { f.extraOf = e.target.value; draw(); }}></label>
                <button class="btn" data-tag-extra ?disabled=${f.busy || !f.extraOf.trim()} @click=${() => act(() => app.markMrExtra(req.id, f.extraOf), () => { f.extraOf = ''; })}>Mark as extra bag</button></div>`}` : nothing}
            ${req.status === 'added' ? html`<p class="mr-done" data-tag-added>Added ${req.auto ? `to Unassigned by itself (clean reading)${(req.taskIds || []).length > 1 ? `, as ${req.taskIds.length} cards` : ''}` : `by ${nameOf(state, req.addedBy)}`} · ${when(req.addedAt)}
                ${(req.taskIds || []).map((id) => state.tasks.find((t) => t.id === id)).filter(Boolean).map((t, _i, shown) => html` <button class="link-btn" data-tag-open-task=${t.id} @click=${() => { ui.tagPhotos = null; ui.card = { id: t.id }; draw(); }}>${shown.length > 1 ? `Open the ${t.machine === UNASSIGNED && kindOf(t) ? KIND_LABEL[kindOf(t)] : t.machine} card` : 'Open the task'}</button>`)}</p>` : nothing}
            ${req.status === 'extra' ? html`<p class="mr-done" data-tag-extra-done>Extra bag of <strong>${req.parent}</strong>${parent ? html` <button class="link-btn" @click=${() => { f.sel = parent.id; f.autoSel = null; f.list = parent.status === 'check' ? 'check' : parent.status; f.edit = null; draw(); }}>Show it</button>` : nothing}</p>` : nothing}
            ${extras.length ? html`<p class="status-note" data-tag-extras>Extra bags: ${extras.map((x) => x.mr || x.id).join(', ')}</p>` : nothing}
            ${req.status === 'dismissed' || req.status === 'extra' ? html`<button class="btn" data-tag-reopen ?disabled=${f.busy} @click=${() => act(() => app.reopenMrRequest(req.id), () => { f.list = 'check'; })}>Check it again</button>` : nothing}
          </div></div>` : nothing}
      </div>
    </div></div>`;
}

// ---- Dropped and pasted photos ----
const READ_TYPES = /^image\/(jpeg|png|webp)$/;
const MAX_PHOTO = 40 * 1024 * 1024;
const fileB64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

/**
 * Check dropped or pasted files: the photos the app can read come back with their contents (for a thumbnail and the
 * upload), the rest with why not (HEIC, not a photo, too large). Nothing is written yet.
 */
export async function checkPhotoFiles(files) {
  const ok = [];
  const refused = [];
  for (const file of files) {
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1] || '';
    const type = file.type || ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext.toLowerCase()] || '');
    const label = file.name || 'the pasted picture';
    if (/^image\/hei[cf]$/.test(type) || /^hei[cf]$/i.test(ext)) { refused.push(`${label}: HEIC can't be read (iPhone: Settings → Camera → Formats → Most Compatible)`); continue; }
    if (!READ_TYPES.test(type)) { refused.push(`${label}: not a JPEG, PNG or WebP photo`); continue; }
    if (file.size > MAX_PHOTO) { refused.push(`${label}: larger than 40 MB`); continue; }
    const b64 = await fileB64(file);
    ok.push({ name: file.name || `pasted.${type.split('/')[1].replace('jpeg', 'jpg')}`, type, b64, size: file.size });
  }
  return { ok, refused };
}

/**
 * Copy checked photos into the data folder's inbox (each written as .part, then renamed, so a half-written photo is
 * never read). Returns how many were added.
 */
export async function writePhotos(fs, photos) {
  const stamp = Date.now().toString(36);
  let added = 0;
  for (const p of photos) {
    const name = `lqb-${stamp}-${added + 1}-${p.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-60)}`;
    await fs.mkdirp('inbox');
    await fs.writeBase64(`inbox/${name}.part`, p.b64);
    await fs.rename(`inbox/${name}.part`, `inbox/${name}`);
    added += 1;
  }
  return added;
}

/** Files from a drop or a paste (images only); a dragged web picture brings only a link, which is said. */
function filesOf(dt) {
  const files = [...(dt.files || [])];
  if (!files.length) for (const it of dt.items || []) if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); }
  const link = !files.length && dt.types && [...dt.types].some((x) => x === 'text/uri-list' || x === 'text/html');
  return { files, link };
}

function errorWords(e) {
  const code = (e && (e.code || e.message)) || '';
  if (code === 'bad-mr') return 'Type a tag number such as MR-000123 (or PRD-000123 for a production tag).';
  if (code === 'other-series') return 'MR numbers are for measurement request tags and PRD numbers for production tags. Check the number.';
  if (code === 'mr-exists') return 'A request with that number already exists.';
  if (code === 'own-parent') return 'A tag can’t be an extra bag of itself.';
  return saveErrorWords(e);
}
