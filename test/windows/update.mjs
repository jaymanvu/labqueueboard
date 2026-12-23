// Windows only (CI): really installs one version, and lets the app update itself to a newer one from a folder.
//   node test/windows/update.mjs <old setup.exe> <new setup.exe> <old version> <new version>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, statSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const { _electron: electron } = createRequire(import.meta.url)('playwright');
const [oldExe, newExe, oldV, newV] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const programs = path.join(process.env.LOCALAPPDATA, 'Programs');
const installed = () => { for (const d of existsSync(programs) ? readdirSync(programs) : []) { const f = path.join(programs, d, 'Lab Queue Board.exe'); if (existsSync(f)) return f; } return null; };
const ps = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim();
const version = () => { const f = installed(); try { return f ? ps(`(Get-Item '${f}').VersionInfo.ProductVersion`) : null; } catch { return null; } };
const running = () => Number(ps("@(Get-Process 'Lab Queue Board' -ErrorAction SilentlyContinue).Count"));
const until = async (what, fn, s = 120) => { for (let i = 0; i < s; i += 1) { if (await fn()) return; await wait(1000); } throw new Error(`never: ${what} (version ${version()}, running ${running()})`); };

const folder = mkdtempSync(path.join(tmpdir(), 'lqb-updates-'));
const name = `LabQueueBoard-Setup-${newV}.exe`;
copyFileSync(newExe, path.join(folder, name));
writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ version: newV, size: statSync(newExe).size, sha256: createHash('sha256').update(readFileSync(newExe)).digest('hex') }));

async function installOld() {
  execFileSync(oldExe, ['/S']);
  await until('the old version installed', () => String(version()).startsWith(oldV));
}
async function start() {
  const app = await electron.launch({ executablePath: installed(), env: { ...process.env, LQB_UPDATE_FOLDER: folder, LQB_USER_DATA: mkdtempSync(path.join(tmpdir(), 'lqb-user-')) } });
  const win = await app.firstWindow();
  let s; await until('the update found', async () => { s = await win.evaluate(() => window.lab.updates.status()); return s.state === 'ready'; }, 60);
  assert.deepEqual([s.next, s.needsAdmin, s.failed], [newV, false, null]);
  console.log('found', JSON.stringify(s));
  return { app, win };
}

await installOld();
console.log(`ok - installed ${version()}`);
const a = await start();
assert.equal(await a.win.evaluate(() => window.lab.updates.install()), true);
await until('the new version installed', () => String(version()).startsWith(newV));
await until('the app open again', () => running() > 0, 60);
console.log(`ok - Update now: ${version()} installed, and the app opened again`);
ps("Stop-Process -Name 'Lab Queue Board' -Force"); await wait(3000);

await installOld();
const b = await start();
await b.app.close().catch(() => {});
await until('the new version installed after closing', () => String(version()).startsWith(newV));
await wait(8000);
assert.equal(running(), 0, 'it stays closed');
console.log(`ok - closing the app: ${version()} installed, and it stays closed`);
process.exit(0);
