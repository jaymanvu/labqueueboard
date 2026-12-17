// Quick search ranking and file links on tasks (path checks, who may add/remove, copy into history).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRank, quickSearch, boardTie } from '../../src/core/search.js';
import { linkPathProblem, isRunnable, linkAction } from '../../src/node/linkPath.js';
import { cleanLinkPath, canEditLinks, linkList, linkName, linkProblemText, samePath } from '../../src/core/links.js';
import { toHistoryRecord } from '../../src/core/tasks.js';
import { createApp, historyRecords } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { foldFinished } from '../../src/app/fold.js';

// ---- quick search ----
test('search: exact job number first, then starts-with, then contains', () => {
  const entries = [
    { id: 'contains', job: '12238', texts: ['Housing'] },
    { id: 'starts', job: '22380', texts: ['Bracket'] },
    { id: 'exact', job: '2238', texts: ['Gear'] },
    { id: 'none', job: '3071', texts: ['Lever'] },
  ];
  assert.deepEqual(quickSearch('2238', entries).map((r) => r.entry.id), ['exact', 'starts', 'contains']);
});

test('search: case-insensitive; field starts-with beats contains; order kept within a rank', () => {
  const entries = [
    { id: 'a', job: '1', texts: ['Big gear housing'] },
    { id: 'b', job: '2', texts: ['GEAR'] },
    { id: 'c', job: '3', texts: ['Spurgear'] },
    { id: 'd', job: '4', texts: ['gearbox'] },
  ];
  assert.deepEqual(quickSearch('Gear', entries).map((r) => r.entry.id), ['a', 'b', 'd', 'c']);
  assert.equal(matchRank('gear', entries[2]), 3);
});

test('review n1 L1/T8: equal matches on the board come running, paused, urgent waiting, waiting, then by place in line', () => {
  const tasks = [
    { id: 'w5', jobNumber: '2238', status: 'waiting', urgent: false },
    { id: 'w2', jobNumber: '2238', status: 'waiting', urgent: false },
    { id: 'u', jobNumber: '2238', status: 'waiting', urgent: true },
    { id: 'p', jobNumber: '2238', status: 'paused', urgent: false },
    { id: 'run', jobNumber: '2238', status: 'in_progress', urgent: false },
    { id: 'other', jobNumber: '22380', status: 'in_progress', urgent: false },
  ];
  const place = { w2: 2, w5: 5, u: 1, p: 0, run: 0, other: 0 };
  const found = quickSearch('2238', tasks, (t) => ({ job: t.jobNumber }), boardTie((t) => place[t.id]));
  assert.deepEqual(found.map((r) => r.entry.id), ['run', 'p', 'u', 'w2', 'w5', 'other'], 'rank still comes first');
  // Without a tie-break the given order is kept, as before.
  assert.deepEqual(quickSearch('2238', tasks, (t) => ({ job: t.jobNumber })).map((r) => r.entry.id), ['w5', 'w2', 'u', 'p', 'run', 'other']);
});

test('search: leading zeros are tolerated both ways', () => {
  assert.equal(matchRank('02238', { job: '2238' }), 0);
  assert.equal(matchRank('2238', { job: '002238' }), 0);
  assert.equal(matchRank('0000', { job: '0000' }), 0);
  assert.equal(matchRank('022', { job: '2238' }), 1);
  assert.equal(matchRank('A12', { job: 'a12-x' }), 1, 'letters in job numbers, any case');
});

test('search: empty query finds nothing; several words must all be found', () => {
  assert.equal(matchRank('  ', { job: '2238', texts: ['Gear'] }), null);
  assert.equal(matchRank('gear alex', { job: '2238', texts: ['Gear', 'Re-check', 'Alex'] }), 4);
  assert.equal(matchRank('gear priya', { job: '2238', texts: ['Gear', 'Alex'] }), null);
  assert.equal(matchRank('2238 alex', { job: '02238', texts: ['Gear', 'Alex'] }), 4);
});

