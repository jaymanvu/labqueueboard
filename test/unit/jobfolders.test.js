// 1.17.0: the job folders on M: — what the app may do there, finding jobs, making, renaming and counting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createJobFolders } from '../../src/node/jobFolders.js';
import { cleanReason, hasNumber, isJobFolder, isYearFolder, measuredBy, parseRule, reasonIn, ruleWords, withReason } from '../../src/core/folderNames.js';

const JOB = '2026 Jobs 2261 -/2265 - Poly Nova - FLVV Seal Carrier';
const DEV = `${JOB}/8 - Dimensionals/2. Development Dimensionals`;
const PRD = `${JOB}/8 - Dimensionals/1. In-process Measurements`;
function drive() {
  const root = mkdtempSync(path.join(tmpdir(), 'lqb-eng-'));
  for (const d of [DEV, PRD, '2238 Vari-Roll', '35. FMEA Project/2265 - not here', '2025 Jobs 2225 -/2238 - Gear Co - Gear', '2006 - current jobs copied back over from archive/1100 - Old',
    '2012 JOBS 1449-1497/1497 - A', '2013 Jobs 1497-1535/1497 - B', '2014 Jobs 1536-1605/1540 - Older/Dimensional reports']) mkdirSync(path.join(root, d), { recursive: true });
  return { root, f: createJobFolders({ root }), ls: (d) => readdirSync(path.join(root, d)).sort(), put: (p) => writeFileSync(path.join(root, p), 'x') };
}
const req = { jobNumber: '2265', number: 'MR-000001', createdAt: '2026-12-23T10:00:00', reason: 'Analysis', subs: ['stl'] };
const all = (root) => readdirSync(root, { recursive: true }).map(String).sort();

