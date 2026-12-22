import { html, nothing } from 'lit-html';
import { parseSnapshot, buildSnapshot, snapshotCounts, restoreChanges } from '../core/backup.js';
import { validPin } from '../core/pin.js';
import { fmtClock, fmtDay } from '../core/format.js';
import { plural } from './shared.js';
export { backupStatus } from '../app/backupStatus.js';

/** Settings tab: data folder and backups, restore, admin PIN, storage. */
export function settingsView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const s = (ui.settings ||= { backups: null, local: null, restoreError: null, pending: null, pinMsg: null, restored: null });
  if (s.backups === null) {
    s.backups = [];
    ctx.listBackups().then((list) => { s.backups = list; draw(); }, () => { s.backups = []; draw(); });
  }
  if (s.local === null && ctx.listLocalBackups) {
    s.local = { dir: null, list: [] };
    ctx.listLocalBackups().then((r) => { s.local = r || { dir: null, list: [] }; draw(); }, () => { s.local = { dir: null, list: [] }; draw(); });
  }
  const size = Math.round(JSON.stringify(buildSnapshot(state)).length / 1024);
  async function pickBackup(b, { local = false } = {}) {
    let text;
    try { text = await (local ? ctx.readLocalBackup(b.name) : ctx.readBackup(b.name)); } catch (e) {
      s.restoreError = `Couldn't read that backup (${e.code || e.message}).`; s.pending = null; draw(); return;
    }
    const snap = parseSnapshot(text);
    s.restored = null;
    if (snap.error) { s.restoreError = snap.error; s.pending = null; } else { s.restoreError = null; s.pending = { ...b, snap }; }
    draw();
  }
  async function confirmRestore() {
    const { snap, label } = s.pending;
    s.pending = null;
    ctx.importing = true; // hold the fold and backups so a half-done restore is never backed up
    draw();
    try {
      // First keep a copy of the board as it is now, so the restore can be undone. No copy, no restore.
      let copy;
      try { copy = await ctx.saveBeforeRestore(); } catch (e) {
        s.restoreError = `Couldn't save a copy of the current board first (${e.code || e.message}), so nothing was changed. Try again.`;
        draw();
        return;
      }
      let ok = true;
      await run(app.importSnapshot(snap).catch((e) => { ok = false; throw e; }));
      s.restored = ok ? { label, copy } : null;
      s.backups = null; // list again: it now holds the copy saved before the restore
      draw();
    } finally { ctx.importing = false; }
  }
  const counts = (c) => `${plural(c.machineTasks, 'machine task')}, ${plural(c.items, 'Task List item')}, ${plural(c.people, 'person', 'people')}, ${plural(c.comments, 'comment')}`;
  const savedAt = (iso) => (iso ? `${fmtDay(new Date(iso), { year: true })}, ${fmtClock(new Date(iso))}` : 'an unknown time');
  async function changePin(e) {
    e.preventDefault();
    const f = e.target;
    if (f.newPin.value !== f.confirm.value) { s.pinMsg = { bad: true, text: "The new PINs don't match." }; draw(); return; }
    if (!validPin(f.newPin.value)) { s.pinMsg = { bad: true, text: 'Use 4 to 8 digits.' }; draw(); return; }
    try { await ctx.changePin(f.oldPin.value, f.newPin.value); s.pinMsg = { bad: false, text: 'PIN changed.' }; f.reset(); } catch (err) {
      s.pinMsg = { bad: true, text: err.code === 'wrong-pin' ? 'The current PIN is not right.' : `Couldn't change it (${err.code || err.message}).` };
    }
    draw();
  }
  const tip = (label, text) => html`<span class="q" tabindex="0" role="note" aria-label=${label}>?<span class="tip" role="tooltip">${text}</span></span>`;
  const sec = (title, sub, body, attr = '') => html`<section class="set-sec" data-set-sec=${attr}><div class="set-l"><h3>${title}</h3>${sub ? html`<p class="status-note">${sub}</p>` : nothing}</div><div class="set-r">${body}</div></section>`;
  return html`<section class="panel settings-page">
    <div class="screen-head"><div><h2>Settings</h2><p class="screen-sub">This PC, backups and the admin PIN</p></div></div>
    ${sec('Data folder', html`Where every PC keeps the board ${tip('About backups', html`Every day one PC saves a dated copy in <code>backups/</code> (kept 90 days) and moves history older than 12 months to <code>archive/</code>. Admin PCs also keep the last 14 copies on their own disk.`)}`, html`
      <div class="set-row"><span class="grow"><strong data-folder>${ctx.config.folder}</strong>
        <span class="status-note sub ${ctx.backup.bad ? 'bad' : ''}" data-backup-status>${ctx.backup.text}</span></span>
        <button class="btn" data-open-pc @click=${ctx.openPcMenu}>Change folder or how this PC is used…</button></div>`, 'folder')}
    ${sec('Restore from a backup', 'Go back to an earlier copy of the board. The board as it is now is saved first, so a restore can be undone.', html`
      <h4 class="sub-head">In the data folder</h4>
      ${s.backups.length ? html`<div class="list" data-backup-list>${s.backups.slice(0, 14).map((b) => html`<div class="list-row"><span class="grow" data-backup-label>${b.label}</span>
        <button class="btn small quiet row-act" data-restore=${b.name} aria-label=${`Restore ${b.label}…`} @click=${() => pickBackup(b)}>Restore…</button></div>`)}</div>` : html`<p class="empty">No daily backups yet.</p>`}
      ${s.local ? html`<h4 class="sub-head">This PC's copies ${tip('About this PC\'s copies', html`<span data-local-dir>The last 14 daily copies this admin PC keeps on its own disk${s.local.dir ? html`, in <code>${s.local.dir}</code>` : ''}, in case the data folder is lost.</span>`)}</h4>
        ${s.local.list.length ? html`<div class="list" data-local-backups>${s.local.list.map((b) => html`<div class="list-row"><span class="grow">${b.label}</span>
          <button class="btn small quiet row-act" data-restore-local=${b.name} aria-label=${`Restore ${b.label}…`} @click=${() => pickBackup(b, { local: true })}>Restore…</button></div>`)}</div>`
          : html`<p class="empty" data-no-local>No copies on this PC yet.</p>`}` : nothing}
      ${s.restoreError ? html`<p class="form-error" role="alert" data-import-error>${s.restoreError}</p>` : nothing}
      ${s.restored ? html`<p class="status-note" data-restored>Board restored from ${s.restored.label}. The board as it was before is kept in the list above ("saved before a restore") if you need to go back.</p>` : nothing}
      ${s.pending ? html`<div class="restore-confirm" data-restore-confirm>
        <p><strong>Replace the whole board with the backup from ${savedAt(s.pending.snap.savedAt)}?</strong></p>
        <p data-restore-counts>The backup holds ${counts(snapshotCounts(s.pending.snap))}.<br>The board now holds ${counts(snapshotCounts(buildSnapshot(state)))}.</p>
        <ul class="restore-changes" data-restore-changes>${restoreChanges(s.pending.snap, state).map((line) => html`<li>${line}</li>`)}</ul>
        <p>Anything added, changed, commented on or completed since the backup is replaced. A copy of the board as it is now is saved first, so you can go back. The admin PIN stays as it is.</p>
        <div class="confirm"><button class="btn small danger" data-confirm-import @click=${confirmRestore}>Replace board</button>
          <button class="btn small" data-cancel-import @click=${() => { s.pending = null; draw(); }}>Cancel</button></div></div>` : nothing}`, 'restore')}
    ${sec('Admin PIN', '4 to 8 digits. Asked when an admin PC opens or after it locks.', html`
      <form class="pin-form" @submit=${changePin}>
        <label class="field">Current PIN<input name="oldPin" type="password" inputmode="numeric" autocomplete="off"></label>
        <label class="field">New PIN<input name="newPin" type="password" inputmode="numeric" autocomplete="off"></label>
        <label class="field">New PIN again<input name="confirm" type="password" inputmode="numeric" autocomplete="off"></label>
        <button class="btn primary" type="submit" data-change-pin>Change PIN</button>
      </form>
      ${s.pinMsg ? html`<p class=${s.pinMsg.bad ? 'form-error' : 'status-note'} data-pin-msg>${s.pinMsg.text}</p>` : nothing}`, 'pin')}
    ${ctx.photos && ctx.photos.claude ? sec('Tag photo reading', html`This PC reads photos of filled-in MR tags with Claude ${tip('About tag photo reading', html`Photos put in the data folder's <code>inbox</code> (or added with Tag photos → Add photos…) are read every minute: the QR code on this PC, the handwriting by Claude. Clean readings go to Unassigned; the rest wait in Tag photos → To check. Each photo costs about one to two cents. Claude Opus 5.6 is used; Anthropic keeps API requests for up to 30 days.`)}`, claudeKeyForm(ctx), 'claude') : nothing}
    ${sec('Storage', null, html`<p class="set-line" data-storage>${state.historyWeeks.length} weeks of history · about ${size} KB on the board</p>`, 'storage')}
  </section>`;
}

