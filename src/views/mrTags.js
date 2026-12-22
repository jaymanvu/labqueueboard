// "Print MR tags…" (the admin's and a technician's "<name> ▾" menu): print numbered measurement request tags, or save
// them as a PDF. The run is recorded in the data folder only once it was printed or saved, so the next run on any PC
// starts after it. Numbers that were printed before need "These replace lost or damaged tags" ticked.
import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { closeIcon } from './icons.js';
import { nameOf, panelNotice, saveErrorWords, outsideClick } from './shared.js';
import { fmtDay, fmtClock } from '../core/format.js';
import {
  MAX_SHEETS, TAGS_PER_SHEET, MR_PREFIX, MR_DIGITS, TAG_CSS, mrId, nextMrNumber, parseMrId, printedOverlap, runFor, sheetsHtml, tagHtml,
} from '../core/mrTags.js';

/** Open the dialog, starting at the next number no one has printed. */
export function openMrTags(ui, state) {
  ui.menu = null;
  // auto: the first number follows the next free number (another PC may print meanwhile) until someone types one.
  ui.mrTags = { start: String(nextMrNumber(state.mrBatches)), auto: true, sheets: '1', replace: false, busy: false, error: null, done: null };
}

const PROBLEM = {
  'bad-number': 'Enter the first MR number (1 or more).',
  'bad-sheets': `Choose 1 to ${MAX_SHEETS} sheets.`,
  'too-high': `MR numbers stop at ${mrId(10 ** MR_DIGITS - 1)}.`,
};

