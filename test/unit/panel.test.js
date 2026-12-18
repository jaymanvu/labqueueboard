// Card panel and dialog fixes: due-date saving, repeat editing, people, restore, header counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { validDueDate } from '../../src/core/cards.js';
import { repeatProblem, sameRepeat } from '../../src/core/repeat.js';
import { restorableBackups, snapshotCounts, beforeRestoreName, parseSnapshot } from '../../src/core/backup.js';
import { saveBeforeRestore } from '../../src/app/dailyBackup.js';
import { createMemFs } from '../fakes/memFs.js';
import { queueCounts, plural, dateLabel, activePeople } from '../../src/views/shared.js';

function clock(start = '2026-12-08T09:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  return now;
}
async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  return { store, now, admin, team };
}
const task = (app, id) => app.state.tasks.find((t) => t.id === id);

test('validDueDate: real dates between 2000 and 2100, or none', () => {
  for (const ok of [null, '', '2026-12-15', '2000-01-01', '2100-12-31', '2028-02-29']) assert.equal(validDueDate(ok), true, ok);
  for (const bad of ['0002-12-15', '0202-12-15', '152026-12-02', '2101-01-01', '1999-12-31', '2026-02-30', '2026-13-01', 'soon', 20261215]) {
    assert.equal(validDueDate(bad), false, String(bad));
  }
});

test('#0 updateCard: an unchanged due date is not saved or logged; a half-typed year is refused', async () => {
  const { admin, store } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex', dueDate: '2026-12-15' });
  let writes = 0;
  const update = store.updateDoc.bind(store);
  store.updateDoc = async (...a) => { writes += 1; return update(...a); };
  await admin.updateCard(id, { dueDate: '2026-12-15' });
  assert.equal(writes, 0, 'same date: nothing written');
  assert.deepEqual(task(admin, id).dueLog, []);
  await assert.rejects(() => admin.updateCard(id, { dueDate: '0002-12-15' }), /bad-date/);
  await assert.rejects(() => admin.updateCard(id, { dueDate: '152026-12-15' }), /bad-date/);
  assert.equal(task(admin, id).dueDate, '2026-12-15');
  await admin.updateCard(id, { dueDate: '2027-01-04' });
  await admin.updateCard(id, { dueDate: null });
  await admin.updateCard(id, { dueDate: '' });
  assert.deepEqual(task(admin, id).dueLog.map((e) => [e.from, e.to]), [['2026-12-15', '2027-01-04'], ['2027-01-04', null]]);
  await assert.rejects(() => admin.addTaskListItem({ title: 'x', assignee: 'alex', dueDate: '0020-01-01' }), /bad-date/);
});

test('#1 #18 the repeat can be set, changed and turned off after an item is made, by whoever may set it', async () => {
  const { admin, team } = await setup();
  const plain = await admin.addTaskListItem({ title: 'Calibrate', assignee: 'alex', dueDate: '2026-12-10' });
  await admin.updateCard(plain, { repeat: { every: 90, unit: 'days', from: 'completion' } });
  assert.deepEqual(task(admin, plain).repeat, { every: 90, unit: 'days', from: 'completion' });
  assert.equal(task(admin, plain).seriesId, plain, 'a new series starts at this item');
  await admin.updateCard(plain, { repeat: { every: 6, unit: 'months', from: 'due' } });
  assert.deepEqual(task(admin, plain).repeat, { every: 6, unit: 'months', from: 'due', anchor: '2026-12-10' });
  await team.updateCard(plain, { repeat: { every: 90, unit: 'days', from: 'completion' } }); // 1.3.0: team members change any item
  assert.equal(task(team, plain).repeat.every, 90);
  const own = await team.addTaskListItem({ title: 'Weekly clean', assignee: 'alex', repeat: { every: 1, unit: 'weeks', from: 'completion' } });
  await team.updateCard(own, { repeat: { every: 2, unit: 'weeks', from: 'completion' } });
  assert.equal(task(team, own).repeat.every, 2);
  await team.updateCard(own, { repeat: null });
  assert.equal(task(team, own).repeat, null);
});

test('#18 a fixed schedule needs a due date; bad repeat rules are refused', async () => {
  const { admin } = await setup();
  assert.equal(repeatProblem({ every: 1, unit: 'weeks', from: 'due' }, null), 'repeat-needs-due');
  assert.equal(repeatProblem({ every: 1, unit: 'weeks', from: 'due' }, '2026-12-10'), null);
  assert.equal(repeatProblem({ every: 0, unit: 'days', from: 'completion' }, null), 'bad-every');
  assert.equal(repeatProblem({ every: 2.5, unit: 'days', from: 'completion' }, null), 'bad-every');
  assert.equal(repeatProblem({ every: 2, unit: 'years', from: 'completion' }, null), 'bad-repeat');
  assert.equal(repeatProblem(null, null), null);
  await assert.rejects(() => admin.addTaskListItem({ title: 'Check', assignee: 'alex', repeat: { every: 1, unit: 'weeks', from: 'due' } }), /repeat-needs-due/);
  const id = await admin.addTaskListItem({ title: 'Check', assignee: 'alex' });
  await assert.rejects(() => admin.updateCard(id, { repeat: { every: 1, unit: 'weeks', from: 'due' } }), /repeat-needs-due/);
  await admin.updateCard(id, { dueDate: '2026-12-14', repeat: { every: 1, unit: 'weeks', from: 'due' } });
  assert.equal(task(admin, id).repeat.from, 'due');
  assert.equal(sameRepeat({ every: 1, unit: 'weeks', from: 'due', anchor: 'x' }, { every: '1', unit: 'weeks', from: 'due' }), true);
  assert.equal(sameRepeat(null, { every: 1, unit: 'weeks', from: 'due' }), false);
});

