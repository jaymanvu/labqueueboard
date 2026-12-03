import { fmtClock } from '../core/format.js';

/** Header text for the backup state, for any admin window. */
export function backupStatus(state, runnerStatus, hasDesktop, now = new Date()) {
  if (runnerStatus) {
    const { lastOk, lastError } = runnerStatus;
    if (lastError) return { bad: true, text: lastOk ? `Backup failed — last saved ${fmtClock(lastOk)}` : `Backup failed — ${lastError}` };
    if (lastOk) return { bad: false, text: `Backup saved ${fmtClock(lastOk)}` };
    return { bad: false, text: 'Starting backup…' };
  }
  // lastBackupRunAt: the desktop app's last successful check (written at most hourly, even when
  // nothing changed), so a quiet weekend doesn't look like a missing backup.
  const times = [state.settings.lastBackupAt, state.settings.lastBackupRunAt].filter(Boolean).map((v) => new Date(v));
  const last = times.length ? new Date(Math.max(...times)) : null;
  if (last && now - last > 24 * 3600000) return { bad: true, text: 'No backup in the last day — open the desktop app on the admin PC' };
  if (last) return { bad: false, text: `Last backup ${fmtClock(last)} (desktop app)` };
  if (state.settings.folder && !hasDesktop) return { bad: true, text: 'No backup yet — open the desktop app on the admin PC' };
  return { bad: false, text: 'Backups run from the desktop app on the admin PC' };
}
