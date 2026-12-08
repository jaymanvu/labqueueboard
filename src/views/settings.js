import { html, nothing } from 'lit-html';
import { parseSnapshot, buildSnapshot } from '../core/backup.js';
import { validPin } from '../core/pin.js';
export { backupStatus } from '../app/backupStatus.js';

/** Settings tab: data folder and backups, restore, admin PIN, storage. */
export function settingsView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const s = (ui.settings ||= { backups: null, restoreError: null, pending: null, pinMsg: null });
  if (s.backups === null) {
    s.backups = [];
    ctx.listBackups().then((list) => { s.backups = list; draw(); }, () => { s.backups = []; draw(); });
  }
  const size = Math.round(JSON.stringify(buildSnapshot(state)).length / 1024);
  async function pickBackup(name) {
    const snap = parseSnapshot(await ctx.readBackup(name));
    if (snap.error) { s.restoreError = snap.error; s.pending = null; } else { s.restoreError = null; s.pending = { name, snap }; }
    draw();
  }
  async function confirmRestore() {
    const { snap } = s.pending;
    s.pending = null;
    ctx.importing = true; // hold the fold and backups so a half-done restore is never backed up
    draw();
    try { await run(app.importSnapshot(snap)); } finally { ctx.importing = false; }
  }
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
      ${s.backups.length ? html`<div class="list">${s.backups.slice(0, 14).map((n) => html`<div class="list-row"><span class="grow">${n.replace(/^board-|\.json$/g, '')}</span>
        <button class="btn small" data-restore=${n} @click=${() => pickBackup(n)}>Restore…</button></div>`)}</div>` : html`<p class="empty">No daily backups yet.</p>`}
      ${s.restoreError ? html`<p class="form-error" role="alert" data-import-error>${s.restoreError}</p>` : nothing}
      ${s.pending ? html`<div class="confirm">Replace the whole board with the backup from ${s.pending.name.replace(/^board-|\.json$/g, '')}?
        <button class="btn small danger" data-confirm-import @click=${confirmRestore}>Replace board</button>
        <button class="btn small" @click=${() => { s.pending = null; draw(); }}>Cancel</button></div>` : nothing}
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
