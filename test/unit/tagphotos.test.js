import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { createMemFs } from '../fakes/memFs.js';
import { createPhotoImport, pairTags } from '../../src/app/photoImport.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';
import { UNASSIGNED, OTHER_REASON } from '../../src/core/constants.js';
import { cleanReading, autoProblems, reasonFrom, partsFrom, taskFrom, toCheck } from '../../src/core/mrRequests.js';
import { readTag, TAG_MODEL, TAG_SCHEMA } from '../../src/node/tagReader.js';

const now = () => new Date('2026-12-02T09:00:00Z');
const gear = { jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12 } };
const reading = (over = {}) => ({ notTag: false, mrNumber: null, jobNumber: '2238', shots: null, parts: '8', requester: 'Priya', dueDate: null, dueDateIso: null, dateRun: '30 Nov', dateDroppedOff: '2 Dec', reason: 'First article for PPAP', parentMr: null, unsure: [], note: null, ...over });

async function setup(role = 'admin', userId = 'lead') {
  const store = createMemoryAdapter();
  const app = createApp({ store, me: { userId }, role, now });
  await app.ready;
  if (role === 'admin') { await app.ensureDefaults(); await app.saveJob(gear); }
  return { store, app };
}

test('cleanReading: blanks are empty strings, counts are digits, Parent MR is MR-000123, unsure keeps known fields', () => {
  const r = cleanReading(reading({ parts: '12 pcs', shots: 'x3', parentMr: '000123', requester: '  Priya  S ', unsure: ['parts', 'bogus'], mrNumber: 'MR-000045' }));
  assert.deepEqual([r.fields.parts, r.fields.shots, r.fields.parentMr, r.fields.requester], ['12', '3', 'MR-000123', 'Priya S']);
  assert.deepEqual(r.unsure, ['parts']);
  assert.equal(r.printedMr, 'MR-000045');
  assert.equal(cleanReading(reading({ parentMr: null })).fields.parentMr, '');
});

test('reason, parts and the task a clean tag becomes', async () => {
  const { app } = await setup();
  assert.deepEqual(reasonFrom('first article for PPAP', app.state.reasons), { reason: 'First article', reasonOther: null });
  assert.deepEqual(reasonFrom('T2245-5, reference TSO label', app.state.reasons), { reason: OTHER_REASON, reasonOther: 'T2245-5, reference TSO label' });
  assert.equal(partsFrom({ parts: '', shots: '3' }, gear), 12, 'shots × parts per shot');
  assert.equal(partsFrom({ parts: '', shots: '3' }, { partsPerShot: null }), null);
  const req = { mr: 'MR-000045', fields: cleanReading(reading()).fields, unsure: [] };
  assert.deepEqual(autoProblems(req, app.state), []);
  const t = taskFrom(req, app.state);
  assert.equal(t.machine, UNASSIGNED);
  assert.equal(t.parts, 8);
  assert.equal(t.requestedBy, 'Priya');
  assert.equal(t.mr, 'MR-000045');
  assert.match(t.description, /First article for PPAP\nDate run: 30 Nov\nDropped off: 2 Dec\nTag MR-000045/);
});