/** The Claude API key of this PC (stored encrypted by the desktop app; never shown again once saved). */
function claudeKeyForm(ctx) {
  const { draw } = ctx;
  const p = ctx.photos;
  const k = (ctx.ui.claudeKey ||= { text: '', msg: null, busy: false });
  const say = (bad, text) => { k.msg = { bad, text }; k.busy = false; draw(); };
  const save = async (e) => {
    e.preventDefault();
    k.busy = true; draw();
    const r = await p.claude.setKey(k.text);
    if (!r.ok) return say(true, r.message || "Couldn't save the key.");
    k.text = '';
    await p.refreshKey();
    const t = await p.claude.test();
    if (!t.ok) return say(true, `Saved, but the test failed: ${t.message}`);
    say(false, 'Saved and tested: Claude can be reached with this key.');
    p.run({ force: true });
  };
  const test = async () => { k.busy = true; draw(); const t = await p.claude.test(); say(!t.ok, t.ok ? 'Claude can be reached with this key.' : t.message); };
  const remove = async () => { k.busy = true; draw(); await p.claude.setKey(null); await p.refreshKey(); say(false, 'Key removed. This PC no longer reads tag photos.'); };
  return html`${p.hasKey
    ? html`<div class="set-row"><span class="grow" data-claude-has-key><strong>A key is saved on this PC.</strong>
        <span class="status-note sub">${p.waiting ? `${p.waiting} photo${p.waiting === 1 ? '' : 's'} waiting in the inbox.` : 'The inbox is empty.'}</span></span>
        <button class="btn" data-claude-test ?disabled=${k.busy} @click=${test}>Test</button>
        <button class="btn" data-claude-remove ?disabled=${k.busy} @click=${remove}>Remove key</button></div>`
    : html`<form class="pin-form" @submit=${save}>
        <label class="field">Claude API key<input name="claudeKey" type="password" autocomplete="off" placeholder="sk-ant-…" data-claude-key .value=${k.text} @input=${(e) => { k.text = e.target.value; }}></label>
        <button class="btn primary" type="submit" data-claude-save ?disabled=${k.busy}>Save and test</button></form>
      <p class="status-note">Create a key at console.anthropic.com → API keys. It is kept encrypted on this PC only, never in the data folder.</p>`}
    ${k.msg ? html`<p class=${k.msg.bad ? 'form-error' : 'status-note'} data-claude-msg>${k.msg.text}</p>` : nothing}`;
}
