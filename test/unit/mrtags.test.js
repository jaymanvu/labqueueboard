import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';
import {
  mrId, parseMrId, nextMrNumber, printedOverlap, runFor, normalizeBatches, sheetsHtml, tagHtml, qrSvg, MAX_SHEETS,
} from '../../src/core/mrTags.js';

const now = () => new Date('2026-12-02T09:00:00Z');

async function apps() {
  const store = createMemoryAdapter();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  const nobody = createApp({ store, me: { userId: null }, role: 'team', now });
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now });
  await Promise.all([admin.ready, team.ready, nobody.ready, tv.ready]);
  return { store, admin, team, nobody, tv };
}

test('MR numbers: six digits with the MR- prefix, read back from what people type', () => {
  assert.equal(mrId(1), 'MR-000001');
  assert.equal(mrId(123456), 'MR-123456');
  assert.equal(parseMrId('MR-000123'), 123);
  assert.equal(parseMrId(' mr 42 '), 42);
  assert.equal(parseMrId('61'), 61);
  for (const bad of ['', 'MR-', '0', 'abc', '1234567', '12.5', null]) assert.equal(parseMrId(bad), null, String(bad));
});

test('a run is whole sheets of 6 tags, 1 to 20 sheets, never past MR-999999', () => {
  assert.deepEqual(runFor({ from: 61, sheets: 2 }), { from: 61, to: 72, sheets: 2, count: 12 });
  assert.equal(runFor({ from: 0, sheets: 1 }).problem, 'bad-number');
  assert.equal(runFor({ from: 1, sheets: 0 }).problem, 'bad-sheets');
  assert.equal(runFor({ from: 1, sheets: MAX_SHEETS + 1 }).problem, 'bad-sheets');
  assert.equal(runFor({ from: 999996, sheets: 1 }).problem, 'too-high');
  assert.equal(runFor({ from: 999994, sheets: 1 }).to, 999999);
});

test('the next number is past every run; repeats are counted once even when runs overlap', () => {
  const runs = normalizeBatches([
    { id: 'b', data: { from: 7, to: 12, at: '2026-12-02T10:00:00Z' } },
    { id: 'a', data: { from: 1, to: 6, at: '2026-12-01T10:00:00Z' } },
    { id: 'r', data: { from: 3, to: 8, at: '2026-12-03T10:00:00Z' } },
    { id: 'junk', data: { from: 'x', to: 3 } },
  ]);
  assert.deepEqual(runs.map((b) => b.id), ['a', 'b', 'r']);
  assert.equal(nextMrNumber([]), 1);
  assert.equal(nextMrNumber(runs), 13);
  assert.equal(printedOverlap(runs, 13, 18), 0);
  assert.equal(printedOverlap(runs, 10, 15), 3);
  assert.equal(printedOverlap(runs, 1, 12), 12);
});

