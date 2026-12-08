import { html, nothing } from 'lit-html';
import { fmtClock } from '../core/format.js';

/**
 * Says plainly when the board may be out of date: a dead subscription, the PC offline, or (after
 * the 10 s loading limit) no live snapshot yet — instead of showing old data as if it were live.
 */
export function connectionBanner(state, { timedOut }) {
  const c = state.connection;
  const lost = c.lastUpdate ? `Can't reach the data folder — last update ${fmtClock(c.lastUpdate)}` : "Can't reach the data folder. Check the network or the server drive.";
  if (c.readOnly) return html`<div class="banner info" role="alert" data-banner>This board was updated by a newer version of the app — update this PC. Showing it read-only.</div>`;
  if (!c.ok || c.offline) return html`<div class="banner" role="alert" data-banner>${lost}</div>`;
  if (c.confirmed === false && timedOut) {
    return c.lastUpdate
      ? html`<div class="banner" role="alert" data-banner>${lost}</div>`
      : html`<div class="banner info" role="status" data-banner>Still connecting to the board…</div>`;
  }
  return nothing;
}
