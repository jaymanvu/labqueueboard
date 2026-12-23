import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, pickColor, missingColors, jobColor, colorDistance, whiteContrast } from '../../src/core/jobColors.js';
import { titleWithoutJob } from '../../src/core/itemLinks.js';
import { createApp, historyRecords } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { foldFinished } from '../../src/app/fold.js';
import { buildSnapshot, parseSnapshot, csvForHistory } from '../../src/core/backup.js';

const NOW = new Date('2026-12-02T10:00:00Z');
async function lab(role = 'admin', userId = 'lead', store = createMemoryAdapter()) {
  const app = createApp({ store, me: { userId }, role, now: () => NOW });
  await app.ready;
  return { app, store };
}
const job = (app, jobNumber) => app.saveJob({ jobNumber, partName: `Part ${jobNumber}`, cavities: 2, atos: { minPerPart: 3 }, cmm: { minPerPart: 5 } });

test('every palette color carries white text, and they all differ', () => {
  assert.equal(PALETTE.length, 36);
  assert.equal(new Set(PALETTE).size, 36);
  for (const c of PALETTE) assert.ok(whiteContrast(c) >= 4.5, c);
});

test('the first ten jobs get clearly different colors; board jobs count more than old ones', () => {
  const used = [];
  for (let i = 0; i < 10; i += 1) used.push(pickColor(used));
  for (let i = 0; i < 10; i += 1) for (let j = 0; j < i; j += 1) assert.ok(colorDistance(used[i], used[j]) > 0.12, `${used[i]} ${used[j]}`);
  // With the whole palette in use by old jobs, a new one still stays away from the colors on the board.
  const c = pickColor([PALETTE[0], PALETTE[1]], PALETTE);
  assert.ok(colorDistance(c, PALETTE[0]) > 0.15 && colorDistance(c, PALETTE[1]) > 0.15);
});

test('missing colors: saved ones stay, board jobs choose first, 0000 has none', () => {
  const m = missingColors(['0000', '1000', '2000', '3000'], { 1000: PALETTE[3] }, new Set(['3000']));
  assert.deepEqual([...m.keys()], ['3000', '2000']);
  assert.ok(![...m.values()].includes(PALETTE[3]));
  const state = { jobs: new Map([['0000', {}], ['1000', {}], ['2000', {}]]), colors: { 1000: PALETTE[3] } };
  assert.equal(jobColor(state, '0000'), null);
  assert.equal(jobColor(state, '9999'), null);
  assert.equal(jobColor(state, '1000'), PALETTE[3]);
  assert.equal(jobColor(state, '2000'), jobColor(state, '2000'));
});

test('the tag replaces a job number typed in the title, and only that', () => {
  assert.equal(titleWithoutJob('2265 - PPAP Reports', '2265'), 'PPAP Reports');
  assert.equal(titleWithoutJob('2265 PPAP Reports', '2265'), 'PPAP Reports');
  assert.equal(titleWithoutJob('22651 thing', '2265'), '22651 thing');
  assert.equal(titleWithoutJob('2265', '2265'), '2265');
  assert.equal(titleWithoutJob('2265 - PPAP', '0000'), '2265 - PPAP');
});

test('a new job gets a color; adding or renaming jobs never changes one; it can be set by hand', async () => {
  const { app, store } = await lab();
  await job(app, '2238');
  const first = (await store.getDoc('settings/colors'))['2238'];
  assert.ok(PALETTE.includes(first));
  await job(app, '3071');
  await app.updateJob('2238', { partName: 'Gear' });
  await app.fillJobColors();
  const colors = await store.getDoc('settings/colors');
  assert.equal(colors['2238'], first);
  assert.notEqual(colors['3071'], first);
  await app.setJobColor('2238', '#aa1177');
  assert.equal(jobColor(app.state, '2238'), '#AA1177');
  await assert.rejects(app.setJobColor('2238', 'red'), /bad-color/);
});

test('reasons and links on items: saved, repeated without links, kept in History, both sides independent', async () => {
  const { app, store } = await lab();
  await app.addPerson({ userId: 'lead', label: 'Lead' });
  await job(app, '2238');
  const m = await app.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article' });
  const i = await app.addTaskListItem({ title: 'PPAP', jobNumber: '2238', reason: 'Reports', linkedJobs: [m], assignee: 'lead', repeat: { every: 1, unit: 'weeks', from: 'completion' } });
  await assert.rejects(app.addTaskListItem({ title: 'x', reason: 'Other' }), /bad-reason/);
  await assert.rejects(app.linkJob(m, i), /not-allowed/);
  await assert.rejects(app.linkJob(i, i), /not-allowed/);
  await app.updateCard(i, { reason: 'Other', reasonOther: 'Customer call' });
  await app.updateCard(i, { reason: '' });
  assert.equal((await store.getDoc(`tasks/${i}`)).reason, null);
  await assert.rejects(app.updateCard(m, { reason: '' }), /bad-reason/);
  await app.updateCard(i, { reason: 'Reports' });
  await app.setStatus(i, 'done');
  assert.equal((await store.getDoc(`tasks/${m}`)).status, 'waiting');
  const next = await app.createNextRepeat(i);
  const n = await store.getDoc(`tasks/${next}`);
  assert.equal(n.reason, 'Reports');
  assert.equal(n.linkedJobs, undefined);
  await foldFinished(app, store, 'pc', {});
  const r = app.state.history.find((x) => x.taskId === i);
  assert.equal(r.reason, 'Reports');
  assert.ok(r.linkedJobs[m]);
  assert.match(csvForHistory(historyRecords(app.state), app.state.jobs), /Reports/);
  // Linking to a job already in History works too; unlinking deletes nothing.
  await app.setStatus(m, 'in_progress'); await app.setStatus(m, 'done'); await foldFinished(app, store, 'pc', {});
  await app.linkJob(next, m);
  assert.ok((await store.getDoc(`tasks/${next}`)).linkedJobs[m]);
  await app.unlinkJob(next, m);
  assert.ok(!(await store.getDoc(`tasks/${next}`)).linkedJobs[m]);
  assert.ok(app.state.history.some((x) => x.taskId === m));
});

test('a technician needs a name to link; backups carry colors and Task List reasons', async () => {
  const { app, store } = await lab();
  await job(app, '2238');
  const m = await app.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article' });
  const i = await app.addTaskListItem({ title: 'PPAP' });
  const tab = await lab('team', null, store);
  await assert.rejects(tab.app.linkJob(i, m), /no-person/);
  await app.setItemReasons(['Reports', 'Training']);
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(app.state, NOW)));
  assert.equal(snap.error, undefined);
  const other = await lab();
  assert.deepEqual(other.app.state.itemReasons, ['Reports', 'Programming', 'Follow-up']);
  await other.app.importSnapshot(snap);
  assert.deepEqual(other.app.state.itemReasons, ['Reports', 'Training']);
  assert.equal(jobColor(other.app.state, '2238'), jobColor(app.state, '2238'));
  assert.match(parseSnapshot(JSON.stringify({ ...snap, colors: [] })).error, /colors/);
});
