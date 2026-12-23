import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';
import { normalizeLayout, STANDARD, isStandard, moveBucket, stepBucket, sortTasks, groupTasks, handOrder, staleEntries } from '../../src/core/layout.js';

const bk = (id, pin = false) => ({ id, name: id, color: '#1F5FD1', pin });
const T = (id, o = {}) => ({ id, jobNumber: '2238', reason: 'PPAP', ...o });
const L = (o) => normalizeLayout(o);

test('no document or a damaged one is the standard layout', () => {
  for (const d of [null, undefined, 5, [], 'x', { group: 'zzz', sort: 4, show: 7, buckets: [1], tasks: 'no', hand: {}, order: 9, day: [], color: 'red' }]) {
    const l = normalizeLayout(d);
    assert.ok(isStandard(l)); assert.deepEqual(l.buckets, []); assert.deepEqual(l.tasks, {}); assert.deepEqual(l.hand, []);
  }
  assert.ok(isStandard(STANDARD));
});
test('buckets follow the saved order; new ones come last; a task in a bucket that is gone is in none', () => {
  const l = L({ buckets: { a: { name: 'A' }, b: { name: 'B', pin: true }, c: { name: 'C' }, gone: null }, order: ['c', 'gone', 'a'], tasks: { t1: 'a', t2: 'gone', t3: null } });
  assert.deepEqual(l.buckets.map((b) => b.id), ['c', 'a', 'b']);
  assert.deepEqual(l.tasks, { t1: 'a' });
});
test('moving a bucket keeps the pinned ones exactly where they are', () => {
  const list = [bk('a'), bk('p', true), bk('b'), bk('c')];
  assert.deepEqual(moveBucket(list, 'c', 0), ['c', 'p', 'a', 'b']);
  assert.deepEqual(moveBucket(list, 'a', 3), ['b', 'p', 'c', 'a']);
  assert.deepEqual(moveBucket(list, 'p', 0), ['a', 'p', 'b', 'c'], 'a pinned one does not move');
  assert.deepEqual(moveBucket(list, 'zz', 0), ['a', 'p', 'b', 'c']);
  assert.equal(stepBucket(list, 'a', 1), 2, 'past the pinned one');
  assert.equal(stepBucket(list, 'b', -1), 0);
  assert.equal(stepBucket(list, 'a', -1), null); assert.equal(stepBucket(list, 'p', 1), null);
});
test('sorting: standard keeps the order; dates and job numbers with none last; by hand with new ones last', () => {
  const list = [T('1', { jobNumber: '10000', dueDate: '2026-12-09' }), T('2', { jobNumber: '0000' }), T('3', { jobNumber: '2238', neededBy: '2026-12-04' })];
  const ids = (sort, o = {}) => sortTasks(list, L({ sort, ...o })).map((t) => t.id).join('');
  assert.equal(ids('std'), '123'); assert.equal(ids('due'), '312'); assert.equal(ids('job'), '312');
  assert.equal(ids('hand', { hand: ['3', '1'] }), '312');
});
test('grouping by date, job and reason', () => {
  const list = [T('later', { dueDate: '2026-12-20' }), T('none', { reason: null, jobNumber: null }), T('late', { dueDate: '2026-12-01', reason: 'Audit' }), T('today', { dueDate: '2026-12-02' }), T('sun', { dueDate: '2026-12-06', jobNumber: '1900' })];
  const g = (group) => groupTasks(list, L({ group }), '2026-12-02').map((x) => [x.value, x.list.map((t) => t.id).join()]);
  assert.deepEqual(g('due'), [['Overdue', 'late'], ['Due today', 'today'], ['Later this week', 'sun'], ['After this week', 'later'], ['No date', 'none']]);
  assert.deepEqual(g('job'), [['1900', 'sun'], ['2238', 'later,late,today'], [null, 'none']]);
  assert.deepEqual(g('reason'), [['Audit', 'late'], ['PPAP', 'later,today,sun'], ['No reason', 'none']]);
});
test('by hand: before one, after one, or last', () => {
  assert.deepEqual(handOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(handOrder(['a', 'b', 'c'], 'a', null, 'b'), ['b', 'a', 'c']);
  assert.deepEqual(handOrder(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a']);
});
test('a save clears tasks that are gone and My day marks from other days', () => {
  assert.deepEqual(staleEntries({ tasks: { a: 'x', b: 'x', c: null }, day: { a: '2026-12-01', b: '2026-12-02' } }, new Set(['a']), '2026-12-02'), { tasks: { b: null }, day: { a: null } });
  assert.deepEqual(staleEntries(null, new Set(), '2026-12-02'), {});
});

const people = async () => {
  const store = createMemoryAdapter();
  const now = () => new Date(2026, 11, 2, 10, 0);
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  const alex = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await alex.ready;
  const mine = await admin.addTaskListItem({ title: 'Mine', assignee: 'alex', dueDate: '2026-12-02', repeat: { every: 90, unit: 'days', from: 'completion' } });
  const theirs = await admin.addTaskListItem({ title: 'Theirs', assignee: 'lead' });
  return { store, admin, alex, mine, theirs };
};
test('buckets are saved per person, only for their own tasks, and never touch a task', async () => {
  const { store, admin, alex, mine, theirs } = await people();
  const before = await store.getDoc(`tasks/${mine}`);
  const id = await alex.saveBucket({ name: ' PPAP week ', taskIds: [mine] });
  assert.equal(alex.myLayout().buckets[0].name, 'PPAP week');
  assert.deepEqual(alex.myLayout().tasks, { [mine]: id });
  assert.deepEqual(await store.getDoc(`tasks/${mine}`), before);
  assert.deepEqual(admin.myLayout().buckets, []);
  await assert.rejects(() => alex.putInBucket(theirs, id), { code: 'not-yours' });
  await assert.rejects(() => alex.saveBucket({ name: 'ppap week' }), { code: 'bucket-exists' });
  await assert.rejects(() => alex.saveBucket({ name: ' ' }), { code: 'bad-bucket' });
  await assert.rejects(() => alex.setLayout({ group: 'x' }), { code: 'bad-layout' });
  await alex.setLayout({ group: 'due', compact: true, show: { notes: true } });
  await alex.setMyDay(mine, true);
  assert.equal(alex.myLayout().day[mine], '2026-12-02');
  await alex.resetLayout();
  assert.ok(isStandard(alex.myLayout())); assert.equal(alex.myLayout().buckets.length, 1, 'buckets stay');
  await alex.removeBucket(id);
  assert.deepEqual([alex.myLayout().buckets, alex.myLayout().tasks], [[], {}]);
  assert.deepEqual(await store.getDoc(`tasks/${mine}`), before);
});
test('the next one of a repeating task goes in the same bucket', async () => {
  const { alex, mine } = await people();
  const id = await alex.saveBucket({ name: 'Weekly', taskIds: [mine] });
  await alex.completeOwn(mine);
  const next = alex.state.tasks.find((t) => t.title === 'Mine' && t.id !== mine);
  assert.ok(next); assert.equal(alex.myLayout().tasks[next.id], id);
});
test('layouts go into backups and come back; older backups without them leave them alone', async () => {
  const { admin, alex, mine } = await people();
  await alex.saveBucket({ name: 'Kept', taskIds: [mine] });
  const text = JSON.stringify(buildSnapshot(admin.state, new Date()));
  const snap = parseSnapshot(text);
  assert.equal(snap.error, undefined);
  await alex.removeBucket(alex.myLayout().buckets[0].id);
  await admin.importSnapshot(snap);
  assert.equal(alex.myLayout().buckets[0].name, 'Kept');
  const old = JSON.parse(text); delete old.layouts;
  await admin.importSnapshot(parseSnapshot(JSON.stringify(old)));
  assert.equal(alex.myLayout().buckets[0].name, 'Kept');
  assert.ok(parseSnapshot(JSON.stringify({ ...old, layouts: { alex: 5 } })).error);
});