test('autoProblems names what a person has to check', async () => {
  const { app } = await setup();
  const p = (over, extra = {}) => autoProblems({ mr: 'MR-000001', fields: cleanReading(reading(over)).fields, unsure: over.unsure || [], ...extra }, app.state);
  assert.match(p({ jobNumber: '9999' }).join(' '), /Job 9999 isn't in the Job library yet/);
  assert.match(p({ unsure: ['parts'] }).join(' '), /Not sure of: # of parts/);
  assert.match(p({ parts: null, shots: null }).join(' '), /No number of parts/);
  assert.match(p({ reason: null }).join(' '), /No reason/);
  assert.match(p({ parentMr: '000001' }).join(' '), /extra bag/);
  assert.match(p({}, { mr: null }).join(' '), /number couldn't be read/);
  assert.deepEqual(p({ unsure: ['requester'] }), [], 'an unsure requester alone does not stop it');
});

test('a clean reading goes straight to Unassigned, linked both ways', async () => {
  const { app } = await setup();
  const r = await app.saveTagReading({ qr: 'MR-000045', photo: 'photos/a.jpg', reading: reading() });
  assert.equal(r.status, 'added');
  const t = app.state.tasks.find((x) => x.id === r.taskIds[0]);
  assert.equal(t.machine, UNASSIGNED);
  assert.equal(t.mr, 'MR-000045');
  assert.equal(t.parts, 8);
  assert.equal(t.reason, 'First article');
  const req = app.state.mrRequests.find((x) => x.id === 'MR-000045');
  assert.deepEqual([req.status, req.auto, req.mrFrom, req.photos.length], ['added', true, 'qr', 1]);
});

test('an unclear reading waits for a person; editing clears "not sure"; markMrAdded links the task', async () => {
  const { app } = await setup();
  const r = await app.saveTagReading({ qr: 'MR-000046', photo: 'photos/b.jpg', reading: reading({ parts: '8', unsure: ['parts', 'jobNumber'] }) });
  assert.equal(r.status, 'check');
  assert.equal(toCheck(app.state.mrRequests).length, 1);
  await app.updateMrRequest('MR-000046', { parts: '18 ' });
  const req = app.state.mrRequests.find((x) => x.id === 'MR-000046');
  assert.equal(req.fields.parts, '18');
  assert.deepEqual(req.unsure, ['jobNumber']);
  const id = await app.addTask({ ...taskFrom(req, app.state) });
  await app.markMrAdded('MR-000046', [id]);
  assert.equal(app.state.mrRequests.find((x) => x.id === 'MR-000046').status, 'added');
  assert.equal(toCheck(app.state.mrRequests).length, 0);
});

test('extra bags join their parent, whichever photo comes in first', async () => {
  const { app } = await setup();
  // Extra bag first: it waits.
  const extra = await app.saveTagReading({ qr: 'MR-000061', photo: 'p/1.jpg', reading: reading({ jobNumber: null, parts: null, reason: null, requester: null, parentMr: '000060' }) });
  assert.equal(extra.status, 'check');
  // Then the parent: a clean reading, added; the waiting extra bag joins it.
  const parent = await app.saveTagReading({ qr: 'MR-000060', photo: 'p/2.jpg', reading: reading() });
  assert.equal(parent.status, 'added');
  const e = app.state.mrRequests.find((x) => x.id === 'MR-000061');
  assert.deepEqual([e.status, e.parent], ['extra', 'MR-000060']);
  // An extra bag after its parent joins at once and makes no task.
  const tasks = app.state.tasks.length;
  const late = await app.saveTagReading({ qr: 'MR-000062', photo: 'p/3.jpg', reading: reading({ parentMr: 'MR-000060' }) });
  assert.equal(late.status, 'extra');
  assert.equal(app.state.tasks.length, tasks);
  // A person can say which request a bag belongs to.
  await app.saveTagReading({ qr: 'MR-000063', photo: 'p/4.jpg', reading: reading({ jobNumber: '9999' }) });
  await assert.rejects(() => app.markMrExtra('MR-000063', 'MR-000063'), /own-parent/);
  assert.equal((await app.markMrExtra('MR-000063', '60')).status, 'extra');
});

test('a second photo of the same tag adds the photo and fills only empty fields', async () => {
  const { app } = await setup();
  await app.saveTagReading({ qr: 'MR-000070', photo: 'p/1.jpg', reading: reading({ jobNumber: '9999', requester: null }) });
  await app.saveTagReading({ qr: 'MR-000070', photo: 'p/2.jpg', reading: reading({ jobNumber: '1111', requester: 'Sam' }) });
  const req = app.state.mrRequests.find((x) => x.id === 'MR-000070');
  assert.equal(req.photos.length, 2);
  assert.equal(req.fields.jobNumber, '9999', 'kept');
  assert.equal(req.fields.requester, 'Sam', 'filled');
  assert.equal(app.state.mrRequests.length, 1);
});

test('no QR: the printed number is used (and checked by a person); with none, a typed number moves the request', async () => {
  const { app } = await setup();
  const a = await app.saveTagReading({ qr: null, photo: 'p/1.jpg', reading: reading({ mrNumber: 'MR-000080' }) });
  assert.equal(a.id, 'MR-000080');
  assert.equal(app.state.mrRequests.find((x) => x.id === 'MR-000080').mrFrom, 'printed');
  const b = await app.saveTagReading({ qr: null, photo: 'p/2.jpg', reading: reading() });
  assert.match(b.id, /^photo-/);
  assert.equal(b.status, 'check', "no number: a person checks it");
  await assert.rejects(() => app.setMrNumber(b.id, 'MR-000080'), /mr-exists/);
  const mr = await app.setMrNumber(b.id, '81');
  assert.equal(mr, 'MR-000081');
  assert.ok(app.state.mrRequests.some((x) => x.id === 'MR-000081' && x.mrFrom === 'typed'));
  assert.ok(!app.state.mrRequests.some((x) => x.id === b.id));
});

test('dismiss and reopen; the TV and a team PC with no name can\'t change requests; a technician can', async () => {
  const { store, app } = await setup();
  await app.saveTagReading({ qr: 'MR-000090', photo: 'p/1.jpg', reading: reading({ notTag: true }) });
  await app.dismissMrRequest('MR-000090', 'a TSO label photo');
  assert.equal(app.state.mrRequests[0].status, 'dismissed');
  await app.reopenMrRequest('MR-000090');
  assert.equal(app.state.mrRequests[0].status, 'check');
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now }); await tv.ready;
  const nobody = createApp({ store, me: { userId: null }, role: 'team', now }); await nobody.ready;
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now }); await alex.ready;
  await assert.rejects(() => tv.dismissMrRequest('MR-000090'), /not-allowed/);
  await assert.rejects(() => nobody.updateMrRequest('MR-000090', { parts: '2' }), /no-person/);
  await alex.updateMrRequest('MR-000090', { parts: '2' });
  assert.equal(alex.state.mrRequests[0].editedBy, 'alex');
});

