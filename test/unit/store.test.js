import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { createArtifactDbAdapter } from '../../src/store/artifactDb.js';
import { fakeClaudeDb } from '../fakes/fakeClaudeDb.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

const adapters = {
  memory: () => createMemoryAdapter(),
  artifactDb: () => createArtifactDbAdapter(fakeClaudeDb(createMemoryAdapter())),
};

for (const [name, make] of Object.entries(adapters)) {
  test(`${name}: collection watcher sees set, update and delete`, async () => {
    const s = make();
    const seen = [];
    const stop = s.watchCollection('tasks', (docs) => seen.push(docs.map((d) => `${d.id}:${d.data.n}`).sort().join(',')), () => {});
    await s.setDoc('tasks/a', { n: 1, keep: 'x' });
    await s.setDoc('tasks/b', { n: 2 });
    await s.setDoc('other/z', { n: 9 });
    await s.updateDoc('tasks/a', { n: 3 });
    await s.deleteDoc('tasks/b');
    await tick();
    stop();
    assert.equal(seen.at(-1), 'a:3');
    assert.ok(seen.includes('a:1,b:2'));
    assert.deepEqual(await s.getDoc('tasks/a'), { n: 3, keep: 'x' });
  });

  test(`${name}: updateDoc merges nested objects and replaces arrays`, async () => {
    const s = make();
    await s.setDoc('jobs/2238', { atos: { minPerPart: 3 }, log: [1, 2] });
    await s.updateDoc('jobs/2238', { atos: { setupMin: 5 }, log: [3] });
    assert.deepEqual(await s.getDoc('jobs/2238'), { atos: { minPerPart: 3, setupMin: 5 }, log: [3] });
  });

  test(`${name}: updateDoc on a missing document rejects`, async () => {
    const s = make();
    await assert.rejects(() => s.updateDoc('tasks/none', { n: 1 }));
  });

  test(`${name}: doc watcher and getDoc of a missing doc`, async () => {
    const s = make();
    const seen = [];
    const stop = s.watchDoc('settings/app', (d) => seen.push(d), () => {});
    await s.setDoc('settings/app', { folder: 'X' });
    await tick();
    stop();
    assert.deepEqual(seen, [null, { folder: 'X' }]);
    assert.equal(await s.getDoc('settings/nothing'), null);
  });

  test(`${name}: a lease held by one holder is refused to another`, async () => {
    const s = make();
    assert.equal(await s.acquireLease('locks/fold', 'tab-1', 60000), true);
    assert.equal(await s.acquireLease('locks/fold', 'tab-2', 60000), false);
    assert.equal(await s.acquireLease('locks/fold', 'tab-1', 60000), true);
  });

  test(`${name}: newId gives distinct path-safe ids`, () => {
    const s = make();
    const a = s.newId('tasks');
    assert.notEqual(a, s.newId('tasks'));
    assert.match(a, /^[A-Za-z0-9_-]+$/);
  });
}

test('fake db: deny hook refuses writes and fail() ends subscriptions with an error', async () => {
  const mem = createMemoryAdapter();
  const db = fakeClaudeDb(mem, { deny: (op, path) => (op === 'write' && path.startsWith('tasks/') ? 'permission_denied' : null) });
  const s = createArtifactDbAdapter(db);
  await assert.rejects(() => s.setDoc('tasks/a', { n: 1 }), (e) => e.code === 'permission_denied');
  let err = null;
  s.watchCollection('tasks', () => {}, (e) => { err = e; });
  db.fail('unavailable');
  assert.equal(err.code, 'unavailable');
});
