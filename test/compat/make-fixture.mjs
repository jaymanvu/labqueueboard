// Makes a compatibility fixture: runs one version's own app code (a checkout of that version's src/)
// through a scripted week of lab work on a real temp data folder, with two PCs and the housekeeping
// the app does (fold finished work into history, compaction, daily backup), then saves every file
// in the folder plus what that version showed, as test/fixtures/compat/lqb-<version>.json.
//
//   node test/compat/make-fixture.mjs <checkout of that version> <version>
//
// test/compat/make-all.sh makes the fixtures for every release from git. Fixtures are made once per
// release and never regenerated: they are the data that release really wrote.
import { mkdtempSync, readdirSync, statSync, readFileSync, writeFileSync, utimesSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [srcRoot, version] = process.argv.slice(2);
if (!srcRoot || !version) { console.error('usage: make-fixture.mjs <checkout> <version>'); process.exit(2); }
const imp = (rel) => import(pathToFileURL(path.resolve(srcRoot, rel)).href);
const tryImp = (rel) => imp(rel).catch((e) => { if (e.code === 'ERR_MODULE_NOT_FOUND') return null; throw e; });

const { createApp } = await imp('src/app/app.js');
const { createFolderStore } = await imp('src/store/folder/folderStore.js');
const { createNodeFs } = await imp('src/node/nodeFs.js');
const { buildSnapshot } = await imp('src/core/backup.js');
const consts = await imp('src/core/constants.js');
const fold = await tryImp('src/app/fold.js');
const daily = await tryImp('src/app/dailyBackup.js');

// One clock for every PC. Each version's fixture is made in its own month, before the tests' "today".
const START = { '1.0.0': '2026-10-05T07:30:00Z', '1.1.0': '2026-10-19T07:30:00Z', '1.2.0': '2026-11-02T07:30:00Z' }[version] || '2026-11-16T07:30:00Z';
let t = Date.parse(START);
const now = () => new Date(t);
const later = (min) => { t += min * 60000; };

const root = mkdtempSync(path.join(tmpdir(), `lqb-compat-${version}-`));
const fs = createNodeFs(root);
// File times on the share are part of the data (they order the saves): stamp each write with the clock.
const stamp = (rel) => { try { utimesSync(path.join(root, rel), now(), now()); } catch { /* removed */ } };
const timedFs = {
  ...fs,
  async writeText(rel, text) { await fs.writeText(rel, text); stamp(rel); },
  async rename(a, b) { await fs.rename(a, b); stamp(b); },
  async createExclusive(rel, text) { const r = await fs.createExclusive(rel, text); if (r) stamp(rel); return r; },
};
await fs.mkdirp('.');

async function openPc(pc, userId, role) {
  const store = createFolderStore({ fs: timedFs, pc, by: () => userId, now, pollMs: 0, compactMinAgeMs: 24 * 3600000 });
  await store.start();
  const app = createApp({ store, me: { userId }, role, now });
  await app.ready;
  return { store, app };
}
const has = (app, fn) => typeof app[fn] === 'function';
const lastId = (app, pred) => app.state.tasks.filter(pred).map((x) => x.id).pop();

// --- Lead's PC (admin) ---
const lead = await openPc('pc-lead', 'lead', 'admin');
const A = lead.app;
if (has(A, 'ensureDefaults')) await A.ensureDefaults();
await A.setAdminPin('1234');
await A.addPerson({ userId: 'lead', label: 'Jordan' });
await A.addPerson({ userId: 'alex', label: 'Alex' });
await A.addPerson({ userId: 'sam', label: 'Sam' });
await A.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 } });
await A.saveJob({ jobNumber: '4410', partName: 'Clip', cavities: 16, atos: { minPerPart: 2 } });
await A.saveJob({ jobNumber: '1513', partName: 'Lever', cavities: 2, atos: { minPerPart: 5, setupMin: 10 }, cmm: { minPerPart: 20 } });