test('backups keep the requests; a restore adds them back and never removes newer ones', async () => {
  const { app } = await setup();
  await app.saveTagReading({ qr: 'MR-000100', photo: 'p/1.jpg', reading: reading() });
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(app.state)));
  assert.equal(snap.mrRequests.length, 1);
  await app.saveTagReading({ qr: 'MR-000101', photo: 'p/2.jpg', reading: reading({ jobNumber: '9999' }) });
  await app.importSnapshot(snap);
  assert.deepEqual(app.state.mrRequests.map((r) => r.id).sort(), ['MR-000100', 'MR-000101']);
  assert.match(parseSnapshot(JSON.stringify({ ...buildSnapshot(app.state), mrRequests: [{}] })).error, /tag photo request/);
});

// ---- The inbox ----
const PNG = btoa('fake image bytes');
function inbox({ replies = [], decodeFails = [] } = {}) {
  const fs = createMemFs();
  const calls = [];
  const readTag = async (o) => { calls.push(o); const r = replies.length ? replies.shift() : { ok: true, reading: { tags: [reading({ mrNumber: 'MR-000200' })], note: null } }; return r; };
  const decode = async (b64, mime) => { if (decodeFails.includes(b64)) throw new Error('bad image'); return { qr: b64 === PNG ? 'MR-000200' : null, jpeg: `jpeg:${mime}` }; };
  return { fs, calls, readTag, decode };
}

test('inbox: a photo is read, moved to photos/ and becomes a request; HEIC is left and named', async () => {
  const { app } = await setup();
  const ib = inbox();
  ib.fs._putBase64('inbox/IMG_1.jpg', PNG, 0);
  ib.fs._putBase64('inbox/IMG_2.HEIC', btoa('heic'), 0);
  await ib.fs.writeText('inbox/notes.txt', 'ignore me');
  const imp = createPhotoImport({ app, fs: ib.fs, readTag: ib.readTag, decode: ib.decode, lease: async () => true, now });
  const st = await imp.runOnce();
  assert.equal(st.waiting, 0);
  assert.deepEqual(st.others, ['IMG_2.HEIC']);
  assert.equal(ib.calls.length, 1);
  assert.equal(ib.calls[0].mediaType, 'image/jpeg');
  const req = app.state.mrRequests.find((x) => x.id === 'MR-000200');
  assert.equal(req.status, 'added');
  assert.match(req.photos[0].path, /^photos\/2026-12-02T09-00-00-000Z-IMG_1\.jpg$/);
  assert.ok(await ib.fs.exists(req.photos[0].path));
  assert.ok(!(await ib.fs.exists('inbox/IMG_1.jpg')));
});