const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${fmtDay(d, { weekday: true })}, ${fmtClock(d)}`; };

/** The preview tag shows the number the run starts at (one tag, at its printed size). */
let previewCache = { n: null, html: '' };
function preview(n) {
  if (previewCache.n !== n) previewCache = { n, html: tagHtml(n) };
  return previewCache.html;
}

export function mrTagsDialog(ctx) {
  const { app, ui, draw } = ctx;
  const f = ui.mrTags;
  const state = app.state;
  const batches = state.mrBatches || [];
  const next = nextMrNumber(batches);
  if (f.auto && !f.busy) f.start = String(next);
  const from = parseMrId(f.start);
  const sheets = Number(f.sheets);
  const run = runFor({ from: from ?? NaN, sheets });
  const repeats = run.problem ? 0 : printedOverlap(batches, run.from, run.to);
  const blocked = Boolean(run.problem) || (repeats > 0 && !f.replace) || f.busy || !ctx.tags;
  const close = () => { ui.mrTags = null; draw(); };
  const set = (k) => (e) => { f[k] = e.target.value; if (k === 'start') f.auto = false; f.done = null; f.error = null; draw(); };

  async function output(mode) {
    if (blocked) return;
    f.busy = mode; f.error = null; f.done = null; draw();
    const name = `MR tags ${mrId(run.from)} to ${mrId(run.to)}.pdf`;
    let r;
    try {
      r = await ctx.tags.output({ html: sheetsHtml({ from: run.from, sheets: run.sheets }), mode, defaultName: name });
    } catch (e) {
      r = { ok: false, code: 'failed', message: String((e && e.message) || e) };
    }
    if (!r || !r.ok) {
      f.busy = false;
      if (r && r.code !== 'cancelled') f.error = `Couldn't ${mode === 'pdf' ? 'save the PDF' : 'print'}${r.message ? ` (${r.message})` : ''}. Nothing was recorded.`;
      draw();
      return;
    }
    try {
      await app.recordMrBatch({ from: run.from, sheets: run.sheets, replace: repeats > 0 });
      f.done = `${mode === 'pdf' ? 'Saved' : 'Sent to the printer'}: ${mrId(run.from)} to ${mrId(run.to)}${r.path ? ` (${r.path})` : ''}.`;
      f.start = String(nextMrNumber(app.state.mrBatches));
      f.auto = true;
      f.replace = false;
    } catch (e) {
      // The sheet is out, but no PC knows: say which numbers, so they can be recorded by printing them again later.
      f.error = `${mode === 'pdf' ? 'Saved' : 'Printed'} ${mrId(run.from)} to ${mrId(run.to)}, but this run wasn't recorded: ${saveErrorWords(e)}`;
    }
    f.busy = false;
    draw();
  }

  const recent = batches.slice(-5).reverse();
  return html`<div class="overlay" @click=${(e) => { if (outsideClick(e)) close(); }}>
    <div class="dialog mr-dialog" role="dialog" aria-modal="true" aria-labelledby="mr-title" data-dialog="mr-tags">
      <div class="top"><h2 id="mr-title">Print MR tags</h2><button class="icon-btn" aria-label="Close" title="Close (Esc)" data-cancel @click=${close}>${closeIcon}</button></div>
      ${panelNotice(ctx, { toast: false })}
      <p class="status-note">${TAGS_PER_SHEET} tags of 100 × 80 mm on each A4 sheet, each with its own number and QR code. The requester fills in one tag;
        for extra bags of the same request the lab adds tags with the first tag's number as Parent MR.</p>
      <div class="mr-body">
        <div class="mr-form">
          <div class="grid2">
            <label class="big-field">First MR number<span class="mr-num"><span aria-hidden="true">${MR_PREFIX}</span><input name="mr-start" inputmode="numeric" autocomplete="off" data-mr-start
              aria-describedby="mr-run" .value=${f.start} @input=${set('start')}
              @change=${() => { const n = parseMrId(f.start); if (n) { f.start = String(n); draw(); } }}></span></label>
            <label class="big-field">Sheets<input name="mr-sheets" type="number" min="1" max=${MAX_SHEETS} data-mr-sheets .value=${f.sheets} @input=${set('sheets')}></label>
          </div>
          <p class="mr-run" id="mr-run" data-mr-run>${run.problem
            ? html`<span class="form-error">${PROBLEM[run.problem]}</span>`
            : html`<strong>${mrId(run.from)} to ${mrId(run.to)}</strong> · ${run.count} tags on ${run.sheets} ${run.sheets === 1 ? 'sheet' : 'sheets'}`}</p>
          ${repeats ? html`<div class="note missing" data-mr-repeats role="status">
              <strong>${repeats === run.count ? 'All of these numbers were' : `${repeats} of these numbers were`} printed before.</strong>
              <span>The next new number is ${mrId(next)}. Print them again only to replace lost or damaged tags.</span>
              <label class="check"><input type="checkbox" data-mr-replace .checked=${f.replace} @change=${(e) => { f.replace = e.target.checked; draw(); }}> These replace lost or damaged tags</label>
              <button type="button" class="link-btn" data-mr-use-next @click=${() => { f.start = String(next); f.auto = true; f.replace = false; draw(); }}>Start at ${mrId(next)} instead</button>
            </div>` : nothing}
          ${f.error ? html`<p class="form-error" role="alert" data-mr-error>${f.error}</p>` : nothing}
          ${f.done ? html`<p class="mr-done" role="status" data-mr-done>${f.done} The next run starts at ${mrId(next)}.</p>` : nothing}
          <p class="status-note">In the print dialog choose A4 and 100% (actual size). Print one sheet first and check that a tag measures 100 × 80 mm.</p>
          <div class="actions mr-actions">
            <button class="btn primary" data-mr-print ?disabled=${blocked} @click=${() => output('print')}>${f.busy === 'print' ? 'Printing…' : 'Print…'}</button>
            <button class="btn" data-mr-pdf ?disabled=${blocked} @click=${() => output('pdf')}>${f.busy === 'pdf' ? 'Saving…' : 'Save as PDF…'}</button>
            <button class="btn" data-cancel-mr @click=${close}>Close</button>
          </div>
        </div>
        <figure class="mr-preview" aria-label="Preview of the first tag">
          <div class="mr-paper"><div class="mrs">${unsafeHTML(preview(run.problem ? next : run.from))}</div></div>
          <figcaption class="status-note">The first tag, at its printed size</figcaption>
        </figure>
      </div>
      <section class="mr-recent" data-mr-recent aria-label="Printed before">
        <h3>Printed before</h3>
        ${recent.length ? html`<ul>${recent.map((b) => html`<li data-mr-batch=${b.id}><strong>${mrId(b.from)} – ${mrId(b.to)}</strong>
            <span>${when(b.at)} · ${nameOf(state, b.by)}${b.reprint ? ' · reprint' : ''}</span></li>`)}</ul>`
          : html`<p class="status-note">No tags printed yet. The first run starts at ${mrId(1)}.</p>`}
      </section>
      <style>${TAG_CSS}</style>
    </div></div>`;
}
