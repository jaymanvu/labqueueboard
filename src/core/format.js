/** 24 -> "24 min", 60 -> "1 h", 116 -> "1 h 56 min", null -> "—". */
export function fmtMinutes(min) {
  if (min === null || min === undefined || Number.isNaN(min)) return '—';
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

const pad = (n) => String(n).padStart(2, '0');

/** Local time as "HH:MM". */
export function fmtClock(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local date as "YYYY-MM-DD". */
export function fmtIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