test('inbox: a failed reading stays and is tried again later; a refused key stops the run; another PC holding the lease skips', async () => {
  const { app } = await setup();
  let t = Date.parse('2026-12-02T09:00:00Z');
  const clock = () => new Date(t);
  const ib = inbox({ replies: [{ ok: false, code: 'network', message: 'offline' }] });
  ib.fs._putBase64('inbox/a.jpg', PNG, 0);
  const imp = createPhotoImport({ app, fs: ib.fs, readTag: ib.readTag, decode: ib.decode, lease: async () => true, now: clock });
  let st = await imp.runOnce();
  assert.deepEqual(st.failing.map((f) => [f.name, f.tries, f.message]), [['a.jpg', 1, 'offline']]);
  assert.equal(st.waiting, 1);
  st = await imp.runOnce(); // within the minute: not tried again
  assert.equal(ib.calls.length, 1);
  t += 61000;
  st = await imp.runOnce();
  assert.equal(ib.calls.length, 2);
  assert.equal(st.waiting, 0);
  assert.equal(app.state.mrRequests.length, 1);
  // A refused key: the run stops at the first photo and says why.
  const ib2 = inbox({ replies: [{ ok: false, code: 'auth', message: 'The Claude API key was refused.' }] });
  ib2.fs._putBase64('inbox/a.jpg', PNG, 0);
  ib2.fs._putBase64('inbox/b.jpg', PNG, 0);
  const imp2 = createPhotoImport({ app, fs: ib2.fs, readTag: ib2.readTag, decode: ib2.decode, lease: async () => true, now: clock });
  st = await imp2.runOnce();
  assert.equal(ib2.calls.length, 1);
  assert.match(st.stopped.message, /refused/);
  // Another PC is reading: nothing happens here.
  const imp3 = createPhotoImport({ app, fs: ib2.fs, readTag: ib2.readTag, decode: ib2.decode, lease: async () => false, now: clock });
  await imp3.runOnce();
  assert.equal(ib2.calls.length, 1);
});

test('inbox: a photo still being copied waits; one that can\'t be opened is named and not sent', async () => {
  const { app } = await setup();
  const ib = inbox({ decodeFails: [btoa('broken')] });
  ib.fs._putBase64('inbox/new.jpg', PNG, Date.parse('2026-12-02T08:59:58Z'));
  ib.fs._putBase64('inbox/broken.jpg', btoa('broken'), 0);
  const imp = createPhotoImport({ app, fs: ib.fs, readTag: ib.readTag, decode: ib.decode, lease: async () => true, now });
  const st = await imp.runOnce();
  assert.equal(ib.calls.length, 0);
  assert.deepEqual(st.others, ['broken.jpg']);
  assert.equal(st.waiting, 2);
});

// ---- The Claude call (a fake client with the SDK's shape) ----
function fakeClient(...responses) {
  const sent = [];
  return { sent, beta: { messages: { create: async (body) => { sent.push(body); const r = responses.shift(); if (r instanceof Error) throw r; return r; } } } };
}
const msg = (stop, textBody) => ({ model: TAG_MODEL, stop_reason: stop, content: textBody == null ? [] : [{ type: 'text', text: textBody }], usage: { input_tokens: 1600, output_tokens: 120 } });

const answer = (...tags) => JSON.stringify({ tags, note: null });