const v11 = has(A, 'setWeekHours');   // 1.1: lab hours, due dates on jobs, Task List job numbers
const v12 = has(A, 'addDowntime');    // 1.2: down time, Needed by, parts done, links
const v13 = has(A, 'recordMrBatch');  // 1.3: MR tag print runs
const v15 = Boolean(consts.UNASSIGNED); // 1.5: tasks with no machine yet (Unassigned)
const v16 = has(A, 'addRequest');       // 1.6: jobs with several setups; one request, one card per machine
const v17 = has(A, 'saveTagReading');   // 1.7: requests read from tag photos
const v18 = v16 && Boolean((await imp('src/core/jobs.js')).kindOf); // 1.8: setups waiting in Unassigned
// 1.7.2: several tags in one photo (where, close-ups, paired numbers) and a Due date on the tag (Needed by)
const v172 = v17 && (await imp('src/core/mrRequests.js')).TAG_FIELDS.includes('dueDate');
const v19 = v18 && has(A, 'setSetups'); // 1.9: a clean tag of a job with setups makes its linked cards
const v110 = v19 && Boolean((await imp('src/core/mrTags.js')).SERIES); // 1.10: production codes (PRD) and their tags
const v112 = has(A, 'setTodayLine'); // 1.12: machine owners and the Today line
/** Reasons and links of the Task List items, open and in History. */
const itemWords = (st) => [...st.tasks.map((t) => ({ id: t.id, x: t })), ...st.history.map((r) => ({ id: r.taskId, x: r }))].filter((e) => e.x.machine === 'Task List' && e.x.reason)
  .map(({ id, x }) => ({ id, reason: x.reason, reasonOther: x.reasonOther ?? null, links: Object.keys(x.linkedJobs || {}).filter((k) => x.linkedJobs[k]) })).sort((a, b) => (a.id < b.id ? -1 : 1));
const v114 = has(A, 'saveBucket'); // 1.14: each person's own buckets and layout
const v117 = has(A, 'setFolderReason'); // 1.17: job folders on M:, counted files
const v116 = has(A, 'addOther'); // 1.16: Other tasks with MSC numbers
const v113 = has(A, 'linkJob'); // 1.13: Task List reasons, links to machine jobs, job colors
const extra = (o11, o12) => ({ ...(v11 ? o11 : {}), ...(v12 ? o12 : {}) });

const cmm1 = await A.addTask({ machine: 'CMM', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex', ...extra({ description: 'Full layout, report to Q.' }, { neededBy: '2026-12-18', requestedBy: 'Quality' }) });
later(5);
const atosQ = await A.addTask({ machine: 'Atos Q', jobNumber: '4410', parts: 16, reason: 'Re-check', assignee: 'sam', urgent: true });
later(5);
const atosC = await A.addTask({ machine: 'Atos C', jobNumber: '1513', parts: 6, reason: 'First article', assignee: 'alex', ...extra({ dueDate: '2026-12-20' }, {}) });
later(5);
const done1 = await A.addTask({ machine: 'CMM', jobNumber: '1513', parts: 2, reason: 'Re-check', assignee: 'sam', estimateOverrideMin: 50 });
later(5);
const waitOpen = await A.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 4, reason: 'First article', assignee: null });
await A.addComment(cmm1, 'Fixture B please, the A one is out for repair.');
await A.setOverride(waitOpen, 30);

// Work happens.
later(20); await A.setStatus(done1, 'in_progress');
later(55); await A.setStatus(done1, 'done');
later(5); await A.setStatus(atosC, 'in_progress');
later(30); await A.setStatus(atosC, 'paused');
later(5); await A.setStatus(cmm1, 'in_progress');

// Task List.
const tl1 = await A.addTaskListItem({ title: 'Calibrate height gauge', description: 'Use the 100 mm block.', dueDate: '2026-12-15', assignee: 'alex' });
const tl2 = await A.addTaskListItem({ title: 'Clean Atos Q lenses', assignee: 'sam', repeat: { every: 1, unit: 'weeks', from: 'completion' } });
const tl3 = await A.addTaskListItem({ title: 'Order probe tips', urgent: true, ...(v11 ? { jobNumber: '2238' } : {}) });
await A.updateCard(tl1, { description: 'Use the 100 mm block, then log it.' }, { descBase: null });

if (v11) {
  await A.addHoursChange({ from: '2026-12-21', to: '2026-12-23', machines: [], start: '07:00', end: '18:00', note: 'Longer shift before the holidays' });
}
if (v12) {
  await A.addDowntime({ kind: 'planned', machine: 'CMM', from: '2026-12-22T13:00:00Z', to: '2026-12-22T16:00:00Z', reason: 'Maintenance', note: 'Service visit' });
  await A.setPartsDone(cmm1, 3);
  await A.addLink(cmm1, { path: 'S:\\Jobs\\2238\\layout.pdf', label: 'Layout' });
}

