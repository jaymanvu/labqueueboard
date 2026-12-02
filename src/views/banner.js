import { html, nothing } from 'lit-html';
import { fmtClock } from '../core/format.js';

/** "Connection lost — last update hh:mm", or a not-reached-yet note after the 10 s loading limit. */
export function connectionBanner(state, { timedOut }) {
  const c = state.connection;
  if (!c.ok) {
    return c.lastUpdate
      ? html`<div class="banner" role="alert" data-banner>Connection lost — last update ${fmtClock(c.lastUpdate)}</div>`
      : html`<div class="banner" role="alert" data-banner>Can't reach the board. Check the network, then reload.</div>`;
  }
  if (timedOut && !c.lastUpdate) return html`<div class="banner info" role="status" data-banner>Still connecting to the board…</div>`;
  return nothing;
}
