// Admin PCs keep their own copy of the newest daily backups, in case the share itself is lost.
import { promises as fsp } from 'node:fs';
import path from 'node:path';

const DAILY_RE = /^board-\d{4}-\d{2}-\d{2}\.json$/;
const KEEP = 14;

export async function mirrorLatestBackup(dataRoot, localDir) {
  let names;
  try { names = (await fsp.readdir(path.join(dataRoot, 'backups'))).filter((n) => DAILY_RE.test(n)).sort(); } catch { return { copied: null }; }
  if (!names.length) return { copied: null };
  const latest = names.at(-1);
  await fsp.mkdir(localDir, { recursive: true });
  const target = path.join(localDir, latest);
  let copied = null;
  try { await fsp.access(target); } catch {
    await fsp.copyFile(path.join(dataRoot, 'backups', latest), `${target}.tmp`);
    await fsp.rename(`${target}.tmp`, target);
    copied = latest;
  }
  const local = (await fsp.readdir(localDir)).filter((n) => DAILY_RE.test(n)).sort();
  for (const old of local.slice(0, Math.max(0, local.length - KEEP))) await fsp.rm(path.join(localDir, old)).catch(() => {});
  return { copied: copied ?? latest };
}