let un1 = null;
let un2 = null;
if (v15) {
  // Unassigned: two tasks with no machine yet ("Decide later"); the second goes to the Atos Q later on.
  un1 = await A.addTask({ machine: consts.UNASSIGNED, jobNumber: '4410', parts: 16, reason: 'Re-check' });
  un2 = await A.addTask({ machine: consts.UNASSIGNED, jobNumber: '2238', parts: 4, reason: 'First article', urgent: true });
  later(2); await A.setMachine(un2, 'Atos Q');
}

let req = [];
if (v16) {
  // A job measured in setups: 3 on the CMM, 2 on the Atos; added once (two linked cards), and once more for one setup.
  const cmm = [{ id: 'c1', name: 'Datum A up', minPerPart: 5, setupMin: 20 }, { id: 'c2', name: 'Flipped', minPerPart: 4, setupMin: 15 }, { id: 'c3', name: 'Side bores', minPerPart: 3, setupMin: 10 }];
  const atos = [{ id: 'a1', name: 'Top', minPerPart: 2, setupMin: 10 }, { id: 'a2', name: 'Bottom', minPerPart: 2, setupMin: 10 }];
  const sum = (l) => ({ minPerPart: l.reduce((x, y) => x + y.minPerPart, 0), setupMin: l.reduce((x, y) => x + y.setupMin, 0) });
  await A.saveJob({ jobNumber: '6100', partName: 'Housing', cavities: 1, setups: { cmm, atos }, cmm: sum(cmm), atos: sum(atos) });
  req = await A.addRequest({ jobNumber: '6100', parts: 4, reason: 'First article', assignee: 'alex', cards: [{ machine: 'Atos Q', setups: ['a1', 'a2'] }, { machine: 'CMM', setups: ['c1', 'c2', 'c3'] }] });
  await A.addRequest({ jobNumber: '6100', parts: 2, reason: 'Re-check', cards: [{ machine: 'CMM', setups: ['c2'] }] });
  if (v18) await A.addRequest({ jobNumber: '6100', parts: 3, reason: 'Process change', cards: [{ machine: consts.UNASSIGNED, kind: 'atos', setups: ['a1'] }, { machine: consts.UNASSIGNED, kind: 'cmm', setups: ['c1', 'c3'] }] });
  later(3); await A.setStatus(req[1], 'in_progress');
  later(30); await A.setPartsDone(req[1], 1);
}

