import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, parseSnapshot, backupPlan, csvForHistory } from '../../src/core/backup.js';
import { fmtIsoDate } from '../../src/core/format.js';

const state = {
  jobs: new Map([['2238', { jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4, atos: { minPerPart: 3 } }]]),
  tasks: [{ id: 't1', machine: 'CMM', jobNumber: '2238', parts: 4 }],
  completions: { alex: { t9: '2026-12-02T10:00:00Z' } },
  people: [{ id: 'alex', label: 'Alex', active: true }],
  reasons: ['First article'],
  settings: { folder: 'S:/Queue' },
  history: [{ weekId: '2026-W49', taskId: 'h1', jobNumber: '2238', machine: 'CMM', parts: 4, actualMin: 70, excluded: false }],
};

test('snapshot round-trips through JSON', () => {
  const snap = buildSnapshot(state, new Date('2026-12-02T10:40:00Z'));
  assert.equal(snap.version, 1);
  assert.equal(snap.savedAt, '2026-12-02T10:40:00.000Z');
  assert.deepEqual(snap.history, { '2026-W49': { records: { h1: { taskId: 'h1', jobNumber: '2238', machine: 'CMM', parts: 4, actualMin: 70, excluded: false } } } });
  assert.deepEqual(parseSnapshot(JSON.stringify(snap)), snap);
});

test('parseSnapshot rejects bad files', () => {
  assert.ok(parseSnapshot('not json').error);
  assert.ok(parseSnapshot(JSON.stringify({ version: 2 })).error);
  assert.ok(parseSnapshot(JSON.stringify({ version: 1, jobs: [] })).error);
});

test('backupPlan writes one daily copy per day and keeps 90 days', () => {
  const now = new Date(2026, 11, 2, 10, 0);
  const daysAgo = (n) => `queue-board-${fmtIsoDate(new Date(2026, 11, 2 - n))}.json`;
  const plan = backupPlan({ now, lastDaily: null, existingDaily: [daysAgo(91), daysAgo(89), 'notes.txt'], archiveWeeks: [] });
  assert.equal(plan.writeMain, true);
  assert.equal(plan.writeDaily, 'backups/queue-board-2026-12-02.json');
  assert.deepEqual(plan.deleteDaily, [`backups/${daysAgo(91)}`]);
  assert.equal(backupPlan({ now, lastDaily: '2026-12-02', existingDaily: [], archiveWeeks: [] }).writeDaily, null);
});

test('backupPlan groups archived weeks by year', () => {
  const plan = backupPlan({ now: new Date(2026, 11, 2), lastDaily: '2026-12-02', existingDaily: [], archiveWeeks: ['2024-W52', '2025-W01', '2025-W02'] });
  assert.deepEqual(plan.archive, [
    { file: 'archive/2024.json', weeks: ['2024-W52'] },
    { file: 'archive/2025.json', weeks: ['2025-W01', '2025-W02'] },
  ]);
});

test('csvForHistory quotes commas and quotes', () => {
  const csv = csvForHistory([
    { finishedAt: '2026-12-02T10:05:00Z', jobNumber: '2238', machine: 'CMM', parts: 4, reason: 'Other', reasonOther: 'Gauge "A", recheck', doneBy: 'alex', estimatedMin: 68, actualMin: 81, excluded: false },
  ], state.jobs, (id) => (id === 'alex' ? 'Alex' : id));
  const [head, row] = csv.trim().split('\r\n');
  // n3 L2: local date and time columns (was one UTC "Finished" timestamp and "Assigned").
  assert.equal(head, 'Finished date,Finished time,Title,Added on date,Added on time,Started date,Started time,Due,Needed by,Requested by,Job,Part,Machine,Parts,Reason,Done by,Estimated min,Actual min,Counted');
  const [d, t] = [new Date('2026-12-02T10:05:00Z')].map((x) => [fmtIsoDate(x), `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`])[0];
  assert.equal(row, `${d},${t},,,,,,,,,2238,Gear,CMM,4,"Other: Gauge ""A"", recheck",Alex,68,81,yes`);
});

test('parseSnapshot checks every entry before anything is imported', () => {
  const ok = JSON.parse(JSON.stringify(buildSnapshot(state, new Date('2026-12-02T10:40:00Z'))));
  const bad = (mutate) => { const s = structuredClone(ok); mutate(s); return parseSnapshot(JSON.stringify(s)); };
  assert.ok(bad((s) => { s.jobs.push({ partName: 'No number' }); }).error);
  assert.ok(bad((s) => { s.tasks.push({ id: 'bad/id', machine: 'CMM' }); }).error);
  assert.ok(bad((s) => { s.tasks.push({ id: 't2', machine: 'Laser' }); }).error);
  assert.ok(bad((s) => { s.people.push({ label: 'No id' }); }).error);
  assert.ok(bad((s) => { s.history['week 1'] = { records: {} }; }).error);
});
