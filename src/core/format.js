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

/** Local time on the lab's 12-hour clock: "9:05 am", "2:30 pm", "12:05 am". */
export function fmtClock(date) {
  return fmt12(date.getHours(), date.getMinutes());
}

const fmt12 = (h, m) => `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;

/** A stored 'HH:MM' (lab hours, time inputs) as the 12-hour clock: '16:30' -> "4:30 pm"; anything else as it is. */
export function fmtHhmm(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? fmt12(Number(m[1]), Number(m[2])) : hhmm || '';
}

/** A whole hour as a short axis label: 9 -> "9 am", 12 -> "12 pm", 15 -> "3 pm". */
export const fmtHour = (h) => `${h % 12 || 12} ${h % 24 < 12 ? 'am' : 'pm'}`;

/** Local date as "YYYY-MM-DD". */
export function fmtIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