// --- Tablet (team, Alex) ---
later(10);
const tab = await openPc('pc-tablet', 'alex', 'team');
if (v13) {
  // MR tags: the lead prints two sheets, Alex one more on the tablet, then the lead reprints the first sheet.
  await A.recordMrBatch({ from: 1, sheets: 2 });
  later(1); await tab.store.refresh();
  await tab.app.recordMrBatch({ from: 13, sheets: 1 });
  later(1); await lead.store.refresh();
  await A.recordMrBatch({ from: 1, sheets: 1, replace: true });
}
if (v17) {
  // Tag photos: a clean tag (to Unassigned by itself), an extra bag of it, one to check (Alex corrects it on the
  // tablet, then it is added), and a photo that wasn't a tag (dismissed). The photos themselves aren't in the fixture.
  const r = (o = {}) => ({ notTag: false, mrNumber: null, jobNumber: '2238', shots: null, parts: '8', requester: 'Priya', dateRun: '30 Nov', dateDroppedOff: '2 Dec', reason: 'First article for PPAP', parentMr: null, unsure: [], note: null, ...o });
  await A.saveTagReading({ qr: 'MR-000001', photo: 'photos/2026-12-01-tag1.jpg', reading: r() });
  later(1); await A.saveTagReading({ qr: 'MR-000002', photo: 'photos/2026-12-01-tag2.jpg', reading: r({ jobNumber: null, parts: null, reason: null, requester: null, parentMr: '000001' }) });
  later(1); await A.saveTagReading({ qr: 'MR-000003', photo: 'photos/2026-12-01-tag3.jpg', reading: r({ jobNumber: '4410', parts: '16', reason: 'T2245-5, reference TSO label', unsure: ['parts'], note: 'Parts written over.' }) });
  later(1); await tab.store.refresh();
  await tab.app.updateMrRequest('MR-000003', { parts: '12' });
  const fromTag = await tab.app.addTask({ machine: consts.UNASSIGNED, jobNumber: '4410', parts: 12, reason: 'Other', reasonOther: 'T2245-5, reference TSO label', requestedBy: 'Priya', mr: 'MR-000003' });
  await tab.app.markMrAdded('MR-000003', [fromTag]);
  later(1); await lead.store.refresh();
  const notTag = await A.saveTagReading({ qr: null, photo: 'photos/2026-12-01-tag4.jpg', reading: r({ notTag: true }) });
  await A.dismissMrRequest(notTag.id, 'Photo of a TSO label');
}
if (v172) {
  // One photo of three tags (bulk): a clean one with a clear due date (to Unassigned, Needed by set), one with a date
  // that could be two days (waits), and one whose number was paired with the only QR code left (waits).
  const r = (o = {}) => ({ mrNumber: null, jobNumber: '2238', shots: '2', parts: null, requester: 'Sam', dueDate: null, dueDateIso: null, dateRun: '20 Dec', dateDroppedOff: '21 Dec', reason: 'Re-check after the tool change', parentMr: null, unsure: [], note: null, ...o });
  const photo = 'photos/2026-12-02-bulk.jpg';
  later(1); await A.saveTagReading({ qr: 'MR-000011', photo, crop: 'photos/2026-12-02-bulk-MR-000011.jpg', where: 'top left', tagsInPhoto: 3, reading: r({ dueDate: '2026/12/18', dueDateIso: '2026-12-18' }) });
  later(1); await A.saveTagReading({ qr: 'MR-000012', photo, crop: 'photos/2026-12-02-bulk-MR-000012.jpg', where: 'top right', tagsInPhoto: 3, reading: r({ dueDate: '12/11' }) });
  later(1); await A.saveTagReading({ qr: 'MR-000013', mrFrom: 'paired', photo, crop: 'photos/2026-12-02-bulk-MR-000013.jpg', where: 'bottom', tagsInPhoto: 3, reading: r({ mrNumber: 'MR-000018' }) });
}
if (v19) {
  const r = { mrNumber: null, jobNumber: '6100', shots: null, parts: '5', requester: 'Sam', dueDate: null, dueDateIso: null, dateRun: '21 Dec', dateDroppedOff: '22 Dec', reason: 'First article', parentMr: null, unsure: [], note: null };
  later(1); const two = await A.saveTagReading({ qr: 'MR-000021', photo: 'photos/2026-12-03-tag.jpg', reading: r });
  later(1); await A.setSetups(two.taskIds[1], ['c1']);
}
if (v110) {
  // Production codes: a sheet printed on the tablet; an in-process check (to Unassigned) and one with no box marked (waits).
  await tab.store.refresh();
  await tab.app.recordMrBatch({ from: 1, sheets: 1, kind: 'prd' });
  later(1); await lead.store.refresh();
  const r = (o = {}) => ({ kind: 'prd', mrNumber: '', where: '', jobNumber: '2238', runStart: '12-01-26', sampleDate: '12-02-26', sampleTime: '7:30 am', checkType: 'IP', unsure: [], note: '', ...o });
  await A.saveTagReading({ qr: 'PRD-000001', photo: 'photos/2026-12-02-prod1.jpg', reading: r() });
  later(1); await A.saveTagReading({ qr: 'PRD-000002', photo: 'photos/2026-12-02-prod2.jpg', reading: r({ checkType: 'none' }) });
}
if (v112) {
  await A.setOwnerTurns(['sam', 'alex', 'lead']);
  await A.setOwner('2026-12-07', 'CMM', 'sam');
  await tab.store.refresh();
  await tab.app.setTodayLine('CMM', 1);
  await tab.app.setTodayLine('Atos Q', 0);
  await lead.store.refresh();
}
if (v113) {
  await A.setItemReasons(['Reports', 'Programming', 'Training']);
  await A.updateCard(tl1, { reason: 'Reports' }); // finished below: the reason and the link go into History
  await A.linkJob(tl1, cmm1);
  await A.updateCard(tl3, { reason: 'Other', reasonOther: 'Customer call' });
  await A.linkJob(tl3, atosQ);
  await A.setJobColor('2238', '#AA1177');
  await tab.store.refresh();
}
if (v116) {
  const o1 = await A.addOther({ machine: 'CMM', title: 'Check the thread gauges', minutes: 45, assignee: 'sam' });
  later(1); await A.addOther({ machine: consts.UNASSIGNED, title: 'Fixture check', minutes: 90, jobNumber: '2238' });
  later(1); const o3 = await A.addOther({ machine: 'Atos C', title: 'Surface plate check', minutes: 20 });
  await A.setStatus(o3, 'in_progress'); later(25); await A.setStatus(o3, 'done');
  await A.setStatus(o1, 'in_progress');
}
if (v117) {
  // As a PC that reaches the drive leaves it: a folder for one task (3 STLs counted), one job waiting for the lead.
  const { syncJobFolders } = await imp('src/app/jobFolders.js');
  await A.saveJobFolders({ on: true });
  await A.updateJob('2238', { cmmCount: '1 pdf + 1 xls' });
  await A.setFolderReason(atosQ, 'Gate trial');
  await syncJobFolders({ app: A, store: lead.store, drive: { sync: async (o) => (o.jobNumber === '1513' ? { state: 'none', options: [], make: [] }
    : { state: 'ok', jobPath: `2026 Jobs 2261 -/${o.jobNumber} - Customer`, make: [], path: `2026 Jobs 2261 -/${o.jobNumber} - Customer/8 - Dimensionals/2. Development Dimensionals/20261202 - ${o.number} (${o.reason})`, reason: o.reason, renamed: false, files: { stl: { stl: 3 }, cmm: {} } }) } });
  await lead.store.refresh();
}
if (v114) {
  await tab.app.saveBucket({ name: 'PPAP week', taskIds: [atosQ, tl1].filter((id) => (tab.app.state.tasks.find((x) => x.id === id) || {}).assignee === tab.app.state.me.userId), pin: true });
  await tab.app.saveBucket({ name: 'Audit prep' });
  await tab.app.setLayout({ group: 'due', show: { notes: true }, myDay: true, color: '#127A6B' });
  await A.saveBucket({ name: 'For Friday' });
  await lead.store.refresh();
}
await tab.app.completeOwn(tl1);
if (has(tab.app, 'setOwnStatus')) await tab.app.setOwnStatus(atosC, 'in_progress');
await tab.app.addComment(atosC, 'Started the second half.');