test('#3 adding the name of a removed person brings them back instead of a second entry', async () => {
  const { admin, team } = await setup();
  assert.equal(await admin.addPerson({ userId: 'p1', label: 'Casey' }), 'p1');
  await admin.removePerson('p1');
  assert.equal(await admin.addPerson({ userId: 'p2', label: ' casey ' }), 'p1');
  assert.deepEqual(admin.state.people.map((p) => [p.id, p.active]), [['p1', true]]);
  await assert.rejects(() => team.addPerson({ userId: 'p3', label: 'Robin' }), /not-allowed/);
  await assert.rejects(() => admin.addPerson({ userId: 'p3', label: '  ' }), /bad-name/);
});

test('#9 a restore keeps the backup status (last backup time, archive problem) of the board now', async () => {
  const { admin } = await setup();
  await admin.saveSettings({ lastDailyBackupAt: '2026-12-08T07:00:00Z', lastArchiveError: null });
  await admin.importSnapshot({ version: 1, jobs: [], tasks: [], completions: {}, people: [], reasons: ['x'], settings: { lastDailyBackupAt: '2026-11-01T07:00:00Z', lastArchiveError: 'old problem' }, history: {}, comments: [] });
  assert.equal(admin.state.settings.lastDailyBackupAt, '2026-12-08T07:00:00Z');
  assert.equal(admin.state.settings.lastArchiveError, null);
});

test('#9 before a restore the board is saved as a before-restore copy that the daily clean-up never matches', async () => {
  const { admin } = await setup();
  await admin.addTaskListItem({ title: 'Report', assignee: 'lead' });
  const fs = createMemFs();
  const now = () => new Date(2026, 11, 8, 10, 42, 5);
  const rel = await saveBeforeRestore({ app: admin, fs, now });
  assert.equal(rel, 'backups/before-restore-2026-12-08-104205.json');
  assert.equal(beforeRestoreName(now()), 'before-restore-2026-12-08-104205.json');
  const snap = parseSnapshot(await fs.readText(rel));
  assert.equal(snap.tasks.length, 1);
  assert.deepEqual(snapshotCounts(snap), { machineTasks: 0, items: 1, people: 0, comments: 0 });
  assert.deepEqual(restorableBackups(['board-2026-12-01.json', 'before-restore-2026-12-08-104205.json', 'board-2026-12-07.json', 'notes.txt', 'board-2026-12-07.json.tmp']), [
    { name: 'before-restore-2026-12-08-104205.json', label: 'Tue 8 Dec 2026, 10:42 am · saved before a restore' },
    { name: 'board-2026-12-07.json', label: 'Mon 7 Dec 2026 · daily copy' },
    { name: 'board-2026-12-01.json', label: 'Tue 1 Dec 2026 · daily copy' },
  ]);
  // n2 L7: with the file time, a daily copy says when it was made.
  assert.deepEqual(restorableBackups([{ name: 'board-2026-12-07.json', mtimeMs: new Date(2026, 11, 7, 7, 2).getTime() }]),
    [{ name: 'board-2026-12-07.json', label: 'Mon 7 Dec 2026, 7:02 am · daily copy' }]);
});

test('#10 header counts, plurals, the year on dates and people in name order', () => {
  const q = (...s) => s.map((status) => ({ status }));
  assert.equal(queueCounts(q('in_progress', 'paused', 'waiting')), '1 running · 1 paused · 1 waiting');
  assert.equal(queueCounts(q('waiting', 'waiting')), '2 waiting');
  assert.equal(queueCounts(q('in_progress', 'in_progress')), '2 running');
  assert.equal(queueCounts([]), 'nothing queued');
  assert.equal(plural(1, 'open item'), '1 open item');
  assert.equal(plural(0, 'open item'), '0 open items');
  assert.equal(plural(2, 'person', 'people'), '2 people');
  const now = new Date(2026, 11, 8);
  assert.equal(dateLabel('2026-12-15', now), '15 Dec');
  assert.equal(dateLabel('0002-12-15', now), '15 Dec 2');
  assert.equal(dateLabel('2027-01-04', now), '4 Jan 2027');
  const state = { people: [{ id: 'l', label: 'Lead' }, { id: 'c', label: 'casey' }, { id: 'a', label: 'Alex' }, { id: 'x', label: 'Gone', active: false }] };
  assert.deepEqual(activePeople(state).map((p) => p.label), ['Alex', 'casey', 'Lead']);
  assert.deepEqual(activePeople(state, 'x').map((p) => p.label), ['Alex', 'casey', 'Gone', 'Lead']);
});

test('#23 notUpdatingSince: the TV says it is not updating whenever the red banner shows', async () => {
  const { notUpdatingSince } = await import('../../src/views/banner.js');
  const at = new Date('2026-12-02T10:42:00');
  const st = (connection) => ({ connection: { ok: true, offline: false, confirmed: true, lastUpdate: at, ...connection } });
  assert.equal(notUpdatingSince(st({}), { timedOut: true }), null);
  assert.deepEqual(notUpdatingSince(st({ ok: false }), { timedOut: false }), { at });
  assert.deepEqual(notUpdatingSince(st({ offline: true }), { timedOut: false }), { at });
  assert.deepEqual(notUpdatingSince(st({ confirmed: false, lastUpdate: null }), { timedOut: true }), { at: null });
  assert.equal(notUpdatingSince(st({ confirmed: false }), { timedOut: false }), null, 'still within the loading time');
  assert.equal(notUpdatingSince(st({ readOnly: true }), { timedOut: true }), null);
});
