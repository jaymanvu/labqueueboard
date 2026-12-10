import { html, nothing } from 'lit-html';
import { parseSnapshot, buildSnapshot, snapshotCounts, restoreChanges } from '../core/backup.js';
import { validPin } from '../core/pin.js';
import { fmtClock } from '../core/format.js';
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
  const savedAt = (iso) => (iso ? `${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${fmtClock(new Date(iso))}` : 'an unknown time');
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
  return html`<div class="two-panels">
    <section class="panel">
      <div class="panel-head"><h2>Data folder and backups</h2></div>
      <p>Data folder on this PC: <strong data-folder>${ctx.config.folder}</strong></p>
      <p class="status-note ${ctx.backup.bad ? 'bad' : ''}" data-backup-status>${ctx.backup.text}</p>
      <p class="status-note">Every day one PC saves a dated copy in <code>backups/</code> (kept 90 days) and moves history older than 12 months to <code>archive/</code>. Admin PCs also keep the last 14 copies on their own disk.</p>
      <button class="btn small" data-open-pc @click=${ctx.openPcMenu}>Change folder or how this PC is used…</button>
      <div class="panel-head"><h2>Restore from a backup</h2></div>
      <h3 class="sub-head">In the data folder</h3>
      ${s.backups.length ? html`<div class="list" data-backup-list>${s.backups.slice(0, 14).map((b) => html`<div class="list-row"><span class="grow" data-backup-label>${b.label}</span>
        <button class="btn small" data-restore=${b.name} @click=${() => pickBackup(b)}>Restore…</button></div>`)}</div>` : html`<p class="empty">No daily backups yet.</p>`}
      ${s.local ? html`<h3 class="sub-head">This PC's copies</h3>
        <p class="status-note" data-local-dir>The last 14 daily copies this admin PC keeps on its own disk${s.local.dir ? html`, in <code>${s.local.dir}</code>` : ''}, in case the data folder is lost.</p>
        ${s.local.list.length ? html`<div class="list" data-local-backups>${s.local.list.map((b) => html`<div class="list-row"><span class="grow">${b.label}</span>
          <button class="btn small" data-restore-local=${b.name} @click=${() => pickBackup(b, { local: true })}>Restore…</button></div>`)}</div>`
          : html`<p class="empty" data-no-local>No copies on this PC yet.</p>`}` : nothing}
      ${s.restoreError ? html`<p class="form-error" role="alert" data-import-error>${s.restoreError}</p>` : nothing}
      ${s.restored ? html`<p class="status-note" data-restored>Board restored from ${s.restored.label}. The board as it was before is kept in the list above ("saved before a restore") if you need to go back.</p>` : nothing}
      ${s.pending ? html`<div class="restore-confirm" data-restore-confirm>
        <p><strong>Replace the whole board with the backup from ${savedAt(s.pending.snap.savedAt)}?</strong></p>
        <p data-restore-counts>The backup holds ${counts(snapshotCounts(s.pending.snap))}.<br>The board now holds ${counts(snapshotCounts(buildSnapshot(state)))}.</p>
        <ul class="restore-changes" data-restore-changes>${restoreChanges(s.pending.snap, state).map((line) => html`<li>${line}</li>`)}</ul>
        <p>Anything added, changed, commented on or completed since the backup is replaced. A copy of the board as it is now is saved first, so you can go back. The admin PIN stays as it is.</p>
        <div class="confirm"><button class="btn small danger" data-confirm-import @click=${confirmRestore}>Replace board</button>
          <button class="btn small" data-cancel-import @click=${() => { s.pending = null; draw(); }}>Cancel</button></div></div>` : nothing}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Admin PIN</h2></div>
      <form class="pin-form" @submit=${changePin}>
        <label class="field">Current PIN<input name="oldPin" type="password" inputmode="numeric" autocomplete="off"></label>
        <label class="field">New PIN<input name="newPin" type="password" inputmode="numeric" autocomplete="off"></label>
        <label class="field">New PIN again<input name="confirm" type="password" inputmode="numeric" autocomplete="off"></label>
        ${s.pinMsg ? html`<p class=${s.pinMsg.bad ? 'form-error' : 'status-note'} data-pin-msg>${s.pinMsg.text}</p>` : nothing}
        <button class="btn small primary" type="submit" data-change-pin>Change PIN</button>
      </form>
      <div class="panel-head"><h2>Storage</h2></div>
      <p data-storage>${state.historyWeeks.length} weeks of history · about ${size} KB on the board</p>
    </section>
  </div>`;
}
