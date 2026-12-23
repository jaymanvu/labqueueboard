// First-run and lock screens: data folder, how this PC is used, who you are, admin PIN.
import { updateRow } from './updates.js';
import { html, nothing } from 'lit-html';
import { outsideClick } from './shared.js';
import { closeIcon } from './icons.js';

const shell = (title, body) => html`<div class="setup"><div class="setup-card">
  <div class="setup-brand">Lab Queue Board</div><h1>${title}</h1>${body}</div></div>`;

export function folderScreen({ folder, error, busy, onPick, onCancel = null }) {
  return shell('Choose the data folder', html`
    <p>Pick the shared folder on the work server that holds (or will hold) the board. Every PC in the lab points at the same folder.</p>
    ${folder ? html`<p class="status-note">Current: <strong>${folder}</strong></p>` : nothing}
    ${error ? html`<p class="form-error" role="alert" data-folder-error>${error}</p>` : nothing}
    <div class="actions">${onCancel ? html`<button class="btn" data-cancel-folder ?disabled=${busy} @click=${onCancel}>Back to the board</button>` : nothing}
    <button class="btn primary" data-pick-folder ?disabled=${busy} @click=${onPick}>Choose folder…</button></div>`);
}

export function waitingScreen({ folder, onPick }) {
  return shell('Waiting for the data folder', html`
    <p>Can't reach <strong>${folder}</strong> yet. This PC keeps trying every 10 seconds — check the network or that the server drive is connected.</p>
    <button class="btn" data-pick-folder @click=${onPick}>Choose a different folder…</button>`);
}

export function roleScreen({ onPick, current, onCancel = null, cancelLabel = 'Back to the board' }) {
  const opt = (role, title, text) => html`<button class="role-opt ${current === role ? 'on' : ''}" data-role=${role} @click=${() => onPick(role)}>
    <strong>${title}</strong><span>${text}</span></button>`;
  return shell('How is this PC used?', html`
    <div class="role-opts">
      ${opt('team', 'Team member', 'Run the queue: add, assign, move, start and finish work, comment, mark a machine down. Shared PCs ask "Who are you?".')}
      ${opt('admin', 'Admin', 'Everything a team member does, plus setup: jobs, people, lab hours, planned down time and settings. Unlocked with the admin PIN.')}
      ${opt('tv', 'TV', 'Full-screen board, no controls. It starts with Windows, so the TV comes back by itself after a restart. To leave TV mode later: move the mouse or tap the screen, then Exit TV mode (needs the admin PIN). A TV plugged into a PC that people also work on? Use This PC → Open TV window instead.')}
    </div>
    ${onCancel ? html`<div class="actions"><button class="btn" data-cancel-role @click=${onCancel}>${cancelLabel}</button></div>` : nothing}`);
}

/**
 * "Who are you?" name picker. Drawn as a dialog over the board (not as a page of its own), so it is
 * always in view wherever the page is scrolled. onCancel null: a name must be picked (admin first run).
 */
