/**
 * The spans a machine was down, as [startMs, endMs] (end Infinity = still down with no back time), from the
 * machine down time list (settings/downtime). Used to leave down time out of the time worked on a task.
 */
export function downSpans(downtime, machine) {
  const out = [];
  for (const e of downtime || []) {
    if (!e || e.machine !== machine) continue;
    const a = Date.parse(e.from);
    const b = e.to ? Date.parse(e.to) : Infinity;
    if (Number.isFinite(a) && b > a) out.push([a, b]);
  }
  return out;
}

/** Milliseconds of [a, b) not covered by any of the spans. */
function minusSpans(a, b, spans) {
  if (b <= a) return 0;
  const cut = spans.map(([s, e]) => [Math.max(s, a), Math.min(e, b)]).filter(([s, e]) => e > s).sort((x, y) => x[0] - y[0]);
  let covered = 0;
  let reach = a;
  for (const [s, e] of cut) {
    if (e <= reach) continue;
    covered += e - Math.max(s, reach);
    reach = e;
  }
  return b - a - covered;
}

/**
 * Minutes spent In progress up to doneAt, excluding paused or waiting spans and, when the machine's down
 * time is given ({downtime, machine}), the time the machine was down: a job doesn't run on a machine that
 * is down. The one rule for time worked: time left, "over by", and the actual time in History and Stats.
 * Null when the task was never In progress.
 */
export function actualMinutes(statusLog, doneAt, { downtime = null, machine = null } = {}) {
  if (!Array.isArray(statusLog)) return null;
  const log = [...statusLog].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const spans = downtime && machine ? downSpans(downtime, machine) : [];
  let ran = false;
  let start = null;
  let ms = 0;
  for (const e of log) {
    const t = Date.parse(e.at);
    if (e.status === 'in_progress') {
      ran = true;
      if (start === null) start = t;
    } else if (start !== null) {
      ms += minusSpans(start, t, spans);
      start = null;
    }
  }
  if (start !== null) ms += minusSpans(start, Date.parse(doneAt), spans);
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
