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
  const { lastBackupAt, ...otherSettings } = settings || {};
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
  let pending = null;
  let hourly = null;
  let stopped = false;
  const report = () => onStatus({ ...status });

  async function writeArchive(join, entry, state) {
    let existing = { version: 1, weeks: {} };
    try { existing = JSON.parse(await fs.readFile(join(entry.file), 'utf8')); } catch { /* new file */ }
    for (const w of entry.weeks) {
      const records = {};
      for (const { weekId, ...r } of state.history) if (weekId === w) records[r.taskId] = r;
      existing.weeks[w] = { records };
    }
    await fs.writeFile(join(entry.file), JSON.stringify(existing, null, 2), 'utf8');
    for (const w of entry.weeks) await store.deleteDoc(`history/${w}`); // only after the file is written
  }

  async function runNow({ force = false } = {}) {
    if (stopped || status.running) return;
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
      for (const entry of plan.archive) await writeArchive(join, entry, state);
      lastKey = key;
      status.lastOk = t;
      status.lastError = null;
      if (changed) await app.saveSettings({ lastBackupAt: t.toISOString() }).catch(() => {});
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
      for (const [y, ws] of byYear) await writeArchive(joiner(folder), { file: `archive/${y}.json`, weeks: ws }, app.state);
      return weeks.length;
    },
    stop() {
      stopped = true;
      unsubscribe();
      if (pending) clearTimer(pending);
      if (hourly) clearTimer(hourly);
    },
  };
}