// ---- path checks ----
test('link paths: absolute drive, UNC and Linux paths only', () => {
  for (const ok of ['S:\\Jobs\\2238\\report.pdf', 'S:/Jobs/2238', 'c:\\x', '\\\\server\\share\\GOM\\a.pdf', '//server/share/x', '/home/lab/a.pdf']) {
    assert.equal(linkPathProblem(ok), null, ok);
  }
  const bad = {
    '': 'empty', '   ': 'empty', 'report.pdf': 'not-full-path', 'Jobs\\2238': 'not-full-path', '.\\a': 'not-full-path',
    'S:report.pdf': 'not-full-path', '\\\\server': 'not-full-path', 'https://example.com/a.pdf': 'web-address',
    'file:///S:/a.pdf': 'web-address', 'mailto:x@y': 'web-address', 'S:\\Jobs\\..\\Windows': 'dot-dot',
    'S:\\a\nb': 'bad-characters', 'S:\\a|b': 'bad-characters', ' S:\\a': 'bad-characters', 'S:\\a"': 'bad-characters',
  };
  for (const [p, why] of Object.entries(bad)) assert.equal(linkPathProblem(p), why, JSON.stringify(p));
  assert.equal(linkPathProblem(42), 'not-text');
  assert.equal(linkPathProblem(null), 'not-text');
  assert.equal(linkPathProblem({ path: 'S:\\a' }), 'not-text');
  assert.equal(linkPathProblem(`S:\\${'a'.repeat(1001)}`), 'too-long');
});

test('link paths: pasted quotes are taken off; programs are not linkable; plain-word reasons', () => {
  assert.equal(cleanLinkPath('  "S:\\Jobs\\2238\\a b.pdf"  '), 'S:\\Jobs\\2238\\a b.pdf');
  assert.equal(isRunnable('S:\\tools\\setup.EXE'), true);
  assert.equal(isRunnable('\\\\srv\\x\\run.bat'), true);
  assert.equal(isRunnable('S:\\Jobs\\2238\\report.pdf'), false);
  assert.equal(isRunnable('S:\\Jobs\\2238'), false);
  assert.equal(linkProblemText('S:\\Jobs\\a.pdf'), null);
  assert.match(linkProblemText('https://x.com'), /web address/);
  assert.match(linkProblemText('report.pdf'), /full path/);
  assert.match(linkProblemText('S:\\a\\setup.exe'), /programs/);
  assert.equal(samePath('S:/Jobs/A.pdf', 's:\\jobs\\a.pdf'), true);
  assert.equal(linkName({ path: 'S:\\Jobs\\2238\\' }), '2238');
  assert.equal(linkName({ path: 'S:\\a.pdf', label: 'GOM report' }), 'GOM report');
});

test('linkAction (main process): refuses bad paths and programs, reports missing files, opens and shows', async () => {
  const calls = [];
  const os = {
    exists: async (p) => p !== 'S:\\gone.pdf',
    openPath: async (p) => { calls.push(['open', p]); return p === 'S:\\broken.xyz' ? 'No application is associated' : ''; },
    showItemInFolder: (p) => { calls.push(['show', p]); },
  };
  assert.deepEqual(await linkAction('open', 'https://evil.example', os), { ok: false, code: 'bad-path', message: 'Not a full path to a file or folder.' });
  assert.equal((await linkAction('open', 'relative\\a.pdf', os)).code, 'bad-path');
  assert.equal((await linkAction('open', ['S:\\a.pdf'], os)).code, 'bad-path');
  assert.equal((await linkAction('delete', 'S:\\a.pdf', os)).code, 'bad-path');
  assert.equal((await linkAction('open', 'S:\\x\\setup.exe', os)).code, 'runnable');
  assert.equal((await linkAction('open', 'S:\\gone.pdf', os)).code, 'not-found');
  assert.equal((await linkAction('show', 'S:\\gone.pdf', os)).code, 'not-found');
  assert.deepEqual(await linkAction('open', 'S:\\a.pdf', os), { ok: true });
  assert.deepEqual(await linkAction('show', 'S:\\x\\setup.exe', os), { ok: true }, 'Show in folder is fine for a program');
  assert.equal((await linkAction('open', 'S:\\broken.xyz', os)).code, 'open-failed');
  assert.deepEqual(calls, [['open', 'S:\\a.pdf'], ['show', 'S:\\x\\setup.exe'], ['open', 'S:\\broken.xyz']]);
});

// ---- app actions and role checks ----
const gear = { jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 } };
async function setup() {
  const store = createMemoryAdapter();
  let t = Date.parse('2026-12-02T09:00:00Z');
  const now = () => new Date(t);
  now.advance = (m) => { t += m * 60000; };
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  await admin.saveJob(gear);
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await alex.ready;
  const sam = createApp({ store, me: { userId: 'sam' }, role: 'team', now });
  await sam.ready;
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now });
  await tv.ready;
  return { store, now, admin, alex, sam, tv };
}
const taskIn = (app, id) => app.state.tasks.find((t) => t.id === id);

