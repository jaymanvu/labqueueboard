// One color per job number (1.13.0): white text on a colored tag. A job's color is saved (settings/colors, by job) so it never
// changes by itself; a new job gets the color furthest from those in use, looking first at the jobs with work on the board.
import { GENERAL_JOB } from './constants.js';
import { jobDocId } from './jobs.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const rgbOf = (hex) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));

/** '#0F766E' → its place in OKLab, where distance is close to how different two colors look. */
export function labOf(hex) {
  const [r, g, b] = rgbOf(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function hexOf(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  if (rgb.some((c) => c < -0.0005 || c > 1.0005)) return null;
  return `#${rgb.map((c) => Math.round(gam(Math.min(1, Math.max(0, c))) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
export const colorDistance = (a, b) => { const p = labOf(a); const q = labOf(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
/** Contrast of white text on the color (4.5 or more reads well at any size). */
export const whiteContrast = (hex) => { const [r, g, b] = rgbOf(hex); return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05); };

/** The colors to choose from, most different first. No plain red (Late and the Today line use it) and no grey. */
export const PALETTE = (() => {
  const pool = [];
  for (const L of [0.4, 0.48, 0.56]) {
    for (let h = 0; h < 360; h += 12) {
      if (h > 12 && h < 42) continue;
      for (const top of [0.24, 0.09]) {
        let hex = null;
        for (let C = top; C > 0.06 && !hex; C -= 0.01) hex = hexOf(L, C, h);
        if (hex && whiteContrast(hex) >= 4.6 && !pool.includes(hex)) pool.push(hex);
      }
    }
  }
  const out = ['#0F766E'];
  while (out.length < 36) {
    let best = null;
    for (const c of pool) {
      const d = Math.min(...out.map((x) => colorDistance(x, c)));
      if (!best || d > best.d) best = { c, d };
    }
    out.push(best.c);
  }
  return out;
})();

export const validColor = (c) => typeof c === 'string' && /^#[0-9A-F]{6}$/i.test(c);

const FAR = 0.35; // beyond this two colors are simply different
/** The palette color furthest from those in use: first from `board` (jobs with work on the board), then from `others`. */
export function pickColor(board, others = []) {
  const near = (c, list) => list.reduce((m, x) => Math.min(m, colorDistance(c, x)), FAR);
  let best = null;
  for (const c of PALETTE) {
    const uses = others.filter((x) => x === c).length;
    const score = near(c, board) + 0.5 * near(c, others) - 0.001 * uses;
    if (!best || score > best.score + 1e-9) best = { c, score };
  }
  return best.c;
}

/**
 * Colors for the jobs that have none yet. saved: {jobDocId: '#RRGGBB'}; onBoard: job numbers with unfinished work.
 * @returns {Map<string, string>} job number → color, only the new ones
 */
export function missingColors(jobNumbers, saved, onBoard = new Set()) {
  const real = jobNumbers.filter((jn) => jn !== GENERAL_JOB);
  const board = [];
  const others = [];
  const add = (jn, c) => (onBoard.has(jn) ? board : others).push(c);
  const missing = [];
  for (const jn of real) { const c = saved[jobDocId(jn)]; if (validColor(c)) add(jn, c.toUpperCase()); else missing.push(jn); }
  missing.sort((a, b) => Number(onBoard.has(b)) - Number(onBoard.has(a)) || a.localeCompare(b, undefined, { numeric: true }));
  const out = new Map();
  for (const jn of missing) { const c = pickColor(board, others); out.set(jn, c); add(jn, c); }
  return out;
}

const cache = new WeakMap();
/** The job's color: the saved one, else (until it is saved) one worked out the same way on every PC. null for 0000 or an unknown job. */
export function jobColor(state, jobNumber) {
  if (!jobNumber || jobNumber === GENERAL_JOB || !state.jobs.has(jobNumber)) return null;
  const saved = state.colors || {};
  const c = saved[jobDocId(jobNumber)];
  if (validColor(c)) return c;
  let hit = cache.get(state.jobs);
  if (!hit || hit.saved !== state.colors) { hit = { saved: state.colors, map: missingColors([...state.jobs.keys()], saved) }; cache.set(state.jobs, hit); }
  return hit.map.get(jobNumber) || null;
}
