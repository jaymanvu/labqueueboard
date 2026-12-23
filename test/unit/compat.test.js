// Old data keeps working: each fixture in test/fixtures/compat is a data folder written by a released
// version of the app (made by test/compat/make-fixture.mjs from that release's own code). The current
// app must open it, show the same work, run its housekeeping on it, edit it without losing anything the
// old version wrote, keep writing a format the old version still reads, and import its backups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNodeFs } from '../../src/node/nodeFs.js';
import { createFolderStore } from '../../src/store/folder/folderStore.js';
import { FORMAT_VERSION } from '../../src/store/folder/changes.js';
import { createApp, estimateFn } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { foldFinished, ensureNextRepeats } from '../../src/app/fold.js';
import { runDailyBackup } from '../../src/app/dailyBackup.js';
import { parseSnapshot, buildSnapshot } from '../../src/core/backup.js';
import { timeLeft } from '../../src/core/estimate.js';
import { nextMrNumber } from '../../src/core/mrTags.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/compat');
const fixtures = readdirSync(dir).filter((f) => /^lqb-.*\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
// The format every released version reads. Raising FORMAT_VERSION makes older PCs show the board
// read-only, so it must be a deliberate decision: update this together with the README.
const OLDEST_READABLE_FORMAT = 1;
const TODAY = '2026-12-10T09:00:00Z';

const appVersion = JSON.parse(readFileSync(path.join(dir, '../../../package.json'), 'utf8')).version;
test('there is a fixture for every release so far, and for this version', () => {
  const have = fixtures.map((f) => f.version);
  for (const v of ['1.0.0', '1.1.0', '1.2.0', '1.3.0', appVersion]) {
    assert.ok(have.includes(v), `No fixture for ${v}: when you bump the version, run test/compat/make-all.sh HEAD=${v} (README, "Data format")`);
  }
});

function unpack(fx) {
  const root = mkdtempSync(path.join(tmpdir(), `lqb-old-${fx.version}-`));
  for (const f of fx.files) {
    const full = path.join(root, f.path);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, f.text);
    utimesSync(full, new Date(f.mtimeMs), new Date(f.mtimeMs));
  }
  return root;
}
const clock = (iso) => { let t = Date.parse(iso); const f = () => new Date(t); f.advance = (min) => { t += min * 60000; }; return f; };
async function openPc(root, pc, userId, role, now) {
  const store = createFolderStore({ fs: createNodeFs(root), pc, by: () => userId, now, pollMs: 0 });
  await store.start();
  const app = createApp({ store, me: { userId }, role, now });
  await app.ready;
  return { store, app };
}
// The same view of the board the fixture recorded from the old version.
const shownTasks = (s) => s.tasks.map((x) => ({ id: x.id, machine: x.machine, title: x.title ?? null, jobNumber: x.jobNumber ?? null, status: x.status, assignee: x.assignee ?? null, parts: x.parts ?? null, urgent: Boolean(x.urgent), description: x.description ?? null, dueDate: x.dueDate ?? null, repeat: x.repeat ?? null })).sort((a, b) => (a.id < b.id ? -1 : 1));
/** Every field `old` had is still in `now` with the same value, except the ones this test changed. */
function keeps(old, now, changed = [], where = '') {
  for (const [k, v] of Object.entries(old || {})) {
    if (changed.includes(k)) continue;
    assert.ok(now && k in now, `${where}: field "${k}" was lost`);
    if (v && typeof v === 'object' && !Array.isArray(v)) keeps(v, now[k], [], `${where}.${k}`);
    else assert.deepEqual(now[k], v, `${where}: field "${k}" changed`);
  }
}