test('the sheet: 6 tags a page with their own numbers and QR codes, Parent MR boxes and every field', () => {
  const doc = sheetsHtml({ from: 61, sheets: 2 });
  assert.ok(doc.startsWith('<!DOCTYPE html>'));
  assert.match(doc, /@page\{size:A4 portrait;margin:0\}/);
  const ids = [...doc.matchAll(/data-mr="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, Array.from({ length: 12 }, (_, i) => mrId(61 + i)));
  assert.equal((doc.match(/class="mt-sheet"/g) || []).length, 2);
  assert.doesNotMatch(doc, /<script/i, 'the sheet is laid out with scripts off');
  const tag = tagHtml(5);
  for (const field of ['Job number', '# of shots', '# of parts', 'Requester', 'Date run', 'Date dropped off', 'Reason', 'Parent MR']) assert.ok(tag.includes(field), field);
  assert.equal((tag.match(/<i><\/i>/g) || []).length >= 6, true, 'six digit boxes');
  assert.match(qrSvg('MR-000005'), /^<svg viewBox="0 0 25 25"/); // version 1 code (21 modules) + quiet zone
});

test('admin and technicians record print runs; the next run on any PC starts after them', async () => {
  const { admin, team } = await apps();
  const r1 = await admin.recordMrBatch({ from: 1, sheets: 1 });
  assert.deepEqual([r1.from, r1.to, r1.repeats], [1, 6, 0]);
  const r2 = await team.recordMrBatch({ from: 7, sheets: 2 });
  assert.deepEqual([r2.from, r2.to], [7, 18]);
  for (const app of [admin, team]) assert.equal(nextMrNumber(app.state.mrBatches), 19);
  const doc = team.state.mrBatches.find((b) => b.id === r2.id);
  assert.equal(doc.by, 'alex');
  assert.equal(doc.prefix, 'MR-');
  assert.equal(doc.reprint, false);
});

test('repeating printed numbers needs replace, and is marked as a reprint', async () => {
  const { admin, team } = await apps();
  await admin.recordMrBatch({ from: 1, sheets: 2 });
  await assert.rejects(() => team.recordMrBatch({ from: 7, sheets: 1 }), /mr-repeats/);
  const r = await team.recordMrBatch({ from: 7, sheets: 1, replace: true });
  assert.equal(r.repeats, 6);
  assert.equal(team.state.mrBatches.find((b) => b.id === r.id).reprint, true);
  assert.equal(nextMrNumber(team.state.mrBatches), 13);
});

test('the TV and a team PC with no name chosen can\'t record a run; bad runs are refused', async () => {
  const { admin, nobody, tv } = await apps();
  await assert.rejects(() => tv.recordMrBatch({ from: 1, sheets: 1 }), /not-allowed/);
  await assert.rejects(() => nobody.recordMrBatch({ from: 1, sheets: 1 }), /no-person/);
  await assert.rejects(() => admin.recordMrBatch({ from: 1, sheets: 99 }), /bad-sheets/);
  assert.equal(admin.state.mrBatches.length, 0);
});

test('backups keep the print runs; a restore adds them back and never removes newer runs', async () => {
  const { admin } = await apps();
  await admin.recordMrBatch({ from: 1, sheets: 1 });
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(admin.state)));
  assert.equal(snap.mrBatches.length, 1);
  await admin.recordMrBatch({ from: 7, sheets: 1 }); // printed after the backup
  await admin.importSnapshot(snap);
  assert.equal(admin.state.mrBatches.length, 2);
  assert.equal(nextMrNumber(admin.state.mrBatches), 13);
  // An older backup without print runs restores, and keeps the current runs.
  const old = parseSnapshot(JSON.stringify({ ...buildSnapshot(admin.state), mrBatches: undefined }));
  assert.equal(old.mrBatches, undefined);
  await admin.importSnapshot(old);
  assert.equal(admin.state.mrBatches.length, 2);
  assert.match(parseSnapshot(JSON.stringify({ ...buildSnapshot(admin.state), mrBatches: [{ id: 'x' }] })).error, /MR tag print run/);
});

test('production codes: their own numbers, 72 stickers a sheet, kept apart from the MR tags and in the backups', async () => {
  const { SERIES, tagNumber, kindOfNumber, stickerSheetsHtml } = await import('../../src/core/mrTags.js');
  assert.deepEqual([tagNumber('PRD-000001'), tagNumber('prd 7'), tagNumber('7', 'prd'), tagNumber('7'), tagNumber('PRD-0'), tagNumber('hello')], ['PRD-000001', 'PRD-000007', 'PRD-000007', 'MR-000007', null, null]);
  assert.deepEqual([kindOfNumber('PRD-000001'), kindOfNumber('MR-000001'), kindOfNumber('photo-x')], ['prd', 'mr', null]);
  assert.equal(parseMrId('PRD-000001'), null, 'a PRD number is never taken for an MR number');
  const sheet = stickerSheetsHtml({ from: 1, sheets: 2 });
  const ids = [...sheet.matchAll(/data-mr="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([ids.length, ids[0], ids.at(-1), new Set(ids).size], [144, 'PRD-000001', 'PRD-000144', 144]);
  const { admin, team } = await apps();
  await admin.recordMrBatch({ from: 1, sheets: 1 });
  const r = await team.recordMrBatch({ from: 1, sheets: 1, kind: 'prd' });
  assert.deepEqual([r.from, r.to, r.repeats], [1, 72, 0], 'MR-000001 being printed does not count');
  assert.deepEqual([nextMrNumber(admin.state.mrBatches), nextMrNumber(admin.state.prdBatches)], [7, 73]);
  assert.equal(admin.state.prdBatches[0].prefix, SERIES.prd.prefix);
  await assert.rejects(team.recordMrBatch({ from: 72, sheets: 1, kind: 'prd' }), /mr-repeats/);
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(admin.state, new Date())));
  assert.equal(snap.prdBatches.length, 1);
  assert.match(parseSnapshot(JSON.stringify({ ...snap, prdBatches: [{ id: 'x' }] })).error, /A production code print run/);
});