export function whoScreen({ people, title = 'Who are you?', note, allowAdd, onPick, onAdd, onCancel }) {
  let draft = '';
  return html`<div class="overlay" @click=${(e) => { if (onCancel && outsideClick(e)) onCancel(); }}>
    <div class="dialog who-dialog" role="dialog" aria-modal="true" aria-labelledby="who-title" data-who-dialog>
      <div class="top"><h2 id="who-title">${title}</h2>${onCancel ? html`<button class="btn small" data-cancel-who @click=${onCancel}>Cancel</button>` : nothing}</div>
      ${note ? html`<p class="who-note" data-who-note>${note}</p>` : nothing}
      <div class="who-list">${people.map((p) => html`<button class="btn who" data-who=${p.id} @click=${() => onPick(p.id)}>${p.label}</button>`)}</div>
      ${allowAdd ? html`${people.length ? nothing : html`<p class="status-note" data-no-names>No names yet: add yours below.</p>`}
        <div class="controls"><label class="field grow">Add my name<input name="newName" @input=${(e) => { draft = e.target.value; }}
          @keydown=${(e) => { if (e.key === 'Enter' && draft.trim()) onAdd(draft.trim()); }}></label>
        <button class="btn small primary" data-add-me @click=${() => draft.trim() && onAdd(draft.trim())}>Add</button></div>`
        : people.length
          ? html`<p class="status-note" data-not-listed>Not on the list? Ask the lab lead to add you (their name menu → People & reasons).</p>`
          : html`<p class="status-note" data-not-listed>No names yet. The admin adds people under People & reasons; they appear here as soon as they're added.</p>`}
    </div></div>`;
}

/**
 * Admin PIN: set it (first admin) or enter it. message: why the PIN is asked for (default: to open the
 * admin screens). onSwitchRole: offer "Use this PC as Team or TV instead" — a role with fewer rights,
 * so it needs no PIN (for a PC that chose Admin by mistake).
 */
/** Said on every PIN prompt (usability pass 1, #1): what to do about a forgotten PIN. */
const FORGOT_PIN = html`<p class="status-note forgot-pin" data-forgot-pin>Forgot the PIN? Whoever set up the lab can clear it in the shared data folder
  (see "Forgotten PIN" in the app's README), and the next Admin PC sets a new one.</p>`;

export function pinScreen({ mode, error, message, onSubmit, onCancel, onSwitchRole = null, switchWords = 'Chose Admin by mistake?' }) {
  const submit = (e) => {
    e.preventDefault();
    const f = e.target;
    onSubmit(f.pin.value, f.confirm ? f.confirm.value : null);
  };
  const text = message || (mode === 'set'
    ? 'Choose a 4–8 digit PIN. Anyone who knows it can use the admin screens on any PC.'
    : 'Enter the admin PIN to open the admin screens.');
  return shell(mode === 'set' ? 'Set the admin PIN' : 'Admin PIN', html`
    <p data-pin-message>${text}</p>
    ${mode === 'set' ? html`<p class="status-note" data-pin-whole-lab><strong>This PIN will be the admin PIN for the whole lab.</strong></p>` : nothing}
    <form @submit=${submit} class="pin-form">
      <label class="big-field">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" autofocus></label>
      ${mode === 'set' ? html`<label class="big-field">Type it again<input name="confirm" type="password" inputmode="numeric" autocomplete="off"></label>` : nothing}
      ${error ? html`<p class="form-error" role="alert" data-pin-error>${error}</p>` : nothing}
      <div class="actions">${onCancel ? html`<button class="btn" type="button" @click=${onCancel}>Cancel</button>` : nothing}
        <button class="btn primary" type="submit" data-pin-submit>${mode === 'set' ? 'Set PIN' : 'Unlock'}</button></div>
    </form>
    ${onSwitchRole ? html`<p class="status-note switch-role">${switchWords}
      <button class="link-btn" type="button" data-switch-role @click=${onSwitchRole}>Use this PC as Team or TV instead</button></p>` : nothing}
    ${mode === 'set' ? nothing : FORGOT_PIN}`);
}

/**
 * Ctrl+Shift+Q on the TV: the admin PIN to leave TV mode, dark and large like the board. Cancel (or
 * Esc, or a minute without typing — main.js) goes back to the board.
 */
export function tvExitScreen({ error, onSubmit, onCancel }) {
  const submit = (e) => { e.preventDefault(); onSubmit(e.target.pin.value); };
  return html`<div class="tv tv-pin" data-tv-pin>
    <div class="tv-pin-card" role="dialog" aria-modal="true" aria-labelledby="tv-pin-title">
      <h1 id="tv-pin-title">Leave TV mode?</h1>
      <p data-pin-message>Enter the admin PIN to leave TV mode and change how this PC is used.</p>
      <form @submit=${submit} class="pin-form">
        <label class="big-field">Admin PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" autofocus></label>
        ${error ? html`<p class="form-error" role="alert" data-pin-error>${error}</p>` : html`<p class="form-error"></p>`}
        <div class="actions"><button class="btn" type="button" data-pin-cancel @click=${onCancel}>Cancel — back to the board</button>
          <button class="btn primary" type="submit" data-pin-submit>Leave TV mode</button></div>
      </form>
      <p class="tv-pin-note">The board comes back by itself after a minute without typing.</p>
      <p class="tv-pin-note" data-forgot-pin>Forgot the PIN? Whoever set up the lab can clear it in the shared data folder (see "Forgotten PIN" in the app's README).</p>
    </div></div>`;
}

/** "This PC" panel: role, data folder, start with Windows, pop-up notifications, name reset on shared PCs. */
export function pcPanel({ config, version, needsPin = false, onRole, onFolder, onToggle, onClose, tvWindow = null, updates = null }) {
  return html`<div class="overlay" @click=${(e) => { if (outsideClick(e)) onClose(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="pc-title" data-pc-menu>
      <div class="top"><h2 id="pc-title">This PC</h2><button class="icon-btn" aria-label="Close" title="Close (Esc)" @click=${onClose}>${closeIcon}</button></div>
      <p class="status-note">Data folder: <strong>${config.folder || '—'}</strong> · app version ${version || '—'}</p>
      <div class="controls">
        <button class="btn" data-change-role @click=${onRole}>Change how this PC is used${needsPin ? html` <span class="muted">(needs the admin PIN)</span>` : nothing}</button>
        <button class="btn" data-change-folder @click=${onFolder}>Change data folder…${needsPin ? html` <span class="muted">(needs the admin PIN)</span>` : nothing}</button>
      </div>
      ${tvWindow ? html`<div class="tv-window-row" data-tv-window-row>
        ${tvWindow.open
          ? html`<button class="btn" data-tv-window-close @click=${tvWindow.onClose}>Close TV window</button><span class="status-note">The TV window is open.</span>`
          : html`<button class="btn" data-tv-window-open @click=${tvWindow.onOpen}>Open TV window</button>`}
        <p class="status-note">For a TV plugged into this PC: drag the window onto the TV, then double-click it (or press F11) for full screen.
          It reopens there when the app starts.</p></div>` : nothing}
      ${updates ? updateRow(updates) : nothing}
      <label class="check"><input type="checkbox" data-start-windows .checked=${Boolean(config.startWithWindows)} @change=${(e) => onToggle('startWithWindows', e.target.checked)}> Start with Windows</label>
      ${config.role === 'admin' || config.role === 'team' ? html`<div class="check-row"><label class="check"><input type="checkbox" data-notifications .checked=${Boolean(config.notifications)} @change=${(e) => onToggle('notifications', e.target.checked)}> Show pop-up notifications</label>
        <span class="q" tabindex="0" role="note" aria-label="Which pop-ups" data-notifications-hint>?<span class="tip" role="tooltip">For the person using this PC: work newly given to you, new comments on your cards (and cards you added), urgent work on a machine where you are running a job, ${config.role === 'admin' ? 'and, on this admin PC, any machine marked down and any job that becomes At risk or Late' : 'a machine marked down while it has your jobs, and your jobs becoming At risk or Late'}. Click one to open the card.</span></span></div>` : nothing}
      ${config.role === 'team' ? html`<label class="check"><input type="checkbox" data-reset-name .checked=${config.resetTeamName !== false} @change=${(e) => onToggle('resetTeamName', e.target.checked)}> Shared PC: forget who is using it after 10 minutes without use</label>` : nothing}
    </div></div>`;
}
