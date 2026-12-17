// Daily backup inside the data folder (run by whichever PC holds the backup lease):
//   backups/board-YYYY-MM-DD.json   one copy a day, kept 90 days
//   archive/YYYY.json               history weeks older than 12 months, then removed from the board
import { buildSnapshot, beforeRestoreName } from '../core/backup.js';
import { DAILY_KEEP_DAYS } from '../core/constants.js';
import { fmtIsoDate } from '../core/format.js';
import { archiveCandidates } from './fold.js';

const DAILY_RE = /^board-(\d{4})-(\d{2})-(\d{2})\.json$/;

async function safeWrite(fs, rel, text, check) {
  await fs.writeText(`${rel}.tmp`, text);
  const back = await fs.readText(`${rel}.tmp`);
  if (check) check(JSON.parse(back));
  await fs.rename(`${rel}.tmp`, rel);
}

/** Only a missing file counts as new; an unreadable or damaged one stops the archive step. */
async function readArchive(fs, rel) {
  if (!(await fs.exists(rel))) return { version: 1, weeks: {} };
  const parsed = JSON.parse(await fs.readText(rel));
  if (!parsed || typeof parsed.weeks !== 'object' || Array.isArray(parsed.weeks)) throw new Error(`${rel} is damaged — move it aside, then try again`);
  return parsed;
}

export async function archiveOldHistory({ app, store, fs, now }) {
  const weeks = archiveCandidates(app.state.historyWeeks, now());
  const byYear = new Map();
  for (const w of weeks) { const y = w.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(w); }
  let moved = 0;
  for (const [y, ws] of byYear) {
    const rel = `archive/${y}.json`;
    const archive = await readArchive(fs, rel);
    const done = [];
    for (const w of ws) {
      const doc = await store.getDoc(`history/${w}`);
      if (!doc) continue;
      archive.weeks[w] = { records: doc.records || {} };
      done.push(w);
    }
    if (!done.length) continue;
    await safeWrite(fs, rel, JSON.stringify(archive), (back) => { for (const w of done) if (!back.weeks[w]) throw new Error(`Archive check failed for ${w}`); });
    for (const w of done) await store.deleteDoc(`history/${w}`); // only once the archive is safely in place
    moved += done.length;
  }
  return moved;
}

export async function runDailyBackup({ app, store, fs, now = () => new Date(), holder, canDelete = true }) {
  if (!(await store.acquireLease('locks/backup', holder, 10 * 60000))) return { skipped: 'busy', wrote: null };
  const t = now();
  const today = fmtIsoDate(t);
  const rel = `backups/board-${today}.json`;
  let wrote = null;
  if (!(await fs.exists(rel))) {
    const snap = buildSnapshot(app.state, t);
    await safeWrite(fs, rel, JSON.stringify(snap), (back) => { if (back.version !== snap.version) throw new Error('Backup check failed'); });
    wrote = rel;
  }
  if (canDelete) {
    const midnight = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    for (const f of await fs.list('backups')) {
      const m = DAILY_RE.exec(f.name);
      if (!m) continue;
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (Math.round((midnight - d) / 86400000) > DAILY_KEEP_DAYS) await fs.remove(`backups/${f.name}`).catch(() => {});
    }
  }
  let archived = 0;
  let archiveError = null;
  try { archived = await archiveOldHistory({ app, store, fs, now }); } catch (e) { archiveError = (e && e.message) || String(e); }
  await app.saveSettings({ lastDailyBackupAt: t.toISOString(), ...(archiveError ? { lastArchiveError: archiveError } : { lastArchiveError: null }) });
  return { wrote, archived, archiveError };
}

/**
 * Before a restore replaces the board, save the board as it is now in backups/before-restore-<time>.json,
 * so the restore can be undone. The name is outside the daily pattern, so the 90-day clean-up keeps it.
 */
export async function saveBeforeRestore({ app, fs, now = () => new Date() }) {
  const t = now();
  const rel = `backups/${beforeRestoreName(t)}`;
  const snap = buildSnapshot(app.state, t);
  await safeWrite(fs, rel, JSON.stringify(snap), (back) => { if (back.version !== snap.version || back.tasks.length !== snap.tasks.length) throw new Error('Backup check failed'); });
  return rel;
}
