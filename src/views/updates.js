// Auto-update (1.15.0): the line on the lead's and technicians' pages, and the part of "This PC" about it.
import { html, nothing } from 'lit-html';
import { fmtClock } from '../core/format.js';

/** "Version X is ready": shown until it is installed or put away (until the app starts again). */
export function updateNote(ctx) {
  const { ui, draw } = ctx;
  const u = ui.update;
  if (!u || !u.on || !(u.state === 'ready' || u.state === 'installing') || ui.updateHidden === u.next) return nothing;
  if (u.state === 'installing') return html`<div class="update-note" role="status" data-update-note><span>Installing version ${u.next}. The app opens again by itself.</span></div>`;
  return html`<div class="update-note" role="status" data-update-note>
    <span><strong>Version ${u.next} is ready.</strong> ${u.failed ? 'It could not be installed by itself on this PC.' : u.needsAdmin ? 'Installing it on this PC needs an administrator.' : 'It installs by itself when nobody is using this PC.'}</span>
    <button class="btn small primary" data-update-now @click=${() => ctx.installUpdate()}>Update now</button>
    <button class="btn small" data-update-later @click=${() => { ui.updateHidden = u.next; draw(); }}>Later</button></div>`;
}

export function updateRow({ update: u, version, checking = false, onCheck, onInstall }) {
  if (!u || !u.on) return nothing;
  const when = u.checkedAt ? fmtClock(new Date(u.checkedAt)) : null;
  const words = u.state === 'installing' ? `Installing ${u.next}…`
    : u.state === 'ready' ? (u.failed ? `Version ${u.next} could not be installed by itself. Try Update now.` : `Version ${u.next} is ready.${u.needsAdmin ? ' It needs an administrator.' : ' It installs when nobody is using this PC, or when the app is closed.'}`)
      : checking || !when ? 'Looking for a newer version…'
        : u.folderOk === false && !u.githubOk ? `Can’t look for updates: neither GitHub nor the update folder can be reached (${when}).`
          : u.folderOk === false ? `Can’t reach the update folder (${when}).` : `Version ${version} is the newest (checked ${when}).`;
  return html`<div class="update-row" data-update-row><strong>Updates</strong><p class="status-note" data-update-words role="status">${words}</p>
    <p class="status-note update-folder">Update folder: ${u.folder}</p>
    <div class="controls">${u.state === 'ready' ? html`<button class="btn primary" data-update-now-pc @click=${onInstall}>Update now</button>` : nothing}
      <button class="btn" data-update-check ?disabled=${checking || u.state === 'installing'} @click=${onCheck}>Check now</button></div></div>`;
}
