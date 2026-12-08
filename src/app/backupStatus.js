import { fmtClock } from '../core/format.js';

const DAY = 24 * 3600000;

/** Header text for the daily backup in the data folder; warns when none has run for 2 days. */
export function backupStatus(state, now = new Date()) {
  const s = state.settings || {};
  if (s.lastArchiveError) return { bad: true, text: `History archive needs attention: ${s.lastArchiveError}` };
  const last = s.lastDailyBackupAt ? new Date(s.lastDailyBackupAt) : null;
  if (!last) return { bad: false, text: 'First backup runs within a few minutes' };
  if (now - last > 2 * DAY) return { bad: true, text: `No backup since ${last.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} — open the app on an Admin or Team PC` };
  const sameDay = last.toDateString() === now.toDateString();
  return { bad: false, text: `Backup ${sameDay ? `today ${fmtClock(last)}` : last.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}` };
}