test('readTag: sends the whole photo and a labelled close-up per tag, with the schema, fallbacks and high effort', async () => {
  const c = fakeClient(msg('end_turn', answer(reading({ mrNumber: 'MR-000001' }), reading({ mrNumber: 'MR-000002' }))));
  const r = await readTag({ client: c, image: 'abc', mediaType: 'image/jpeg', crops: [{ mr: 'MR-000001', jpeg: 'c1' }, { mr: 'MR-000002', jpeg: 'c2' }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.reading.tags.map((x) => x.mrNumber), ['MR-000001', 'MR-000002']);
  const parts = c.sent[0].messages[0].content;
  assert.deepEqual(parts.map((p) => (p.type === 'image' ? `img:${p.source.data}` : p.text)), [
    'The whole photo:', 'img:abc', 'Close-up of the tag whose QR code reads MR-000001:', 'img:c1',
    'Close-up of the tag whose QR code reads MR-000002:', 'img:c2', 'Read every tag in the photo (2 found by their QR codes).',
  ]);
  const body = c.sent[0];
  assert.equal(body.model, 'claude-opus-5-6');
  assert.deepEqual(body.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(body.fallbacks, 'default');
  assert.equal(body.output_config.effort, 'high');
  assert.deepEqual(body.output_config.format, { type: 'json_schema', schema: TAG_SCHEMA });
  assert.equal(body.thinking, undefined, 'thinking is left to the model (always on for this model)');
});

test('readTag: a schema failure is sent once more; refusals, cut-off and bad JSON are reported, not guessed', async () => {
  const c = fakeClient(msg('schema_enforcement_failed', null), msg('end_turn', answer(reading())));
  assert.equal((await readTag({ client: c, image: 'x' })).ok, true);
  assert.equal(c.sent.length, 2);
  assert.equal((await readTag({ client: fakeClient(msg('refusal', null)), image: 'x' })).code, 'refused');
  assert.equal((await readTag({ client: fakeClient(msg('max_tokens', '{"a":')), image: 'x' })).code, 'unreadable');
  assert.equal((await readTag({ client: fakeClient(msg('end_turn', 'not json')), image: 'x' })).code, 'unreadable');
  assert.equal((await readTag({ client: fakeClient(msg('end_turn', JSON.stringify(reading()))), image: 'x' })).code, 'unreadable', 'an answer without tags');
});

test('readTag: SDK errors become plain words', async () => {
  const conn = new Anthropic.APIConnectionError({ message: 'offline' });
  assert.equal((await readTag({ client: fakeClient(conn), image: 'x' })).code, 'network');
  const auth = new Anthropic.AuthenticationError(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 'invalid x-api-key', new Headers());
  const r = await readTag({ client: fakeClient(auth), image: 'x' });
  assert.equal(r.code, 'auth');
  assert.match(r.message, /Settings → Tag photo reading/);
});

// ---- Several tags in one photo ----
test('pairTags: each tag gets the QR code with its printed number; a lone leftover pair is matched and marked', () => {
  const qrs = [{ mr: 'MR-000002' }, { mr: 'MR-000008' }];
  const two = pairTags({ tags: [reading({ mrNumber: 'MR-000008', where: 'upper tag' }), reading({ mrNumber: 'MR-000002', where: 'lower tag' })], note: 'Two tags.' }, qrs);
  assert.deepEqual(two.map((x) => [x.qr, x.where, x.tagsInPhoto, x.mrFrom]), [['MR-000008', 'upper tag', 2, undefined], ['MR-000002', 'lower tag', 2, undefined]]);
  // Claude misread one number: the one tag and one QR code left over are paired, and a person checks it.
  const mis = pairTags({ tags: [reading({ mrNumber: 'MR-000002' }), reading({ mrNumber: 'MR-000003' })], note: null }, qrs);
  assert.deepEqual(mis.map((x) => [x.qr, x.mrFrom]), [['MR-000002', undefined], ['MR-000008', 'paired']]);
  assert.match(mis[1].reading.note, /only QR code left .*MR-000008.*Claude read MR-000003/);
  // A QR code Claude gave no tag for still becomes a request to check.
  const missed = pairTags({ tags: [reading({ mrNumber: 'MR-000002' })], note: null }, [...qrs, { mr: 'MR-000009' }]);
  assert.deepEqual(missed.map((x) => x.qr), ['MR-000002', 'MR-000008', 'MR-000009']);
  assert.match(missed[2].reading.note, /didn't read the tag/);
  // Nothing at all: one "not a tag" request.
  assert.deepEqual(pairTags({ tags: [], note: 'A TSO label.' }, []).map((x) => x.reading.notTag), [true]);
});

test('inbox: one photo of three tags becomes three requests sharing the photo; an extra bag in it joins its parent', async () => {
  const { app } = await setup();
  const fs = createMemFs();
  fs._putBase64('inbox/bulk.jpg', PNG, 0);
  const calls = [];
  const imp = createPhotoImport({
    app, fs, lease: async () => true, now,
    decode: async () => ({ jpeg: 'whole', qrs: ['MR-000301', 'MR-000302', 'MR-000303'].map((mr) => ({ mr, crop: `crop-${mr}` })) }),
    readTag: async (o) => {
      calls.push(o);
      return { ok: true, reading: { note: null, tags: [
        reading({ mrNumber: 'MR-000301', where: 'top left' }),
        reading({ mrNumber: 'MR-000302', where: 'top right', jobNumber: null, parts: null, reason: null, requester: null, parentMr: '301' }),
        reading({ mrNumber: 'MR-000303', where: 'bottom', jobNumber: '9999' }),
      ] } };
    },
  });
  await imp.runOnce();
  assert.equal(calls.length, 1, 'one call for the whole photo');
  assert.deepEqual(calls[0].crops.map((c) => c.mr), ['MR-000301', 'MR-000302', 'MR-000303']);
  const by = Object.fromEntries(app.state.mrRequests.map((r) => [r.id, r]));
  assert.deepEqual([by['MR-000301'].status, by['MR-000302'].status, by['MR-000302'].parent, by['MR-000303'].status], ['added', 'extra', 'MR-000301', 'check']);
  assert.equal(new Set(Object.values(by).map((r) => r.photos[0].path)).size, 1, 'they share the photo');
  assert.deepEqual([by['MR-000301'].photos[0].where, by['MR-000301'].photos[0].tags], ['top left', 3]);
  assert.equal(by['MR-000301'].mrFrom, 'qr');
  // Each tag's close-up is kept beside the photo.
  assert.match(by['MR-000302'].photos[0].crop, /^photos\/.*bulk-MR-000302\.jpg$/);
  assert.equal(await fs.readBase64(by['MR-000302'].photos[0].crop), 'crop-MR-000302');
});

test('a number read only from the printed text, or paired, waits for a person', async () => {
  const { app } = await setup();
  assert.equal((await app.saveTagReading({ qr: null, photo: 'p/1.jpg', reading: reading({ mrNumber: 'MR-000400' }) })).status, 'check');
  assert.match(autoProblems(app.state.mrRequests[0], app.state).join(' '), /printed text/);
  assert.equal((await app.saveTagReading({ qr: 'MR-000401', mrFrom: 'paired', photo: 'p/2.jpg', reading: reading() })).status, 'check');
});

test('due date: an unambiguous date becomes Needed by; an ambiguous one waits for a person to set it', async () => {
  const { app } = await setup();
  const clean = cleanReading(reading({ dueDate: '2026/12/30', dueDateIso: '2026-12-30' }));
  assert.deepEqual([clean.fields.dueDate, clean.fields.neededBy], ['2026/12/30', '2026-12-30']);
  assert.equal(cleanReading(reading({ dueDate: '12/11', dueDateIso: null })).fields.neededBy, '');
  assert.equal(cleanReading(reading({ dueDate: null, dueDateIso: '2026-12-30' })).fields.neededBy, '', 'no date without a written one');
  assert.equal(cleanReading(reading({ dueDate: 'Feb 30', dueDateIso: '2026-02-30' })).fields.neededBy, '', 'not a real day');
  // Clean, with a due date: the task's Needed by is set.
  const a = await app.saveTagReading({ qr: 'MR-000500', photo: 'p/1.jpg', reading: reading({ dueDate: '30 Dec 2026', dueDateIso: '2026-12-30' }) });
  assert.equal(a.status, 'added');
  const task = app.state.tasks.find((t) => t.id === a.taskIds[0]);
  assert.equal(task.neededBy, '2026-12-30');
  assert.match(task.description, /Due date: 30 Dec 2026/);
  // Ambiguous: waits; setting Needed by clears the problem.
  const b = await app.saveTagReading({ qr: 'MR-000501', photo: 'p/2.jpg', reading: reading({ dueDate: '12/11', dueDateIso: null }) });
  assert.equal(b.status, 'check');
  assert.match(autoProblems(app.state.mrRequests.find((r) => r.id === 'MR-000501'), app.state).join(' '), /could mean more than one day/);
  await app.updateMrRequest('MR-000501', { neededBy: '2026-11-12' });
  assert.deepEqual(autoProblems(app.state.mrRequests.find((r) => r.id === 'MR-000501'), app.state), []);
  await app.updateMrRequest('MR-000501', { neededBy: 'soon' });
  assert.equal(app.state.mrRequests.find((r) => r.id === 'MR-000501').fields.neededBy, '', 'not a date: cleared');
});

const housing = { jobNumber: '6100', partName: 'Housing', cavities: 1, partsPerShot: 1, cmm: { minPerPart: 10, setupMin: 25 }, atos: { minPerPart: 3, setupMin: 5 },
  setups: { cmm: [{ id: 'c1', name: 'Top', minPerPart: 6, setupMin: 15 }, { id: 'c2', name: 'Side', minPerPart: 4, setupMin: 10 }], atos: [{ id: 'a1', name: 'Front', minPerPart: 3, setupMin: 5 }] } };

test('a clean reading of a job with setups makes its Atos and CMM cards, linked, with every setup (1.9.0)', async () => {
  const { app } = await setup();
  await app.saveJob(housing);
  const r = await app.saveTagReading({ qr: 'MR-000061', photo: 'photos/a.jpg', reading: reading({ jobNumber: '6100', dueDate: '2026/12/30', dueDateIso: '2026-12-30' }) });
  assert.equal(r.status, 'added');
  const cards = r.taskIds.map((id) => app.state.tasks.find((t) => t.id === id));
  assert.deepEqual(cards.map((t) => [t.machine, t.machineKind, t.setups.map((x) => x.id), t.mr, t.parts, t.neededBy]), [
    [UNASSIGNED, 'atos', ['a1'], 'MR-000061', 8, '2026-12-30'], [UNASSIGNED, 'cmm', ['c1', 'c2'], 'MR-000061', 8, '2026-12-30']]);
  assert.ok(cards[0].requestId && cards[0].requestId === cards[1].requestId);
  assert.deepEqual(app.state.mrRequests.find((x) => x.id === 'MR-000061').taskIds, r.taskIds);
  // A second photo of the tag makes no more cards.
  await app.saveTagReading({ qr: 'MR-000061', photo: 'photos/b.jpg', reading: reading({ jobNumber: '6100' }) });
  assert.equal(app.state.tasks.length, 2);
  // Setups on one kind of machine only: one card, not linked to anything.
  await app.saveJob({ ...housing, jobNumber: '6200', setups: { cmm: housing.setups.cmm } });
  const one = await app.saveTagReading({ qr: 'MR-000062', photo: 'photos/c.jpg', reading: reading({ jobNumber: '6200' }) });
  assert.equal(one.taskIds.length, 1);
  const t = app.state.tasks.find((x) => x.id === one.taskIds[0]);
  assert.deepEqual([t.machineKind, t.requestId], ['cmm', undefined]);
});

test('setSetups: a waiting card\'s setups can be changed until work starts; at least one stays (1.9.0)', async () => {
  const { app } = await setup();
  await app.saveJob(housing);
  const [, id] = (await app.saveTagReading({ qr: 'MR-000061', photo: 'photos/a.jpg', reading: reading({ jobNumber: '6100' }) })).taskIds;
  const ids = () => app.state.tasks.find((t) => t.id === id).setups.map((x) => x.id);
  await app.setSetups(id, ['c2']);
  assert.deepEqual(ids(), ['c2']);
  await app.setSetups(id, ['c2', 'c1']);
  assert.deepEqual(ids(), ['c1', 'c2'], 'in the job\'s order');
  await assert.rejects(app.setSetups(id, []), /bad-setups/);
  await assert.rejects(app.setSetups(id, ['a1']), /bad-setups/, 'the other kind of machine\'s');
  // A setup the job no longer lists stays on the card; one kept keeps the times it was added with.
  await app.updateJob('6100', { setups: { cmm: [{ id: 'c1', name: 'Top', minPerPart: 99, setupMin: 15 }] } });
  await app.setSetups(id, ['c1', 'c2']);
  assert.deepEqual(app.state.tasks.find((t) => t.id === id).setups.map((x) => [x.id, x.minPerPart]), [['c1', 6], ['c2', 4]]);
  await app.setMachine(id, 'CMM');
  await app.setSetups(id, ['c1']);
  await app.setStatus(id, 'in_progress');
  await assert.rejects(app.setSetups(id, ['c2']), /setups-started/);
});

// ---- Production "CMM Request" tags (PRD numbers) ----
const production = (over = {}) => ({ mrNumber: 'PRD-000001', where: '', jobNumber: '2238', runStart: '12-21-26', sampleDate: '12-22-26', sampleTime: '7:30 am', checkType: 'IP', unsure: [], note: '', ...over });

test('the answer format stays within the API limit of 16 fields that can be null', () => {
  const unions = (s) => (!s || typeof s !== 'object' ? 0 : (s.anyOf || Array.isArray(s.type) ? 1 : 0) + Object.values(s).reduce((n, v) => n + (v && typeof v === 'object' ? unions(v) : 0), 0));
  assert.ok(unions(TAG_SCHEMA) > 0 && unions(TAG_SCHEMA) <= 16, `${unions(TAG_SCHEMA)} fields can be null`);
});

test('pairTags: PRD and MR numbers with the same digits never mix', () => {
  const both = pairTags({ tags: [reading({ mrNumber: 'MR-000001' })], productionTags: [production()], note: null }, [{ mr: 'PRD-000001' }, { mr: 'MR-000001' }]);
  assert.deepEqual(both.map((x) => [x.qr, x.reading.kind]), [['MR-000001', 'mr'], ['PRD-000001', 'prd']]);
  // The only QR code left is of the other kind: not paired, both wait for a person.
  const odd = pairTags({ tags: [], productionTags: [production({ mrNumber: '' })], note: null }, [{ mr: 'MR-000001' }]);
  assert.deepEqual(odd.map((x) => [x.qr, x.mrFrom]), [[null, undefined], ['MR-000001', undefined]]);
  // A sticker whose number Claude couldn't read is paired with the only one left.
  assert.deepEqual(pairTags({ tags: [], productionTags: [production({ mrNumber: '' })], note: null }, [{ mr: 'PRD-000009' }]).map((x) => [x.qr, x.mrFrom]), [['PRD-000009', 'paired']]);
});

test('a clean production tag becomes an Unassigned task of one shot, with the check as its reason', async () => {
  const { app } = await setup();
  const save = (over, qr = 'PRD-000001') => app.saveTagReading({ qr, photo: 'photos/p.jpg', reading: { ...production(over), kind: 'prd' } });
  const r = await save();
  assert.equal(r.status, 'added');
  const t = app.state.tasks.find((x) => x.id === r.taskIds[0]);
  assert.deepEqual([t.jobNumber, t.parts, t.reason, t.reasonOther, t.mr], ['2238', 4, 'Other', 'In-process', 'PRD-000001']);
  assert.equal(t.description, 'Production check: In-process\nStart of run: 12-21-26\nSample: 12-22-26, 7:30 am\nTag PRD-000001');
  const req = app.state.mrRequests.find((x) => x.id === 'PRD-000001');
  assert.deepEqual([req.kind, Object.keys(req.fields).sort()], ['prd', ['checkType', 'jobNumber', 'runStart', 'sampleDate', 'sampleTime']]);
  // MR-000001 is another request altogether.
  assert.equal((await app.saveTagReading({ qr: 'MR-000001', photo: 'photos/m.jpg', reading: reading() })).id, 'MR-000001');
  // A reason on the lab's list that says the same is used.
  await app.setReasons([...app.state.reasons, 'First off check']);
  const fo = await save({ checkType: 'FO' }, 'PRD-000002');
  assert.equal(app.state.tasks.find((x) => x.id === fo.taskIds[0]).reason, 'First off check');
});

test('a production tag waits for a person when a box, a date or the job is missing or unsure', async () => {
  const { app } = await setup();
  const probs = async (over, n) => {
    const r = await app.saveTagReading({ qr: `PRD-0001${n}`, photo: 'photos/p.jpg', reading: { ...production(over), kind: 'prd' } });
    assert.equal(r.status, 'check');
    return autoProblems(app.state.mrRequests.find((x) => x.id === r.id), app.state).join(' ');
  };
  assert.match(await probs({ checkType: 'none' }, '01'), /First-off, In-process or Last-off: none/);
  assert.match(await probs({ sampleTime: '', runStart: '' }, '02'), /Left blank: Start of run, Time/);
  assert.match(await probs({ jobNumber: '9999' }, '03'), /Job 9999 isn't in the Job library/);
  assert.match(await probs({ unsure: ['sampleDate'] }, '04'), /Not sure of: Sample date/);
  await app.updateMrRequest('PRD-000101', { checkType: 'LO' });
  assert.deepEqual(autoProblems(app.state.mrRequests.find((x) => x.id === 'PRD-000101'), app.state), []);
  await assert.rejects(app.updateMrRequest('PRD-000101', { requester: 'Sam' }), /bad-field/);
});

test('typing the number of a production tag with no sticker read: PRD only', async () => {
  const { app } = await setup();
  const r = await app.saveTagReading({ qr: null, photo: 'photos/p.jpg', reading: { ...production({ mrNumber: '' }), kind: 'prd' } });
  assert.match(r.id, /^photo-/);
  await assert.rejects(app.setMrNumber(r.id, 'MR-000005'), /other-series/);
  assert.equal(await app.setMrNumber(r.id, '5'), 'PRD-000005');
  assert.equal(app.state.mrRequests.find((x) => x.id === 'PRD-000005').kind, 'prd');
});
