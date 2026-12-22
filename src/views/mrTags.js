// "Print MR tags…" and "Print production QR codes…" (the admin's and a technician's "<name> ▾" menu): print numbered
// measurement request tags, or the QR stickers for production's own tags, or save them as a PDF. Each has its own number
// series (SERIES in core/mrTags.js). The run is recorded in the data folder only once it was printed or saved, so the
// next run on any PC starts after it. Numbers that were printed before need "These replace lost or damaged …" ticked.
import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { closeIcon } from './icons.js';
import { nameOf, panelNotice, saveErrorWords, outsideClick } from './shared.js';
import { fmtDay, fmtClock } from '../core/format.js';
import {
  MAX_SHEETS, MAX_MR, SERIES, STICKER_CSS, STICKER_MM, TAG_CSS, kindOfNumber, nextMrNumber, parseMrId, printedOverlap, runFor,
  sheetsHtml, stickerHtml, stickerSheetsHtml, tagHtml, tagNumber,
} from '../core/mrTags.js';

/** What the window says and prints for each series. */
const KINDS = {
  mr: {
    title: 'Print MR tags', first: 'First MR number', one: 'tag', many: 'tags', file: 'MR tags', css: TAG_CSS, html: tagHtml, sheets: sheetsHtml, size: '100 × 80 mm',
    intro: (per) => `${per} tags of 100 × 80 mm on each A4 sheet, each with its own number and QR code. The requester fills in one tag; for extra bags of the same request the lab adds tags with the first tag's number as Parent MR.`,
  },
  prd: {
    title: 'Print production QR codes', first: 'First PRD number', one: 'code', many: 'codes', file: 'Production codes', css: STICKER_CSS, html: stickerHtml, sheets: stickerSheetsHtml, size: `${STICKER_MM.w} × ${STICKER_MM.h} mm`,
    intro: (per) => `${per} QR codes of ${STICKER_MM.w} × ${STICKER_MM.h} mm on each A4 sheet, for first-off, in-process and last-off checks. Stick one on production's own CMM Request tag, anywhere that doesn't cover the writing. Their PRD numbers are separate from the MR tags' numbers.`,
  },
};

/** Open the dialog for a series, starting at the next number no one has printed. */
export function openMrTags(ui, state, kind = 'mr') {
  ui.menu = null;
  // auto: the first number follows the next free number (another PC may print meanwhile) until someone types one.
  ui.mrTags = { kind, start: String(nextMrNumber(state[SERIES[kind].collection])), auto: true, sheets: '1', replace: false, busy: false, error: null, done: null };
}

const problemWords = (code, series) => ({
  'bad-number': `Enter the first ${series.prefix.slice(0, -1)} number (1 or more).`,
  'bad-sheets': `Choose 1 to ${MAX_SHEETS} sheets.`,
  'too-high': `${series.prefix.slice(0, -1)} numbers stop at ${series.id(MAX_MR)}.`,
}[code]);