test('canEditLinks: admin any card; team member only on cards assigned to them; TV never', () => {
  const t = { assignee: 'alex' };
  assert.equal(canEditLinks(t, { role: 'admin', me: 'lead' }), true);
  assert.equal(canEditLinks({ assignee: null }, { role: 'admin', me: 'lead' }), true);
  assert.equal(canEditLinks(t, { role: 'team', me: 'alex' }), true);
  assert.equal(canEditLinks(t, { role: 'team', me: 'sam' }), false);
  assert.equal(canEditLinks(t, { role: 'team', me: null }), false);
  assert.equal(canEditLinks(t, { role: 'tv', me: 'alex' }), false);
});

test('addLink / removeLink: who may, what is stored, duplicates and bad paths refused', async () => {
  const { admin, alex, sam, tv } = await setup();
  const id = await admin.addTask({ machine: 'Atos C', jobNumber: '2238', parts: 4, reason: 'Re-check', assignee: 'alex' });
  const l1 = await admin.addLink(id, { path: ' "S:\\Jobs\\2238\\GOM report.pdf" ', label: ' GOM report ' });
  let links = linkList(taskIn(admin, id));
  assert.deepEqual(links, [{ id: l1, path: 'S:\\Jobs\\2238\\GOM report.pdf', label: 'GOM report', addedBy: 'lead', addedAt: '2026-12-02T09:00:00.000Z' }]);
  const l2 = await alex.addLink(id, { path: '\\\\server\\cad\\2238' });
  await assert.rejects(() => sam.addLink(id, { path: 'S:\\x.pdf' }), /not-yours/);
  await assert.rejects(() => tv.addLink(id, { path: 'S:\\x.pdf' }), /no-person|not-allowed/);
  await assert.rejects(() => admin.addLink(id, { path: 's:/jobs/2238/gom report.pdf' }), /link-exists/);
  await assert.rejects(() => admin.addLink(id, { path: 'https://example.com' }), /bad-path/);
  await assert.rejects(() => admin.addLink(id, { path: 'report.pdf' }), /bad-path/);
  await assert.rejects(() => admin.addLink(id, { path: 'S:\\setup.exe' }), /runnable-link/);
  links = linkList(taskIn(admin, id));
  assert.deepEqual(links.map((l) => l.id), [l1, l2]);
  await assert.rejects(() => sam.removeLink(id, l1), /not-yours/);
  await alex.removeLink(id, l1);
  assert.deepEqual(linkList(taskIn(admin, id)).map((l) => l.id), [l2]);
  await admin.removeLink(id, l2);
  assert.deepEqual(linkList(taskIn(admin, id)), []);
  await admin.removeLink(id, 'no-such-link'); // nothing to do
});

test('two people adding a link at the same moment both keep theirs', async () => {
  const { admin, alex } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await Promise.all([admin.addLink(id, { path: 'S:\\a.pdf' }), alex.addLink(id, { path: 'S:\\b.pdf' })]);
  assert.deepEqual(linkList(taskIn(admin, id)).map((l) => l.path).sort(), ['S:\\a.pdf', 'S:\\b.pdf']);
});

test('history: links are copied into the record when a task is folded (and shown before the fold)', async () => {
  const { store, now, admin } = await setup();
  const id = await admin.addTask({ machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', assignee: 'alex' });
  const lid = await admin.addLink(id, { path: 'S:\\Jobs\\2238\\GOM report.pdf', label: 'GOM report' });
  await admin.setStatus(id, 'in_progress');
  now.advance(20);
  await admin.setStatus(id, 'done');
  const liveRec = historyRecords(admin.state).find((r) => r.taskId === id);
  assert.deepEqual(liveRec.links.map((l) => [l.id, l.path, l.label]), [[lid, 'S:\\Jobs\\2238\\GOM report.pdf', 'GOM report']]);
  assert.equal(await foldFinished(admin, store, 'tab-1'), 1);
  const rec = (await store.getDoc('history/2026-W49')).records[id];
  assert.deepEqual(rec.links, [{ id: lid, path: 'S:\\Jobs\\2238\\GOM report.pdf', label: 'GOM report', addedBy: 'lead', addedAt: '2026-12-02T09:00:00.000Z' }]);
});

test('history record: no links key when the task has none; removed links are left out', () => {
  const base = { id: 't1', machine: 'Task List', title: 'x', statusLog: [] };
  assert.equal('links' in toHistoryRecord(base, null, { done: true, at: '2026-12-02T10:00:00Z' }, null), false);
  const r = toHistoryRecord({ ...base, links: { a: null, b: { path: 'S:\\b.pdf', label: '', addedAt: '2026-12-01T00:00:00Z' } } }, null, { done: true, at: '2026-12-02T10:00:00Z' }, null);
  assert.deepEqual(r.links.map((l) => l.id), ['b']);
});
