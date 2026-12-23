// Names of the job folders on M: (1.17.0): pure text rules, shared by the page and the part that touches the drive. In src/node because the installer packs only that folder and electron/.

export const DIMENSIONALS = '8 - Dimensionals';
export const KIND_FOLDER = { dev: '2. Development Dimensionals', prd: '1. In-process Measurements' };
export const SUBS = { stl: 'Counted STLs', cmm: 'Counted CMM' };

/** Same folder name but for capitals, spaces and the punctuation after its number. */
const plain = (s) => String(s).toLowerCase().replace(/[\s._-]+/g, ' ').trim();
export const sameName = (a, b) => plain(a) === plain(b);

/** "2026 Jobs 2261 -", "2006 - current jobs copied back over from archive"; not "2238 Vari-Roll". */
export const isYearFolder = (name) => /^(19|20)\d\d\b.*\bjobs?\b/i.test(name);
/** "2265 - Poly Nova - …" is job 2265's folder; "22650 - …" isn't. */
export function isJobFolder(name, jobNumber) {
  const jn = String(jobNumber || '').toLowerCase();
  const n = String(name).toLowerCase();
  return Boolean(jn) && n.startsWith(jn) && !/^[a-z0-9]/.test(n.slice(jn.length));
}

/** A tag's number standing on its own in a folder name. */
export const hasNumber = (name, number) => new RegExp(`(^|[^A-Za-z0-9])${String(number).replace(/[^A-Za-z0-9-]/g, '')}(?![0-9])`, 'i').test(name);

/** The Folder Reason as Windows allows it in a name. */
export function cleanReason(text) {
  // eslint-disable-next-line no-control-regex
  return String(text ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/^[\s-]+|[\s-]+$/g, '') || 'No reason';
}

/** 2026-12-23T… → "20261223", the PC's own date. */
export function dateStamp(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
export const taskFolderName = (date, number, reason) => `${date} - ${number} (${cleanReason(reason)})`;

/** What is in a folder name's brackets (the first "(" to the last ")"); null without any. */
export function reasonIn(name) {
  const a = name.indexOf('('); const b = name.lastIndexOf(')');
  return a >= 0 && b > a ? name.slice(a + 1, b).trim() : null;
}
/** The same name with only the brackets changed (added at the end when there are none). */
export function withReason(name, reason) {
  const a = name.indexOf('('); const b = name.lastIndexOf(')');
  const text = `(${cleanReason(reason)})`;
  return a >= 0 && b > a ? `${name.slice(0, a)}${text}${name.slice(b + 1)}` : `${name.trim()} ${text}`;
}

/**
 * What makes one CMM measurement: "1 pdf + 1 xls + 1 igs" → {pdf: 1, xls: 1, igs: 1}; null when it can't be read.
 * Blank is the default, one .xls file.
 */
export function parseRule(text) {
  const t = String(text ?? '').trim();
  if (!t) return { xls: 1 };
  const out = {};
  for (const bit of t.split(/[+,&]|\band\b/i)) {
    const m = /^\s*(?:(\d{1,2})\s*(?:[x×]\s+)?)?\.?([a-z0-9]{1,8})\s*(?:files?)?\s*$/i.exec(bit);
    if (!m || (m[1] && Number(m[1]) < 1) || /^\d+$/.test(m[2])) return null;
    const ext = m[2].toLowerCase();
    out[ext] = (out[ext] || 0) + Number(m[1] || 1);
  }
  return out;
}
export const ruleWords = (rule) => Object.entries(rule).map(([ext, n]) => `${n} .${ext}`).join(' + ');

/** Whole measurements in a folder's files ({ext: count}); .xlsx and .xlsm count as .xls, .stp as .step, .iges as .igs. */
const ALIKE = { xls: ['xls', 'xlsx', 'xlsm'], igs: ['igs', 'iges'], step: ['step', 'stp'], stp: ['stp', 'step'] };
export function measuredBy(rule, files) {
  const n = Object.entries(rule).map(([ext, need]) => Math.floor((ALIKE[ext] || [ext]).reduce((s, e) => s + (files[e] || 0), 0) / need));
  return n.length ? Math.min(...n) : 0;
}
