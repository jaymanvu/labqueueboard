// Synthetic mockup data — never real customer jobs.
export const PEOPLE = [
  { id: 'lead', label: 'Lead' },
  { id: 'alex', label: 'Alex' },
  { id: 'sam', label: 'Sam' },
  { id: 'jordan', label: 'Jordan' },
  { id: 'priya', label: 'Priya' },
];
export const JOBS = [
  { jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 }, estimateFrom: {} },
  { jobNumber: '1513', partName: 'Lever', cavities: 8, partsPerShot: 8, atos: { minPerPart: 3 }, cmm: { minPerPart: 15 }, estimateFrom: {} },
  { jobNumber: '3071', partName: 'Housing', cavities: 2, partsPerShot: 2, atos: { minPerPart: 5 }, cmm: { minPerPart: 25, setupMin: 20 }, estimateFrom: {} },
  { jobNumber: '2894', partName: 'Bracket', cavities: 4, partsPerShot: 4, atos: { minPerPart: 5 }, cmm: { minPerPart: 10, setupMin: 15 }, estimateFrom: {} },
  { jobNumber: '4410', partName: 'Clip', cavities: 16, partsPerShot: 16, atos: { minPerPart: 2 }, estimateFrom: {} },
];
// [id, machine, job, parts, reason, assignee, status, urgent, started (default 08:30 UTC)]
const T = [
  ['q1', 'Atos Q', '2238', 8, 'First article', 'alex', 'in_progress'],
  ['q2', 'Atos Q', '1513', 16, 'Tool change', null, 'waiting', true],
  ['q3', 'Atos Q', '3071', 4, 'Process change', 'alex', 'waiting'],
  ['q4', 'Atos Q', '4410', 32, 'Re-check', null, 'waiting'],
  ['c1', 'Atos C', '2894', 8, 'First article', 'jordan', 'in_progress'],
  ['c2', 'Atos C', '1513', 8, 'Customer return', 'jordan', 'paused'],
  ['c3', 'Atos C', '2238', 4, 'Tool change', null, 'waiting'],
  ['m1', 'CMM', '3071', 2, 'First article', 'priya', 'in_progress'],
  ['m2', 'CMM', '2238', 4, 'Customer return', null, 'waiting', true],
  ['m3', 'CMM', '2894', 8, 'Process change', 'sam', 'waiting'],
  ['m4', 'CMM', '1513', 4, 'Re-check', null, 'waiting'],
  // Clarity round 2 (C2B3): one running job that is on track, so the normal case can be seen next to the overruns above
  // (every other running job started at 08:30 and is over its estimate by 10:42). 1513 on the CMM: 4 × 15 = 60 min,
  // started 10:20, so 22 min worked and 38 min left.
  ['m5', 'CMM', '1513', 4, 'Re-check', 'sam', 'in_progress', false, '2026-12-02T10:20:00Z'],
];
// [taskId, finishedAt, job, machine, parts, reason, doneBy, estimatedMin, actualMin]
const H = [
  ['h01', '2026-12-02T10:05:00Z', '2894', 'Atos Q', 4, 'First article', 'sam', 20, 26],
  ['h02', '2026-12-02T09:12:00Z', '1513', 'CMM', 2, 'Re-check', 'priya', 30, 34],
  ['h03', '2026-12-01T16:40:00Z', '3071', 'Atos C', 8, 'Customer return', 'jordan', 40, 38],
  ['h04', '2026-12-01T14:55:00Z', '2238', 'CMM', 4, 'First article', 'priya', 68, 81],
  ['h05', '2026-12-01T11:20:00Z', '4410', 'Atos Q', 32, 'Process change', 'alex', 64, 59],
  ['h06', '2026-11-30T15:10:00Z', '2238', 'Atos Q', 8, 'Tool change', 'alex', 24, 22],
  ['h07', '2026-11-30T09:45:00Z', '1513', 'Atos C', 16, 'First article', 'jordan', 48, 55],
  ['h08', '2026-11-27T13:30:00Z', '2238', 'CMM', 4, 'Re-check', 'priya', 68, 79],
  ['h09', '2026-11-27T08:50:00Z', '1513', 'Atos Q', 8, 'Tool change', 'sam', 24, 29],
  ['h10', '2026-11-26T15:15:00Z', '2238', 'Atos C', 4, 'Process change', 'jordan', 12, 13],
  ['h11', '2026-11-25T10:40:00Z', '2238', 'CMM', 2, 'First article', 'sam', 44, 55],
  ['h12', '2026-11-24T14:05:00Z', '2238', 'Atos Q', 8, 'First article', 'alex', 24, 25],
  ['h13', '2026-11-23T11:10:00Z', '1513', 'Atos Q', 16, 'Customer return', 'alex', 48, 52],
  ['h14', '2026-11-19T09:30:00Z', '2238', 'CMM', 4, 'Tool change', 'priya', 68, 77],
];

const weekOf = { '2026-12': '2026-W49', '2026-11-30': '2026-W49', '2026-11': '2026-W48' };
function week(iso) {
  if (iso >= '2026-11-30') return '2026-W49';
  if (iso >= '2026-11-23') return '2026-W48';
  return '2026-W47';
}

/** Writes the mockup data into a memory adapter. extraCmm adds that many waiting CMM tasks. */
export function seedMockup(mem, { extraCmm = 0, now = '2026-12-02T08:00:00Z' } = {}) {
  for (const p of PEOPLE) mem.setDoc(`people/${p.id}`, { label: p.label, active: true });
  for (const j of JOBS) mem.setDoc(`jobs/${j.jobNumber}`, j);
  mem.setDoc('settings/reasons', { list: ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check'] });
  const rows = [...T];
  for (let i = 0; i < extraCmm; i++) rows.push([`x${i}`, 'CMM', '2894', 4, 'Re-check', null, 'waiting']);
  rows.forEach(([id, machine, jobNumber, parts, reason, assignee, status, urgent, started], i) => {
    const log = [{ status: 'waiting', at: now, by: 'lead' }];
    if (status !== 'waiting') log.push({ status: 'in_progress', at: started || '2026-12-02T08:30:00Z', by: 'lead' });
    if (status === 'paused') log.push({ status: 'paused', at: '2026-12-02T09:15:00Z', by: 'lead' });
    mem.setDoc(`tasks/${id}`, {
      machine, jobNumber, parts, reason, reasonOther: null, assignee, urgent: Boolean(urgent), status, rank: i + 1,
      estimateOverrideMin: null, excludeFromHistory: false, statusLog: log, createdAt: now, createdBy: 'lead', doneAt: null, doneBy: null,
    });
  });
  const weeks = {};
  for (const [taskId, finishedAt, jobNumber, machine, parts, reason, doneBy, estimatedMin, actualMin] of H) {
    (weeks[week(finishedAt)] ||= {})[taskId] = { taskId, machine, jobNumber, parts, reason, reasonOther: null, assignee: doneBy, finishedAt, doneBy, estimatedMin, actualMin, excluded: false };
  }
  for (const [w, records] of Object.entries(weeks)) mem.setDoc(`history/${w}`, { records });
}
void weekOf;
