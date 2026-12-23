// Auto-update: GitHub → the shared update folder → each PC, on real temp folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createUpdater, releaseInstaller, compareVersions, afterStart, installerName, DEFAULT_UPDATE_FOLDER } from '../../src/node/updater.js';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'lqb-up-'));
const hash = (b) => createHash('sha256').update(b).digest('hex');
const BODY = Buffer.from('installer '.repeat(500));
const release = (v, body = BODY, o = {}) => ({ tag_name: `v${v}`, draft: false, prerelease: false, assets: [{ name: 'LabQueueBoard-x.zip' }, { name: installerName(v), state: 'uploaded', size: body.length, digest: `sha256:${hash(body)}`, browser_download_url: `https://example.test/${v}.exe`, ...o }] });
const net = (json, body = BODY) => { const f = async (url) => { f.calls.push(url); if (json === null) throw new Error('offline'); return url.endsWith('.exe') ? new Response(body) : Response.json(json); }; f.calls = []; return f; };
const pc = (folder, fetch, o = {}) => createUpdater({ version: '1.15.0', folder, localDir: path.join(tmp(), 'updates'), pcId: 'pc1', fetch, ...o });

test('a PC with internet puts the installer in the folder; one without installs from it', async () => {
  const folder = path.join(tmp(), 'autoupdate'); // made by the app: its parent is there
  const a = pc(folder, net(release('1.16.0')));
  await a.check({ github: true });
  assert.deepEqual(readdirSync(folder).sort(), ['LabQueueBoard-Setup-1.16.0.exe', 'LabQueueBoard-Setup-1.16.0.exe.json']);
  assert.deepEqual([a.status.state, a.status.next], ['ready', '1.16.0']);
  const b = pc(folder, net(null), { pcId: 'pc2' });
  await b.check({ github: true });
  assert.equal(b.status.state, 'ready'); assert.equal(b.status.githubOk, false);
  assert.deepEqual(readFileSync(await b.installer()), BODY);
  const f = net(release('1.16.0'));
  await pc(folder, f, { pcId: 'pc3' }).check({ github: true });
  assert.equal(f.calls.length, 1, 'already there: not downloaded again');
});
test('no folder, or no way to write there: nothing is downloaded and nothing happens', async () => {
  const f = net(release('1.16.0'));
  const a = pc(path.join(tmp(), 'no', 'such', 'folder'), f);
  await a.check({ github: true });
  assert.deepEqual([a.status.state, a.status.folderOk, f.calls.length], ['current', false, 1]);
  const file = path.join(tmp(), 'file'); writeFileSync(file, 'x');
  const b = pc(file, f); await b.check({ github: true });
  assert.equal(b.status.state, 'current');
});
test('the same or an older version is left alone', async () => {
  for (const v of ['1.15.0', '1.14.0', '1.9.0']) {
    const folder = tmp(); const f = net(release(v)); const a = pc(folder, f);
    await a.check({ github: true });
    assert.deepEqual([a.status.state, readdirSync(folder), f.calls.length], ['current', [], 1]);
  }
});
test('a broken download never gets a finished name, and the next try mends it', async () => {
  const folder = tmp();
  await pc(folder, net(release('1.16.0'), BODY.subarray(0, 900))).check({ github: true });
  assert.ok(!existsSync(path.join(folder, installerName('1.16.0'))));
  const a = pc(folder, net(release('1.16.0')));
  await a.check({ github: true });
  assert.equal(a.status.state, 'ready');
  assert.equal(readdirSync(folder).filter((n) => n.endsWith('.part')).length, 0);
});
test('a half-copied or changed file in the folder is not used', async () => {
  const folder = tmp();
  const put = (v, body, note) => { writeFileSync(path.join(folder, installerName(v)), body); if (note) writeFileSync(path.join(folder, `${installerName(v)}.json`), JSON.stringify(note)); };
  put('1.18.0', BODY); // no note yet: still being copied
  put('1.17.0', Buffer.alloc(BODY.length, 'x'), { size: BODY.length, sha256: hash(BODY) }); // right size, wrong content
  const a = pc(folder, net(null)); await a.check();
  assert.equal(a.status.state, 'current');
  put('1.16.0', BODY, { size: BODY.length, sha256: hash(BODY) });
  await a.check();
  assert.equal(a.status.next, '1.16.0', 'the newest good one');
  // Swapped together with its note: a PC that reaches GitHub sees that it isn't the published one.
  const other = Buffer.from('something else'); const f2 = tmp();
  writeFileSync(path.join(f2, installerName('1.16.0')), other); writeFileSync(path.join(f2, `${installerName('1.16.0')}.json`), JSON.stringify({ size: other.length, sha256: hash(other) }));
  const c = pc(f2, net(release('1.16.0'))); await c.check({ github: true });
  assert.equal(c.status.state, 'current');
});
test('the copy is checked once more before it runs', async () => {
  const folder = tmp(); const a = pc(folder, net(release('1.16.0'))); await a.check({ github: true });
  writeFileSync(a.status.file, 'changed');
  assert.equal(await a.installer(), null); assert.equal(a.status.state, 'current');
  await a.check(); assert.ok(await a.installer());
});
test('old installers go once a newer one is checked; nothing else in the folder is ever deleted', async () => {
  const src = readFileSync(new URL('../../src/node/updater.js', import.meta.url), 'utf8');
  assert.deepEqual(src.match(/fsp\.(rm|unlink|rmdir)\([^)]*\)/g), ['fsp.unlink(path.join(folder, n)', 'fsp.rm(path.join(localDir, n)']);
  const folder = tmp();
  const keep = ['notes.txt', 'LabQueueBoard-Setup-1.0.0.exe.bak', 'Other-Setup-1.0.0.exe', 'LabQueueBoard-Setup-1.0.0 copy.exe', 'LabQueueBoard-1.0.0-win-x64.zip', `${installerName('1.17.0')}.pc9.part`];
  const old = [installerName('1.0.0'), `${installerName('1.0.0')}.json`, installerName('1.15.0'), `${installerName('1.14.0')}.pc7.part`, `${installerName('1.14.0')}.json.pc7.part`];
  for (const n of [...keep, ...old]) writeFileSync(path.join(folder, n), 'x');
  mkdirSync(path.join(folder, installerName('1.2.0'))); // a folder with such a name is not a file of ours
  const all = readdirSync(folder).sort();
  await pc(folder, net(null)).check({ github: true });
  assert.deepEqual(readdirSync(folder).sort(), all, 'no newer one yet: all stay');
  writeFileSync(path.join(folder, installerName('1.16.0')), Buffer.alloc(BODY.length, 'x'));
  writeFileSync(path.join(folder, `${installerName('1.16.0')}.json`), JSON.stringify({ size: BODY.length, sha256: hash(BODY) }));
  await pc(folder, net(null)).check();
  assert.equal(readdirSync(folder).length, all.length + 2, 'a newer one that is not good: all stay');
  writeFileSync(path.join(folder, installerName('1.16.0')), BODY);
  const a = pc(folder, net(null)); await a.check();
  assert.equal(a.status.state, 'ready');
  assert.deepEqual(readdirSync(folder).sort(), [...keep, installerName('1.2.0'), installerName('1.16.0'), `${installerName('1.16.0')}.json`].sort());
});
test('this PC\'s own copies: only versions it already has, and unfinished ones, go', async () => {
  const localDir = tmp(); for (const n of [installerName('1.15.0'), `${installerName('1.16.0')}.download`, 'keep.txt', installerName('1.17.0')]) writeFileSync(path.join(localDir, n), 'x');
  await pc(tmp(), net(null), { localDir }).tidyLocal();
  assert.deepEqual(readdirSync(localDir).sort(), [installerName('1.17.0'), 'keep.txt']);
});
test('GitHub answers: only a full, published installer with a checksum counts', () => {
  assert.equal(releaseInstaller(release('1.16.0')).version, '1.16.0');
  for (const bad of [null, {}, { ...release('1.16.0'), draft: true }, { ...release('1.16.0'), prerelease: true }, { ...release('1.16.0'), tag_name: 'v1.17.0' }, release('1.16.0', BODY, { digest: null }), release('1.16.0', BODY, { state: 'starter' }), release('1.16.0', BODY, { browser_download_url: 'http://x' })]) assert.equal(releaseInstaller(bad), null);
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0); assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  assert.equal(DEFAULT_UPDATE_FOLDER.split('\\').length, 5);
});
test('after a restart: worked, try again, or give up after two tries', () => {
  assert.deepEqual(afterStart(undefined, '1.15.0'), { tries: null, failed: null });
  assert.deepEqual(afterStart({ version: '1.16.0', n: 1 }, '1.16.0'), { tries: null, failed: null });
  assert.equal(afterStart({ version: '1.16.0', n: 1 }, '1.15.0').failed, null);
  assert.equal(afterStart({ version: '1.16.0', n: 2 }, '1.15.0').failed, '1.16.0');
});
