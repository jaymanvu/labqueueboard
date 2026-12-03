import { buildSnapshot, backupPlan } from '../core/backup.js';
import { fmtIsoDate } from '../core/format.js';
import { archiveCandidates } from '../app/fold.js';

const CHANGE_DELAY_MS = 60000;
const HOURLY_MS = 60 * 60000;

function joiner(folder) {
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
  const base = folder.replace(/[\\/]+$/, '');
  return (...parts) => [base, ...parts].join(sep);
}

/** Snapshot text without the fields that change on every save, to tell real changes apart. */
function contentKey(snap) {
  const { savedAt, settings, ...rest } = snap;
  const { lastBackupAt, lastBackupRunAt, ...otherSettings } = settings || {};
  return JSON.stringify({ ...rest, settings: otherSettings });
}

/**
 * Backs the board up to the server folder from the installed desktop app (admin PC only).
 * Writes at most a minute after a change and at least hourly; one dated copy a day, kept 90 days;
 * history older than 12 months goes to archive/YYYY.json, then leaves the database.
 */
export function startBackupRunner({ app, store, desktop, now = () => new Date(), setTimer = setTimeout, clearTimer = clearTimeout, onStatus = () => {} }) {
  const fs = desktop.fs;
  const status = { lastOk: null, lastError: null, running: false };
  let lastDaily = null;
  let lastKey = null;
  let lastRunRecorded = 0;
  let pending = null;
  let hourly = null;
  let stopped = false;
  let paused = false;
  const report = () => onStatus({ ...status });

  /** The yearly archive as it is on disk. Only a missing file counts as new; anything unreadable stops the run. */
  async function readArchive(path) {
    if (!(await fs.exists(path))) return { version: 1, weeks: {} };
    const parsed = JSON.parse(await fs.readFile(path, 'utf8'));
    if (!parsed || typeof parsed.weeks !== 'object' || Array.isArray(parsed.weeks)) {
      throw new Error(`${path} is damaged — move it aside, then back up again`);
    }
    return parsed;
  }

  /** Add weeks to archive/YYYY.json (write a temp file, check it, swap it in), then remove them from the database. */
  async function writeArchive(join, entry) {
    const path = join(...entry.file.split('/'));
    const archive = await readArchive(path);
    const moved = [];
    for (const w of entry.weeks) {
      const doc = await store.getDoc(`history/${w}`); // fresh copy, not the one in memory
      if (!doc) continue;
      archive.weeks[w] = { records: doc.records || {} };
      moved.push(w);
    }
    if (!moved.length) return;
    const tmp = `${path}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(archive, null, 2), 'utf8');
    const check = JSON.parse(await fs.readFile(tmp, 'utf8'));
    for (const w of moved) if (!check.weeks[w]) throw new Error(`Archive check failed for ${w}`);
    await fs.rename(tmp, path);
    for (const w of moved) await store.deleteDoc(`history/${w}`); // only after the file is safely in place
  }

  async function runNow({ force = false } = {}) {
    if (stopped || paused || status.running) return;
    const c = app.state.connection;
    if (c && (!c.ok || c.offline || c.confirmed === false)) {
      status.lastError = 'Waiting for a live connection to the board';
      report();
      return;
    }
    const folder = app.state.settings.folder;
    if (!folder) {
      status.lastError = 'No backup folder set — add it in Settings.';
      report();
      return;
    }
    status.running = true;
    const t = now();
    const join = joiner(folder);
    try {
      const state = app.state;
      const snap = buildSnapshot(state, t);
      const key = contentKey(snap);
      let existingDaily = [];
      try { existingDaily = (await fs.readdir(join('backups'))).map((e) => e.name); } catch { /* none yet */ }
      if (existingDaily.includes(`queue-board-${fmtIsoDate(t)}.json`)) lastDaily = fmtIsoDate(t); // keep today's first copy
      const plan = backupPlan({ now: t, lastDaily, existingDaily, archiveWeeks: archiveCandidates(state.historyWeeks, t) });
      await fs.mkdir(join('backups'), { recursive: true });
      await fs.mkdir(join('archive'), { recursive: true });
      const text = JSON.stringify(snap, null, 2);
      const changed = force || key !== lastKey;
      if (changed) await fs.writeFile(join('queue-board.json'), text, 'utf8');
      if (plan.writeDaily) {
        await fs.writeFile(join(...plan.writeDaily.split('/')), text, 'utf8');
        lastDaily = fmtIsoDate(t);
      }
      for (const p of plan.deleteDaily) {
        try { await desktop.shell.trashItem(join(...p.split('/'))); } catch { /* leave it; never delete outright */ }
      }
      for (const entry of plan.archive) await writeArchive(join, entry);
      lastKey = key;
      status.lastOk = t;
      status.lastError = null;
      const runDue = t - lastRunRecorded >= HOURLY_MS;
      if (changed) await app.saveSettings({ lastBackupAt: t.toISOString(), lastBackupRunAt: t.toISOString() }).catch(() => {});
      else if (runDue) await app.saveSettings({ lastBackupRunAt: t.toISOString() }).catch(() => {});
      if (changed || runDue) lastRunRecorded = t.getTime();
    } catch (e) {
      status.lastError = String((e && e.message) || e);
    } finally {
      status.running = false;
      report();
    }
  }

  const unsubscribe = app.subscribe(() => {
    if (pending || stopped) return;
    pending = setTimer(async () => { pending = null; await runNow(); }, CHANGE_DELAY_MS);
  });
  const scheduleHourly = () => {
    hourly = setTimer(async () => { await runNow(); if (!stopped) scheduleHourly(); }, HOURLY_MS);
  };
  scheduleHourly();
  const ready = runNow();

  return {
    ready,
    runNow,
    get status() { return { ...status }; },
    /** Archive the oldest live history weeks now (used when the database is full). */
    async archiveOldest(count = 4) {
      const folder = app.state.settings.folder;
      if (!folder) throw new Error('No backup folder set — add it in Settings.');
      const weeks = [...app.state.historyWeeks].sort().slice(0, count);
      const byYear = new Map();
      for (const w of weeks) { const y = w.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(w); }
      for (const [y, ws] of byYear) await writeArchive(joiner(folder), { file: `archive/${y}.json`, weeks: ws });
      return weeks.length;
    },
    /** Hold backups (e.g. during an import) until resume(). */
    pause() { paused = true; },
    resume() { paused = false; },
    stop() {
      stopped = true;
      unsubscribe();
      if (pending) clearTimer(pending);
      if (hourly) clearTimer(hourly);
    },
  };
}
