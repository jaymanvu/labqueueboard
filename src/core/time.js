/**
 * Minutes spent In progress up to doneAt, excluding paused or waiting spans.
 * Null when the task was never In progress.
 */
export function actualMinutes(statusLog, doneAt) {
  if (!Array.isArray(statusLog)) return null;
  const log = [...statusLog].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  let ran = false;
  let start = null;
  let ms = 0;
  for (const e of log) {
    const t = Date.parse(e.at);
    if (e.status === 'in_progress') {
      ran = true;
      if (start === null) start = t;
    } else if (start !== null) {
      ms += t - start;
      start = null;
    }
  }
  if (start !== null) ms += Date.parse(doneAt) - start;
  return ran ? Math.max(0, Math.round(ms / 60000)) : null;
}

/** The earliest In progress time in a status log (ISO), or null when the task never ran. */
export function firstStarted(statusLog) {
  if (!Array.isArray(statusLog)) return null;
  let first = null;
  for (const e of statusLog) {
    if (e && e.status === 'in_progress' && Number.isFinite(Date.parse(e.at)) && (first === null || Date.parse(e.at) < Date.parse(first))) first = e.at;
  }
  return first;
}

/** ISO week of the local calendar date, e.g. "2026-W49". */
export function isoWeekId(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}
