import { html, nothing } from 'lit-html';
import { fmtClock } from '../core/format.js';
import { parseSnapshot, buildSnapshot } from '../core/backup.js';

/** Header text for the backup state, for any admin window. */
export function backupStatus(state, runnerStatus, hasDesktop, now = new Date()) {
  if (runnerStatus) {
    const { lastOk, lastError } = runnerStatus;
    if (lastError) return { bad: true, text: lastOk ? `Backup failed — last saved ${fmtClock(lastOk)}` : `Backup failed — ${lastError}` };
    if (lastOk) return { bad: false, text: `Backup saved ${fmtClock(lastOk)}` };
    return { bad: false, text: 'Starting backup…' };
  }
  const last = state.settings.lastBackupAt ? new Date(state.settings.lastBackupAt) : null;
  if (last && now - last > 24 * 3600000) return { bad: true, text: 'No backup in the last day — open the desktop app on the admin PC' };
  if (last) return { bad: false, text: `Last backup ${fmtClock(last)} (desktop app)` };
  if (state.settings.folder && !hasDesktop) return { bad: true, text: 'No backup yet — open the desktop app on the admin PC' };
  return { bad: false, text: 'Backups run from the desktop app on the admin PC' };
}

/** Settings tab: server folder, backup now, install the desktop app, storage, import a backup. */
export function settingsView(ctx) {
  const { app, ui, draw, run } = ctx;
  const state = app.state;
  const s = (ui.settings ||= { folder: state.settings.folder || '', importError: null, pending: null, installState: null });
  if (s.installState === null && ctx.desktop && !ctx.desktop.fs) {
    s.installState = 'checking';
    ctx.desktop.install.state().then((v) => { s.installState = v; draw(); }, () => { s.installState = 'unavailable'; draw(); });
  }
  const size = Math.round(JSON.stringify(buildSnapshot(state)).length / 1024);
  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const snap = parseSnapshot(await file.text());
    if (snap.error) { s.importError = snap.error; s.pending = null; } else { s.importError = null; s.pending = snap; }
    draw();
  }
  async function confirmImport() {
    const snap = s.pending;
    s.pending = null;
    ctx.importing = true; // hold folding and backups so a half-done import is never saved over a good backup
    if (ctx.runner) ctx.runner.pause();
    draw();
    try {
      await run(app.importSnapshot(snap));
    } finally {
      ctx.importing = false;
      if (ctx.runner) ctx.runner.resume();
    }
  }
  const install = ctx.desktop && ctx.desktop.install;
  return html`<div class="two-panels">
    <section class="panel">
      <div class="panel-head"><h2>Backup to the server folder</h2></div>
      <div class="controls">
        <label class="field grow">Folder path on this PC (e.g. S:\\Metrology\\Queue Board)
          <input name="folder" .value=${s.folder} @input=${(e) => { s.folder = e.target.value; }}></label>
        <button class="btn small primary" data-save-folder @click=${() => run(app.saveSettings({ folder: s.folder.trim() }))}>Save</button>
      </div>
      <p class="status-note ${ctx.backup.bad ? 'bad' : ''}" data-backup-status>${ctx.backup.text}</p>
      ${ctx.desktop && ctx.desktop.fs
        ? html`${ctx.needsPermission
            ? html`<button class="btn" data-allow @click=${ctx.allowFolderAccess}>Allow folder access</button>`
            : html`<button class="btn" data-backup-now @click=${() => ctx.runner && run(ctx.runner.runNow({ force: true }))}>Back up now</button>`}
          <p class="status-note">Saves within a minute of each change and every hour while this app is open, plus one dated copy a day (kept 90 days).</p>`
        : html`<p class="status-note">Backups are written by the installed desktop app on the admin PC (Claude desktop app → Install as app), which can reach the server folder.</p>
          ${install && s.installState === 'available' ? html`<button class="btn" data-install @click=${() => install.request().then(() => draw())}>Install as app</button>` : nothing}
          ${install && s.installState === 'installed' && install.open ? html`<button class="btn" data-install @click=${() => install.open()}>Open app</button>` : nothing}`}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Storage</h2></div>
      <p data-storage>${state.historyWeeks.length} weeks of history · about ${size} KB stored · history older than 12 months moves to the folder archive</p>
      <div class="panel-head"><h2>Restore from a backup</h2></div>
      <label class="field">Choose a backup file (queue-board.json or a dated copy)
        <input type="file" name="importFile" accept=".json,application/json" @change=${onFile}></label>
      ${s.importError ? html`<p class="form-error" role="alert" data-import-error>${s.importError}</p>` : nothing}
      ${s.pending ? html`<div class="confirm">Replace the whole board with the backup saved ${new Date(s.pending.savedAt).toLocaleString('en-GB')}?
        <button class="btn small danger" data-confirm-import @click=${confirmImport}>Replace board</button>
        <button class="btn small" @click=${() => { s.pending = null; draw(); }}>Cancel</button></div>` : nothing}
    </section>
  </div>`;
}