// Sam finishes the Atos Q job and the lens cleaning (which repeats) on the lead's PC.
later(30); await A.setStatus(atosQ, 'in_progress');
later(40); await A.setStatus(atosQ, 'done');
await A.updateCard(tl2, { status: 'done' }).catch(async () => { await A.setStatus(tl2, 'done'); });

// --- Housekeeping, the next morning, as the app does it ---
later(22 * 60);
await lead.store.refresh();
if (fold?.ensureNextRepeats) await fold.ensureNextRepeats(A);
if (fold?.foldFinished) { const d = now(); d.setUTCHours(0, 0, 0, 0); await fold.foldFinished(A, lead.store, 'pc-lead', { finishedBefore: d }); }
later(2 * 60);
await lead.store.compact();
if (daily?.runDailyBackup) await daily.runDailyBackup({ app: A, store: lead.store, fs: timedFs, now, holder: 'pc-lead', canDelete: true });
// A few saves after the compaction stay as change files, as on a live board.
later(15);
await A.toggleUrgent(waitOpen);
await tab.store.refresh();
await tab.app.addComment(cmm1, 'Fixture B is on the CMM now.');
await lead.store.refresh();
for (const p of [lead, tab]) { p.app.close(); p.store.stop(); }

// --- Save the folder and what this version showed ---
const files = [];
(function walk(dir) {
  for (const name of readdirSync(path.join(root, dir)).sort()) {
    const rel = dir ? `${dir}/${name}` : name;
    const st = statSync(path.join(root, rel));
    if (st.isDirectory()) walk(rel);
    else files.push({ path: rel, mtimeMs: Math.round(st.mtimeMs), text: readFileSync(path.join(root, rel), 'utf8') });
  }
})('');