for (const fx of fixtures) {
  test(`${fx.version} data: opens, not read-only, and shows the same work`, async () => {
    const root = unpack(fx);
    const { store, app } = await openPc(root, 'pc-new', 'lead', 'admin', clock(TODAY));
    assert.equal(store.status.ok, true);
    assert.equal(store.status.readOnly, false);
    const s = app.state;
    assert.deepEqual(shownTasks(s), fx.shown.tasks);
    assert.deepEqual([...s.jobs.values()].map((j) => ({ jobNumber: j.jobNumber, partName: j.partName })).sort((a, b) => (a.jobNumber < b.jobNumber ? -1 : 1)), fx.shown.jobs);
    assert.deepEqual(s.people.map((p) => ({ id: p.id, label: p.label })).sort((a, b) => (a.id < b.id ? -1 : 1)), fx.shown.people);
    assert.deepEqual(s.reasons, fx.shown.reasons);
    assert.deepEqual((s.comments || []).map((c) => ({ taskId: c.taskId, text: c.text })).sort((a, b) => (a.text < b.text ? -1 : 1)), fx.shown.comments);
    assert.deepEqual(s.history.map((r) => ({ taskId: r.taskId, weekId: r.weekId })).sort((a, b) => (a.taskId < b.taskId ? -1 : 1)), fx.shown.history);
    assert.equal(app.hasAdminPin(), fx.shown.hasAdminPin);
    if (fx.shown.mrBatches) {
      assert.deepEqual(s.mrBatches.map((b) => ({ from: b.from, to: b.to, by: b.by, reprint: b.reprint })), fx.shown.mrBatches);
      assert.equal(nextMrNumber(s.mrBatches), Math.max(...fx.shown.mrBatches.map((b) => b.to)) + 1, 'the next MR tag starts after every printed one');
    } else assert.deepEqual(s.mrBatches, [], 'no MR print runs before 1.3');
    const shownReq = (s.mrRequests || []).map((x) => ({ mr: x.mr || null, status: x.status, parent: x.parent || null, parts: (x.fields && x.fields.parts) || '', tasks: (x.taskIds || []).length })).sort((a, b) => (String(a.mr) < String(b.mr) ? -1 : 1));
    if (fx.shown.mrRequests) {
      assert.deepEqual(shownReq, fx.shown.mrRequests);
      for (const x of s.mrRequests) for (const id of x.taskIds || []) assert.ok(s.tasks.some((t) => t.id === id && t.mr === x.mr), `task ${id} of ${x.mr}`);
    } else assert.deepEqual(shownReq, [], 'no tag photo requests before 1.7');
    if (fx.shown.mrPhotos) {
      const photos = s.mrRequests.filter((x) => x.photos && x.photos.some((p) => p.tags)).map((x) => ({ mr: x.mr, status: x.status, mrFrom: x.mrFrom, where: x.photos[0].where || null, tags: x.photos[0].tags || 1, crop: Boolean(x.photos[0].crop), dueDate: x.fields.dueDate || '', neededBy: x.fields.neededBy || '', taskNeededBy: ((s.tasks.find((t) => (x.taskIds || []).includes(t.id)) || {}).neededBy) || null })).sort((a, b) => (a.mr < b.mr ? -1 : 1));
      assert.deepEqual(photos, fx.shown.mrPhotos);
    }
    if (fx.shown.production) {
      assert.deepEqual((s.mrRequests || []).filter((x) => x.kind === 'prd').map((x) => ({ mr: x.mr, status: x.status, fields: x.fields, tasks: s.tasks.filter((t) => (x.taskIds || []).includes(t.id)).map((t) => ({ mr: t.mr, parts: t.parts, reason: t.reason, reasonOther: t.reasonOther ?? null })) })).sort((a, b) => (a.mr < b.mr ? -1 : 1)), fx.shown.production);
      assert.deepEqual(s.prdBatches.map((b) => ({ from: b.from, to: b.to, by: b.by })), fx.shown.prdBatches);
    } else assert.deepEqual(s.prdBatches, [], 'no production codes before 1.10');
    assert.deepEqual(s.owners, fx.shown.owners || { turns: [], start: null, swaps: {} }, 'machine owners (from 1.12)');
    assert.deepEqual(s.today, fx.shown.today || {}, 'Today lines (from 1.12)');
    assert.deepEqual(s.layouts, fx.shown.layouts || {}, 'personal layouts (from 1.14)');
    if (fx.shown.folders) {
      const job = s.jobs.get('2238');
      assert.deepEqual({ ...s.jobFolders, tasks: s.tasks.filter((x) => x.folder).map((x) => ({ id: x.id, mr: x.mr, path: x.folder.path, says: x.folderReason ?? null, counted: x.counted ?? null })), job: job.folder, cmmCount: job.cmmCount }, fx.shown.folders, 'job folders (from 1.17)');
    } else assert.deepEqual(s.jobFolders, { on: false, issues: [] }, 'job folders stay off until the lead turns them on');
    if (fx.shown.others) {
      assert.deepEqual(s.tasks.filter((x) => x.other).map((x) => ({ id: x.id, title: x.title, mr: x.mr, min: x.estimateOverrideMin, jobNumber: x.jobNumber, machine: x.machine })), fx.shown.others, 'Other tasks (from 1.16)');
      assert.deepEqual(s.numbers, fx.shown.numbers);
    }
    assert.deepEqual(s.itemReasons, fx.shown.itemReasons || ['Reports', 'Programming', 'Follow-up'], 'Task List reasons (from 1.13)');
    assert.deepEqual(s.colors, fx.shown.colors || {}, 'job colors (from 1.13)');
    if (fx.shown.items) assert.deepEqual([...s.tasks.map((x) => ({ id: x.id, x })), ...s.history.map((r) => ({ id: r.taskId, x: r }))].filter((e) => e.x.machine === 'Task List' && e.x.reason)
      .map(({ id, x }) => ({ id, reason: x.reason, reasonOther: x.reasonOther ?? null, links: Object.keys(x.linkedJobs || {}).filter((k) => x.linkedJobs[k]) })).sort((a, b) => (a.id < b.id ? -1 : 1)), fx.shown.items, 'reasons and links of Task List items');
    assert.equal(await app.checkAdminPin('1234'), true, 'the old admin PIN still unlocks');
    // What the screens work out from each job doesn't trip on fields the old version never wrote.
    const est = estimateFn(s);
    for (const t of s.tasks.filter((x) => x.machine !== 'Task List')) {
      const m = est(t);
      assert.ok(m == null || Number.isFinite(m), `estimate for ${t.id}`);
      assert.doesNotThrow(() => timeLeft(t, m, new Date(TODAY)));
    }
    app.close(); store.stop();
  });

  test(`${fx.version} data: today's housekeeping runs on it`, async () => {
    const root = unpack(fx);
    const now = clock(TODAY);
    const { store, app } = await openPc(root, 'pc-new', 'lead', 'admin', now);
    await app.ensureDefaults();
    await ensureNextRepeats(app);
    const d = now(); d.setUTCHours(0, 0, 0, 0);
    await foldFinished(app, store, 'pc-new', { finishedBefore: d });
    now.advance(30);
    await store.compact();
    const r = await runDailyBackup({ app, store, fs: createNodeFs(root), now, holder: 'pc-new', canDelete: true });
    assert.equal(r.wrote, 'backups/board-2026-12-10.json');
    const board = JSON.parse(readFileSync(path.join(root, 'board.json'), 'utf8'));
    assert.ok(board.formatVersion <= OLDEST_READABLE_FORMAT, `board.json format ${board.formatVersion} would lock out ${fx.version}`);
    // The work is all still there after the fold and compaction.
    await store.refresh();
    assert.deepEqual(shownTasks(app.state).map((t) => t.id), fx.shown.tasks.map((t) => t.id));
    app.close(); store.stop();
  });

  test(`${fx.version} data: edits keep every field the old version wrote, in a format it still reads`, async () => {
    const root = unpack(fx);
    const now = clock(TODAY);
    const lead = await openPc(root, 'pc-new', 'lead', 'admin', now);
    const { ids } = fx.shown;
    const before = {};
    for (const id of Object.values(ids)) before[id] = await lead.store.getDoc(`tasks/${id}`);
    const jobBefore = await lead.store.getDoc('jobs/2238');
    const peopleBefore = { alex: await lead.store.getDoc('people/alex'), sam: await lead.store.getDoc('people/sam') };
    assert.ok(peopleBefore.alex && peopleBefore.sam);

    // A day's edits with the current app, on the lead's PC and on a tablet.
    now.advance(5); await lead.app.setStatus(ids.waitOpen, 'in_progress');
    await lead.app.toggleUrgent(ids.atosC);
    await lead.app.setPartsDone(ids.cmm1, 5);
    await lead.app.addLink(ids.cmm1, { path: 'S:\\Jobs\\2238\\report.pdf', label: 'Report' });
    await lead.app.updateCard(ids.tl3, { description: 'Two packs.' }, { descBase: before[ids.tl3]?.descriptionRev ?? null });
    await lead.app.updateJob('2238', { partName: 'Gear (rev B)' });
    await lead.app.addPerson({ userId: 'kim', label: 'Kim' });
    await lead.app.addDowntime({ kind: 'now', machine: 'Atos Q', reason: 'Breakdown' });
    const tab = await openPc(root, 'pc-tab2', 'alex', 'team', now);
    now.advance(5); await tab.app.setOwnStatus(ids.atosC, ids.atosC && before[ids.atosC]?.status === 'in_progress' ? 'paused' : 'in_progress');
    await tab.app.addComment(ids.cmm1, 'Checked on the new app.');
    await lead.store.refresh();

    const changed = {
      [ids.waitOpen]: ['status', 'statusLog', 'startedAt', 'startedBy'],
      [ids.atosC]: ['urgent', 'urgentAt', 'urgentBy', 'status', 'statusLog'],
      [ids.cmm1]: ['partsDone', 'partsDoneAt', 'partsDoneBy', 'links'],
      [ids.tl3]: ['description', 'descriptionRev', 'descriptionBy', 'descriptionAt'],
    };
    for (const [name, id] of Object.entries(ids)) {
      const old = before[id];
      if (!old) continue; // finished work that the old version had already folded into history
      keeps(old, await lead.store.getDoc(`tasks/${id}`), changed[id] || [], `${fx.version} task ${name}`);
    }
    keeps(jobBefore, await lead.store.getDoc('jobs/2238'), ['partName'], `${fx.version} job 2238`);
    for (const id of ['alex', 'sam']) keeps(peopleBefore[id], await lead.store.getDoc(`people/${id}`), [], `${fx.version} person ${id}`);

    // Every file the current app wrote is in a format the old version reads (it would go read-only otherwise).
    const written = [];
    (function walk(d) {
      for (const e of readdirSync(path.join(root, d), { withFileTypes: true })) {
        const rel = d ? `${d}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel); else if (rel.startsWith('changes/') && (rel.includes('_pc-new_') || rel.includes('_pc-tab2_'))) written.push(rel);
      }
    })('');
    assert.ok(written.length >= 8, `change files written: ${written.length}`);
    for (const rel of written) {
      const c = JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
      assert.ok(c.formatVersion <= OLDEST_READABLE_FORMAT, `${rel} has format ${c.formatVersion}`);
    }
    for (const p of [lead, tab]) { p.app.close(); p.store.stop(); }
  });

  test(`${fx.version} data: its backups import into the current app`, async () => {
    const files = [fx.backup, ...fx.files.filter((f) => f.path.startsWith('backups/')).map((f) => f.text)];
    assert.ok(files.length >= 2, 'an exported backup and a daily backup');
    for (const text of files) {
      const snap = parseSnapshot(text);
      assert.equal(snap.error, undefined, snap.error);
      const store = createMemoryAdapter();
      const app = createApp({ store, me: { userId: 'lead' }, role: 'admin', now: clock(TODAY) });
      await app.ready;
      await app.importSnapshot(snap);
      const ids = (s) => s.tasks.map((t) => t.id).sort();
      assert.deepEqual(ids(app.state), snap.tasks.map((t) => t.id).sort());
      assert.equal(app.state.history.length, Object.values(snap.history).reduce((n, w) => n + Object.keys(w.records).length, 0));
      // And a backup the current app makes of it still parses.
      assert.equal(parseSnapshot(JSON.stringify(buildSnapshot(app.state, new Date(TODAY)))).error, undefined);
      app.close();
    }
  });
}

test('the current app still writes the format the oldest release reads', () => {
  assert.equal(FORMAT_VERSION, OLDEST_READABLE_FORMAT, 'Raising FORMAT_VERSION locks older PCs out (read-only): only for a change they would misread, and say so in the release notes.');
});
