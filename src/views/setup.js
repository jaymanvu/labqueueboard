// First-run and lock screens: data folder, how this PC is used, who you are, admin PIN.
import { html, nothing } from 'lit-html';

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

export function roleScreen({ onPick, current }) {
  const opt = (role, title, text) => html`<button class="role-opt ${current === role ? 'on' : ''}" data-role=${role} @click=${() => onPick(role)}>
    <strong>${title}</strong><span>${text}</span></button>`;
  return shell('How is this PC used?', html`
    <div class="role-opts">
      ${opt('team', 'Team member', 'See my tasks and the board, mark work complete, comment. Shared PCs ask "Who are you?".')}
      ${opt('admin', 'Admin', 'Add and route tasks, manage jobs, people and settings. Unlocked with the admin PIN.')}
      ${opt('tv', 'TV', 'Full-screen board, no controls. Leaving TV mode needs the admin PIN.')}
    </div>`);
}

export function whoScreen({ people, title = 'Who are you?', note, allowAdd, onPick, onAdd, onCancel }) {
  let draft = '';
  return shell(title, html`
    ${note ? html`<p>${note}</p>` : nothing}
    <div class="who-list">${people.map((p) => html`<button class="btn who" data-who=${p.id} @click=${() => onPick(p.id)}>${p.label}</button>`)}</div>
    ${people.length ? nothing : html`<p class="status-note">Nobody is on the People list yet.${allowAdd ? '' : ' Ask the admin to add you on the People tab.'}</p>`}
    ${allowAdd ? html`<div class="controls"><label class="field grow">Add my name<input name="newName" @input=${(e) => { draft = e.target.value; }}></label>
      <button class="btn small primary" data-add-me @click=${() => draft.trim() && onAdd(draft.trim())}>Add</button></div>` : nothing}
    ${onCancel ? html`<button class="link-btn" @click=${onCancel}>Cancel</button>` : nothing}`);
}

export function pinScreen({ mode, error, onSubmit, onCancel }) {
  const submit = (e) => {
    e.preventDefault();
    const f = e.target;
    onSubmit(f.pin.value, f.confirm ? f.confirm.value : null);
  };
  return shell(mode === 'set' ? 'Set the admin PIN' : 'Admin PIN', html`
    <p>${mode === 'set' ? 'Choose a 4–8 digit PIN. Anyone who knows it can use the admin screens on any PC.' : 'Enter the admin PIN to open the admin screens.'}</p>
    <form @submit=${submit} class="pin-form">
      <label class="big-field">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" autofocus></label>
      ${mode === 'set' ? html`<label class="big-field">Type it again<input name="confirm" type="password" inputmode="numeric" autocomplete="off"></label>` : nothing}
      ${error ? html`<p class="form-error" role="alert" data-pin-error>${error}</p>` : nothing}
      <div class="actions">${onCancel ? html`<button class="btn" type="button" @click=${onCancel}>Cancel</button>` : nothing}
        <button class="btn primary" type="submit" data-pin-submit>${mode === 'set' ? 'Set PIN' : 'Unlock'}</button></div>
    </form>`);
}

/** "This PC" panel: role, data folder, start with Windows, name reset on shared PCs. */
export function pcPanel({ config, version, onRole, onFolder, onToggle, onClose }) {
  return html`<div class="overlay" @click=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="pc-title" data-pc-menu>
      <div class="top"><h2 id="pc-title">This PC</h2><button class="btn small" @click=${onClose}>Close</button></div>
      <p class="status-note">Data folder: <strong>${config.folder || '—'}</strong> · app version ${version || '—'}</p>
      <div class="controls">
        <button class="btn" data-change-role @click=${onRole}>Change how this PC is used</button>
        <button class="btn" data-change-folder @click=${onFolder}>Change data folder…</button>
      </div>
      <label class="check"><input type="checkbox" data-start-windows .checked=${Boolean(config.startWithWindows)} @change=${(e) => onToggle('startWithWindows', e.target.checked)}> Start with Windows</label>
      ${config.role === 'team' ? html`<label class="check"><input type="checkbox" data-reset-name .checked=${config.resetTeamName !== false} @change=${(e) => onToggle('resetTeamName', e.target.checked)}> Shared PC: forget who is using it after 10 minutes without use</label>` : nothing}
    </div></div>`;
}