const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${fmtDay(d, { weekday: true })}, ${fmtClock(d)}`; };

/** The number typed ("61", "MR-000061"), or null; a number of the other series isn't one of this one's. */
function typedNumber(text, kind) {
  const full = tagNumber(text, kind);
  return full && kindOfNumber(full) === kind ? parseMrId(full.replace(/^\D+/, '')) : null;
}

/** The preview shows the number the run starts at (one tag or code, at its printed size). */
let previewCache = { key: null, html: '' };
function preview(kind, n) {
  const key = `${kind}${n}`;
  if (previewCache.key !== key) previewCache = { key, html: KINDS[kind].html(n) };
  return previewCache.html;
}

export function mrTagsDialog(ctx) {
  const { app, ui, draw } = ctx;
  const f = ui.mrTags;
  const state = app.state;
  const kind = f.kind || 'mr';
  const series = SERIES[kind];
  const K = KINDS[kind];
  const batches = state[series.collection] || [];
  const next = nextMrNumber(batches);
  if (f.auto && !f.busy) f.start = String(next);
  const from = typedNumber(f.start, kind);
  const sheets = Number(f.sheets);
  const run = runFor({ from: from ?? NaN, sheets, perSheet: series.perSheet });
  const repeats = run.problem ? 0 : printedOverlap(batches, run.from, run.to);
  const blocked = Boolean(run.problem) || (repeats > 0 && !f.replace) || f.busy || !ctx.tags;
  const close = () => { ui.mrTags = null; draw(); };
  const set = (k) => (e) => { f[k] = e.target.value; if (k === 'start') f.auto = false; f.done = null; f.error = null; draw(); };

  async function output(mode) {
    if (blocked) return;
    f.busy = mode; f.error = null; f.done = null; draw();
    const name = `${K.file} ${series.id(run.from)} to ${series.id(run.to)}.pdf`;
    let r;
    try {
      r = await ctx.tags.output({ html: K.sheets({ from: run.from, sheets: run.sheets }), mode, defaultName: name });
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
      await app.recordMrBatch({ from: run.from, sheets: run.sheets, replace: repeats > 0, kind });
      f.done = `${mode === 'pdf' ? 'Saved' : 'Sent to the printer'}: ${series.id(run.from)} to ${series.id(run.to)}${r.path ? ` (${r.path})` : ''}.`;
      f.start = String(nextMrNumber(app.state[series.collection]));
      f.auto = true;
      f.replace = false;
    } catch (e) {
      // The sheet is out, but no PC knows: say which numbers, so they can be recorded by printing them again later.
      f.error = `${mode === 'pdf' ? 'Saved' : 'Printed'} ${series.id(run.from)} to ${series.id(run.to)}, but this run wasn't recorded: ${saveErrorWords(e)}`;
    }
    f.busy = false;
    draw();
  }

  const recent = batches.slice(-5).reverse();
  return html`<div class="overlay" @click=${(e) => { if (outsideClick(e)) close(); }}>
    <div class="dialog mr-dialog" role="dialog" aria-modal="true" aria-labelledby="mr-title" data-dialog=${kind === 'prd' ? 'prd-codes' : 'mr-tags'}>
      <div class="top"><h2 id="mr-title">${K.title}</h2><button class="icon-btn" aria-label="Close" title="Close (Esc)" data-cancel @click=${close}>${closeIcon}</button></div>
      ${panelNotice(ctx, { toast: false })}
      <p class="status-note">${K.intro(series.perSheet)}</p>
      <div class="mr-body">
        <div class="mr-form">
          <div class="grid2">
            <label class="big-field">${K.first}<span class="mr-num"><span aria-hidden="true">${series.prefix}</span><input name="mr-start" inputmode="numeric" autocomplete="off" data-mr-start
              aria-describedby="mr-run" .value=${f.start} @input=${set('start')}
              @change=${() => { const n = typedNumber(f.start, kind); if (n) { f.start = String(n); draw(); } }}></span></label>
            <label class="big-field">Sheets<input name="mr-sheets" type="number" min="1" max=${MAX_SHEETS} data-mr-sheets .value=${f.sheets} @input=${set('sheets')}></label>
          </div>
          <p class="mr-run" id="mr-run" data-mr-run>${run.problem
            ? html`<span class="form-error">${problemWords(run.problem, series)}</span>`
            : html`<strong>${series.id(run.from)} to ${series.id(run.to)}</strong> · ${run.count} ${K.many} on ${run.sheets} ${run.sheets === 1 ? 'sheet' : 'sheets'}`}</p>
          ${repeats ? html`<div class="note missing" data-mr-repeats role="status">
              <strong>${repeats === run.count ? 'All of these numbers were' : `${repeats} of these numbers were`} printed before.</strong>
              <span>The next new number is ${series.id(next)}. Print them again only to replace lost or damaged ${K.many}.</span>
              <label class="check"><input type="checkbox" data-mr-replace .checked=${f.replace} @change=${(e) => { f.replace = e.target.checked; draw(); }}> These replace lost or damaged ${K.many}</label>
              <button type="button" class="link-btn" data-mr-use-next @click=${() => { f.start = String(next); f.auto = true; f.replace = false; draw(); }}>Start at ${series.id(next)} instead</button>
            </div>` : nothing}
          ${f.error ? html`<p class="form-error" role="alert" data-mr-error>${f.error}</p>` : nothing}
          ${f.done ? html`<p class="mr-done" role="status" data-mr-done>${f.done} The next run starts at ${series.id(next)}.</p>` : nothing}
          <p class="status-note">In the print dialog choose A4 and 100% (actual size). Print one sheet first and check that a ${K.one} measures ${K.size}.</p>
          <div class="actions mr-actions">
            <button class="btn primary" data-mr-print ?disabled=${blocked} @click=${() => output('print')}>${f.busy === 'print' ? 'Printing…' : 'Print…'}</button>
            <button class="btn" data-mr-pdf ?disabled=${blocked} @click=${() => output('pdf')}>${f.busy === 'pdf' ? 'Saving…' : 'Save as PDF…'}</button>
            <button class="btn" data-cancel-mr @click=${close}>Close</button>
          </div>
        </div>
        <figure class="mr-preview" aria-label=${`Preview of the first ${K.one}`}>
          <div class="mr-paper"><div class="mrs">${unsafeHTML(preview(kind, run.problem ? next : run.from))}</div></div>
          <figcaption class="status-note">The first ${K.one}, at its printed size</figcaption>
        </figure>
      </div>
      <section class="mr-recent" data-mr-recent aria-label="Printed before">
        <h3>Printed before</h3>
        ${recent.length ? html`<ul>${recent.map((b) => html`<li data-mr-batch=${b.id}><strong>${series.id(b.from)} – ${series.id(b.to)}</strong>
            <span>${when(b.at)} · ${nameOf(state, b.by)}${b.reprint ? ' · reprint' : ''}</span></li>`)}</ul>`
          : html`<p class="status-note">No ${K.many} printed yet. The first run starts at ${series.id(1)}.</p>`}
      </section>
      <style>${K.css}</style>
    </div></div>`;
}
