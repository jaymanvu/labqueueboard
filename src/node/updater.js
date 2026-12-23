// Auto-update (1.15.0). Every PC does both halves:
//  1. Ask GitHub for the newest release. A PC that can download it and write to the update folder puts the installer
//     there. One that can't does nothing.
//  2. Watch the update folder. A complete installer newer than this app is copied to this PC, checked, and offered.
// The only things it may ever delete in the update folder are this app's own installers (and their notes and unfinished
// copies) of versions older than one this PC has fully checked. Nothing else, there or anywhere on the shared drive.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fsp } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_UPDATE_FOLDER = 'M:\\Engineering\\Metrology\\TASKROUTING\\autoupdate';
export const RELEASE_API = 'https://api.github.com/repos/jaymanvu/labqueueboard/releases/latest';
const NAME = /^LabQueueBoard-Setup-(\d+\.\d+\.\d+)\.exe$/;
// An installer, its note, or an unfinished copy of either. Anything named differently is never touched.
const OURS = /^LabQueueBoard-Setup-(\d+\.\d+\.\d+)\.exe(\.json)?(\.[A-Za-z0-9-]+\.part)?$/;
const HEX = /^[0-9a-f]{64}$/;
export const MAX_TRIES = 2;

export const installerName = (v) => `LabQueueBoard-Setup-${v}.exe`;
export function compareVersions(a, b) {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
export async function sha256(file) {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}
const sizeOf = async (f) => { try { return (await fsp.stat(f)).size; } catch { return null; } };

/** The installer in GitHub's answer: {version, url, size, sha256}, or null when anything is missing or odd. */
export function releaseInstaller(json) {
  if (!json || json.draft || json.prerelease) return null;
  for (const a of json.assets || []) {
    const m = NAME.exec(a.name || '');
    const digest = String(a.digest || '').replace(/^sha256:/, '');
    if (m && json.tag_name === `v${m[1]}` && a.state !== 'starter' && HEX.test(digest) && a.size > 0 && /^https:\/\//.test(a.browser_download_url || '')) {
      return { version: m[1], url: a.browser_download_url, size: a.size, sha256: digest };
    }
  }
  return null;
}

/**
 * version: this app's; folder: the update folder; localDir: this PC's own place for downloads; fetch: the network.
 * Status: { state: 'current' | 'ready', next, file, folderOk, githubOk, checkedAt }.
 */
export function createUpdater({ version, folder, localDir, pcId, fetch, now = () => new Date(), api = RELEASE_API, onStatus = () => {} }) {
  const status = { state: 'current', next: null, file: null, folderOk: null, githubOk: null, checkedAt: null };
  let fromGitHub = null; // what GitHub said last, to check a file in the folder against
  let running = null;
  const set = (patch) => { Object.assign(status, patch); onStatus({ ...status }); };

  /** The folder is there, or can be made inside a parent that is there. Never makes a whole path. */
  async function folderReady({ create = false } = {}) {
    try { return (await fsp.stat(folder)).isDirectory(); } catch { /* not there */ }
    if (!create) return false;
    try { if (!(await fsp.stat(path.dirname(folder))).isDirectory()) return false; await fsp.mkdir(folder); return true; } catch { return false; }
  }
  const noteOf = async (v) => {
    try { const n = JSON.parse(await fsp.readFile(path.join(folder, `${installerName(v)}.json`), 'utf8')); return HEX.test(n.sha256) && n.size > 0 ? n : null; } catch { return null; }
  };
  /** Complete: its note is there and the size is right. The checksum is checked on this PC's own copy. */
  const complete = async (v) => { const n = await noteOf(v); return n && (await sizeOf(path.join(folder, installerName(v)))) === n.size ? n : null; };

  async function publish(r) {
    if (!(await folderReady({ create: true })) || await complete(r.version)) return;
    const name = installerName(r.version);
    const part = path.join(folder, `${name}.${pcId}.part`);
    // Can this PC write there? Asked before downloading anything.
    await fsp.writeFile(part, '');
    await fsp.mkdir(localDir, { recursive: true });
    const local = path.join(localDir, name);
    if ((await sizeOf(local)) !== r.size || (await sha256(local)) !== r.sha256) {
      const res = await fetch(r.url);
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(`${local}.download`));
      if ((await sizeOf(`${local}.download`)) !== r.size || (await sha256(`${local}.download`)) !== r.sha256) throw new Error('The download is not complete');
      await fsp.rename(`${local}.download`, local);
    }
    if (await complete(r.version)) return; // another PC was faster
    await fsp.copyFile(local, part);
    if ((await sha256(part)) !== r.sha256) throw new Error('The copy is not complete');
    await fsp.rename(part, path.join(folder, name));
    const note = path.join(folder, `${name}.json`);
    await fsp.writeFile(`${note}.${pcId}.part`, JSON.stringify({ version: r.version, size: r.size, sha256: r.sha256, at: now().toISOString() }, null, 1));
    await fsp.rename(`${note}.${pcId}.part`, note); // last: only now do the PCs see it
  }

  async function checkGitHub() {
    try {
      const res = await fetch(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'LabQueueBoard' } });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      fromGitHub = releaseInstaller(await res.json());
      set({ githubOk: true });
      if (fromGitHub && compareVersions(fromGitHub.version, version) > 0) await publish(fromGitHub);
    } catch { set({ githubOk: fromGitHub ? status.githubOk : false }); } // quietly: another PC may manage
  }

  async function checkFolder() {
    let names;
    try { names = await fsp.readdir(folder); } catch { set({ folderOk: false }); return; }
    const newer = names.map((n) => NAME.exec(n)).filter(Boolean).map((m) => m[1]).filter((v) => compareVersions(v, version) > 0).sort(compareVersions).reverse();
    for (const v of newer) {
      if (status.state === 'ready' && compareVersions(v, status.next) <= 0) break;
      try {
        const n = await complete(v);
        if (!n || (fromGitHub && fromGitHub.version === v && fromGitHub.sha256 !== n.sha256)) continue;
        await fsp.mkdir(localDir, { recursive: true });
        const local = path.join(localDir, installerName(v));
        if ((await sizeOf(local)) !== n.size || (await sha256(local)) !== n.sha256) {
          await fsp.copyFile(path.join(folder, installerName(v)), `${local}.copy`);
          if ((await sha256(`${local}.copy`)) !== n.sha256) continue;
          await fsp.rename(`${local}.copy`, local);
        }
        set({ state: 'ready', next: v, file: local, sha256: n.sha256 });
        break;
      } catch { /* try the one before it, and this one again next time */ }
    }
    set({ folderOk: true });
    if (status.state === 'ready') await removeOld(names, status.next);
  }

  /** Old installers go once a newer one is there and checked. In use on another PC: it stays until next time. */
  async function removeOld(names, newest) {
    if (!(await complete(newest))) return;
    for (const n of names) {
      const m = OURS.exec(n);
      if (m && compareVersions(m[1], newest) < 0) await fsp.unlink(path.join(folder, n)).catch(() => {});
    }
  }

  return {
    get status() { return { ...status }; },
    /** One check at a time. github: ask GitHub too (less often than the folder). */
    check({ github = false } = {}) {
      running = (running || Promise.resolve()).then(async () => { if (github) await checkGitHub(); await checkFolder(); set({ checkedAt: now().toISOString() }); }).catch(() => {});
      return running;
    },
    /** The checked installer, or null. Checked once more, right before it runs. */
    async installer() {
      if (status.state !== 'ready') return null;
      try { if ((await sha256(status.file)) === status.sha256) return status.file; } catch { /* gone */ }
      set({ state: 'current', next: null, file: null });
      return null;
    },
    /** Clear this PC's own copies of versions it already has (its own folder, never the shared one). */
    async tidyLocal() {
      let names = [];
      try { names = await fsp.readdir(localDir); } catch { return; }
      for (const n of names) {
        const m = /^LabQueueBoard-Setup-(\d+\.\d+\.\d+)\.exe(\.download|\.copy)?$/.exec(n);
        if (m && (m[2] || compareVersions(m[1], version) <= 0)) await fsp.rm(path.join(localDir, n), { force: true }).catch(() => {});
      }
    },
  };
}

/** After a restart: did the last try work? tries = {version, n}; returns {tries, failed}. */
export function afterStart(tries, version) {
  if (!tries || compareVersions(version, tries.version) >= 0) return { tries: null, failed: null };
  return { tries, failed: tries.n >= MAX_TRIES ? tries.version : null };
}