const s = A.state;
const shown = {
  tasks: s.tasks.map((x) => ({ id: x.id, machine: x.machine, title: x.title ?? null, jobNumber: x.jobNumber ?? null, status: x.status, assignee: x.assignee ?? null, parts: x.parts ?? null, urgent: Boolean(x.urgent), description: x.description ?? null, dueDate: x.dueDate ?? null, repeat: x.repeat ?? null })).sort((a, b) => (a.id < b.id ? -1 : 1)),
  jobs: [...s.jobs.values()].map((j) => ({ jobNumber: j.jobNumber, partName: j.partName })).sort((a, b) => (a.jobNumber < b.jobNumber ? -1 : 1)),
  people: s.people.map((p) => ({ id: p.id, label: p.label })).sort((a, b) => (a.id < b.id ? -1 : 1)),
  reasons: s.reasons,
  comments: (s.comments || []).map((c) => ({ taskId: c.taskId, text: c.text })).sort((a, b) => (a.text < b.text ? -1 : 1)),
  history: s.history.map((r) => ({ taskId: r.taskId, weekId: r.weekId })).sort((a, b) => (a.taskId < b.taskId ? -1 : 1)),
  hasAdminPin: Boolean(s.settings.adminPin),
  ...(v17 ? { mrRequests: (s.mrRequests || []).map((x) => ({ mr: x.mr || null, status: x.status, parent: x.parent || null, parts: (x.fields && x.fields.parts) || '', tasks: (x.taskIds || []).length })).sort((a, b) => (String(a.mr) < String(b.mr) ? -1 : 1)) } : {}),
  ...(v110 ? { production: (s.mrRequests || []).filter((x) => x.kind === 'prd').map((x) => ({ mr: x.mr, status: x.status, fields: x.fields, tasks: s.tasks.filter((t) => (x.taskIds || []).includes(t.id)).map((t) => ({ mr: t.mr, parts: t.parts, reason: t.reason, reasonOther: t.reasonOther ?? null })) })).sort((a, b) => (a.mr < b.mr ? -1 : 1)), prdBatches: s.prdBatches.map((b) => ({ from: b.from, to: b.to, by: b.by })) } : {}),
  ...(v172 ? { mrPhotos: (s.mrRequests || []).filter((x) => x.photos && x.photos.some((p) => p.tags)).map((x) => ({ mr: x.mr, status: x.status, mrFrom: x.mrFrom, where: x.photos[0].where || null, tags: x.photos[0].tags || 1, crop: Boolean(x.photos[0].crop), dueDate: x.fields.dueDate || '', neededBy: x.fields.neededBy || '', taskNeededBy: ((s.tasks.find((t) => (x.taskIds || []).includes(t.id)) || {}).neededBy) || null })).sort((a, b) => (a.mr < b.mr ? -1 : 1)) } : {}),
  ...(v13 ? { mrBatches: (s.mrBatches || []).map((b) => ({ from: b.from, to: b.to, by: b.by, reprint: b.reprint })) } : {}),
  ...(v112 ? { owners: s.owners, today: s.today } : {}),
  ...(v113 ? { itemReasons: s.itemReasons, colors: s.colors, items: itemWords(s) } : {}),
  ...(v114 ? { layouts: s.layouts } : {}),
  ...(v117 ? { folders: { ...s.jobFolders, tasks: s.tasks.filter((x) => x.folder).map((x) => ({ id: x.id, mr: x.mr, path: x.folder.path, says: x.folderReason ?? null, counted: x.counted ?? null })), job: s.jobs.get('2238').folder, cmmCount: s.jobs.get('2238').cmmCount } } : {}),
  ...(v116 ? { others: s.tasks.filter((x) => x.other).map((x) => ({ id: x.id, title: x.title, mr: x.mr, min: x.estimateOverrideMin, jobNumber: x.jobNumber, machine: x.machine })), numbers: s.numbers } : {}),
  ids: { cmm1, atosQ, atosC, done1, waitOpen, tl1, tl2, tl3, ...(v15 ? { un1, un2 } : {}), ...(v16 ? { setupsAtos: req[0], setupsCmm: req[1] } : {}) },
};
const fixture = { app: 'Lab Queue Board', version, madeAt: now().toISOString(), note: 'Data folder written by this version of the app. Do not edit or regenerate.', files, backup: JSON.stringify(buildSnapshot(s, now())), shown };
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/compat');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, `lqb-${version}.json`), JSON.stringify(fixture, null, 1) + '\n');
console.log(`lqb-${version}.json: ${files.length} files, ${shown.tasks.length} tasks, ${shown.history.length} history records`);