test('the code that touches the drive can only list, create folders and rename: no way to delete or write', () => {
  const src = readFileSync(new URL('../../src/node/jobFolders.js', import.meta.url), 'utf8');
  assert.deepEqual(src.match(/^import .* from 'node:fs.*$/gm), ["import { readdir, mkdir, rename } from 'node:fs/promises';"]);
  assert.doesNotMatch(src, /import\(|require\(|child_process|process\.binding/);
  assert.equal(src.match(/\brename\(/g).length, 1, 'one place renames: a task folder, its brackets only');
});

test('names: year folders, job folders, numbers, brackets and what Windows allows', () => {
  for (const n of ['2026 Jobs 2261 -', '2011 JOBS 1392-1448', '2006 - current jobs copied back over from archive']) assert.ok(isYearFolder(n), n);
  for (const n of ['2238 Vari-Roll', '35. FMEA Project', 'ALS', '2020 Budget']) assert.ok(!isYearFolder(n), n);
  assert.deepEqual([isJobFolder('2265 - X', '2265'), isJobFolder('22650 - X', '2265'), isJobFolder('2265', '2265'), isJobFolder('X 2265', '2265'), isJobFolder('2265', '')], [true, false, true, false, false]);
  assert.deepEqual([hasNumber('20261223 - MR-000001 (A)', 'MR-000001'), hasNumber('x MR-0000012', 'MR-000001'), hasNumber('XMR-000001', 'MR-000001')], [true, false, false]);
  assert.equal(cleanReason(' First: "A/B"?  x. '), 'First- -A-B- x.');
  assert.equal(cleanReason('  '), 'No reason');
  assert.equal(reasonIn('20261223 - MR-000001 (Tool (new) change) v2'), 'Tool (new) change');
  assert.equal(withReason('20261223 - MR-000001 (Old) v2', 'New'), '20261223 - MR-000001 (New) v2');
  assert.equal(withReason('20261223 - MR-000001', 'New'), '20261223 - MR-000001 (New)');
});

test('a task folder is made where it belongs, once; PRD goes to In-process', async () => {
  const { f, ls } = drive();
  const dry = await f.sync({ ...req, dry: true });
  assert.deepEqual(dry.make, [`${DEV}/20261223 - MR-000001 (Analysis)`, `${DEV}/20261223 - MR-000001 (Analysis)/Counted STLs`]);
  assert.deepEqual(ls(DEV), [], 'a dry run makes nothing');
  const r = await f.sync(req);
  assert.deepEqual([r.state, r.jobPath, r.path, r.reason, r.make.length], ['ok', JOB, `${DEV}/20261223 - MR-000001 (Analysis)`, 'Analysis', 2]);
  assert.deepEqual(ls(r.path), ['Counted STLs']);
  const again = await f.sync({ ...req, subs: ['stl', 'cmm'], was: 'Analysis', path: r.path });
  assert.deepEqual([again.make, ls(DEV).length, ls(r.path)], [[`${r.path}/Counted CMM`], 1, ['Counted CMM', 'Counted STLs']]);
  await f.sync({ ...req, number: 'PRD-000004', reason: 'First-off' });
  assert.deepEqual(ls(PRD), ['20261223 - PRD-000004 (First-off)']);
  await f.sync({ ...req, number: 'MSC-000002', reason: 'Other', subs: [] });
  assert.deepEqual(ls(`${DEV}/20261223 - MSC-000002 (Other)`), [], 'no machine yet: no counting folder');
});

test('finding the job: loose folders are ignored; none or several are left to the lead', async () => {
  const { root, f } = drive();
  assert.deepEqual(await f.findJob('2238'), ['2025 Jobs 2225 -/2238 - Gear Co - Gear']);
  const before = all(root);
  assert.deepEqual([(await f.sync({ ...req, jobNumber: '9999' })).state, (await f.sync({ ...req, jobNumber: '1497' })).options.length], ['none', 2]);
  assert.deepEqual(all(root), before, 'nothing made');
  const old = await f.sync({ ...req, jobNumber: '1540' });
  assert.deepEqual([old.state, old.missing, old.near], ['dims', ['8 - Dimensionals', '8 - Dimensionals/2. Development Dimensionals'], ['Dimensional reports']]);
  assert.deepEqual(all(root), before, 'an older job: nothing until the lead agrees');
  assert.equal((await f.sync({ ...req, jobNumber: '1540', mayMake: true })).state, 'ok');
  assert.equal((await f.sync({ ...req, jobNumber: '1497', jobPath: '2013 Jobs 1497-1535/1497 - B', mayMake: true })).jobPath, '2013 Jobs 1497-1535/1497 - B');
  // Never outside the drive's folder, whatever the data says.
  for (const p of ['../x', '..\\..\\x', 'C:/Windows', 'a/../../b']) assert.equal(f.full(p), null, p);
  assert.equal((await f.sync({ ...req, number: '../../x' })).state, 'bad');
});

test('Folder Reason: an edit renames only the brackets; a rename outside the app wins; nothing is ever replaced', async () => {
  const { root, f, ls, put } = drive();
  const r = await f.sync(req);
  put(`${r.path}/Counted STLs/a.stl`);
  const b = await f.sync({ ...req, reason: 'Gate / vent', was: 'Analysis', path: r.path });
  assert.deepEqual([b.path, b.reason, ls(b.path + '/Counted STLs')], [`${DEV}/20261223 - MR-000001 (Gate - vent)`, 'Gate - vent', ['a.stl']]);
  renameSync(path.join(root, b.path), path.join(root, `${DEV}/20261224 - MR-000001 (By hand) v2`));
  const c = await f.sync({ ...req, reason: 'Gate / vent', was: 'Gate - vent', path: b.path });
  assert.deepEqual([c.renamed, c.reason, c.path, ls(DEV).length], [true, 'By hand', `${DEV}/20261224 - MR-000001 (By hand) v2`, 1]);
  mkdirSync(path.join(root, `${DEV}/20261224 - MR-000001 (Taken) v2`));
  const d = await f.sync({ ...req, reason: 'Taken', was: 'By hand', path: c.path });
  assert.equal(d.path, c.path, 'the name is taken: left as it is');
  assert.ok(existsSync(path.join(root, c.path, 'Counted STLs/a.stl')));
  // A folder someone made by hand before the app got to it is used, with its own words.
  mkdirSync(path.join(root, `${DEV}/20261220 - MR-000009 (Mine)`));
  const e = await f.sync({ ...req, number: 'MR-000009' });
  assert.deepEqual([e.reason, e.renamed], ['Mine', true]);
});

test('counting: STLs, the CMM rule, folders inside, half-written files', async () => {
  const { root, f, put } = drive();
  const r = await f.sync({ ...req, subs: ['stl', 'cmm'] });
  mkdirSync(path.join(root, r.path, 'Counted STLs/Setup 2'));
  for (const n of ['a.stl', 'b.STL', '~$c.stl', '.d.stl', 'e.stl.tmp', 'Setup 2/f.stl']) put(`${r.path}/Counted STLs/${n}`);
  for (const n of ['1.pdf', '2.pdf', '1.xls', '2.xlsx', '~$2.xlsx', '1.igs']) put(`${r.path}/Counted CMM/${n}`);
  const c = await f.sync({ ...req, subs: ['stl', 'cmm'], was: 'Analysis' });
  assert.equal(measuredBy({ stl: 1 }, c.files.stl), 3);
  assert.equal(measuredBy(parseRule('1 PDF + 1 .xls + 1 .igs'), c.files.cmm), 1);
  assert.equal(measuredBy(parseRule(''), c.files.cmm), 2);
  assert.deepEqual([parseRule('2 pdf, xls'), parseRule('nonsense here'), parseRule('0 pdf'), parseRule('1 + 2')], [{ pdf: 2, xls: 1 }, null, null, null]);
  assert.equal(ruleWords({ pdf: 1, xls: 2 }), '1 .pdf + 2 .xls');
});

test('a drive that is away says so', async () => {
  assert.equal(await createJobFolders({ root: path.join(tmpdir(), 'no-such-drive') }).reachable(), false);
});

test('the count: hand-set numbers stay, more files count on, setups need every part, and a reused number is left alone', async () => {
  const { countPatch, doneFrom, folderGroups, folderReasonOf, sharesCount, subOf } = await import('../../src/app/jobFolders.js');
  const t = { machine: 'Atos Q', jobNumber: '2265', parts: 8, reason: 'First article', status: 'in_progress', id: 'a', mr: 'MR-000001' };
  assert.equal(countPatch(t, 0), null);
  assert.deepEqual(countPatch(t, 3), { partsDone: 3, counted: { n: 3, units: 3 } });
  assert.deepEqual(countPatch({ ...t, partsDone: 3, counted: { n: 3, units: 3 } }, 12), { partsDone: 8, counted: { n: 8, units: 12 } });
  assert.equal(countPatch({ ...t, partsDone: 3, counted: { n: 3, units: 3 } }, 3), null);
  assert.deepEqual(countPatch({ ...t, partsDone: 5 }, 3), { counted: { units: 3 } }, 'counted by hand before folders were on');
  assert.deepEqual(countPatch({ ...t, partsDone: 5, counted: { n: 3, units: 3 } }, 3, { force: true }), { partsDone: 3, counted: { n: 3, units: 3 } });
  assert.deepEqual(countPatch({ ...t, partsDone: 3, counted: { n: 3, units: 3 } }, 2), { partsDone: 2, counted: { n: 2, units: 2 } }, 'a file taken away by a person');
  assert.equal(countPatch({ ...t, other: true }, 3), null);
  const s = { ...t, setups: [{ id: 'x' }, { id: 'y' }] };
  assert.deepEqual([doneFrom(s, 7), doneFrom(s, 8), doneFrom(s, 40)], [0, 1, 2]);
  assert.deepEqual([subOf(t), subOf({ machine: 'CMM' }), subOf({ machine: 'Unassigned' }), subOf({ machine: 'Unassigned', machineKind: 'cmm' })], ['stl', 'cmm', null, 'cmm']);
  assert.deepEqual([folderReasonOf(t), folderReasonOf({ ...t, folderReason: 'X' }), folderReasonOf({ ...t, reason: 'Other', reasonOther: 'Why' })], ['First article', 'X', 'Why']);
  const cmm = { ...t, id: 'b', machine: 'CMM' }; const twin = { ...t, id: 'c' };
  const state = { mrRequests: [], tasks: [t, cmm, { ...t, id: 'd', machine: 'Task List' }, { ...t, id: 'e', mr: null, jobNumber: '0000' }] };
  assert.deepEqual(folderGroups(state).map((g) => g.tasks.map((x) => x.id)), [['a', 'b']], 'one request, one folder; Task List and 0000 get none');
  assert.deepEqual([sharesCount(state, t), sharesCount({ ...state, tasks: [t, twin] }, t)], [false, true]);
});
