// Synthetic jobs from the mockups — never real customer data.
export const job2238 = {
  jobNumber: '2238', partName: 'Gear', cavities: 4, partsPerShot: 4,
  atos: { minPerPart: 3 }, cmm: { minPerPart: 12, setupMin: 20 }, estimateFrom: {},
};
export const job4410NoCmm = {
  jobNumber: '4410', partName: 'Clip', cavities: 16, partsPerShot: 16,
  atos: { minPerPart: 2 }, estimateFrom: {},
};
const rec = (taskId, parts, actualMin, finishedAt, extra = {}) => ({
  taskId, machine: 'CMM', jobNumber: '2238', parts, reason: 'Re-check', assignee: null,
  finishedAt, doneBy: null, estimatedMin: null, actualMin, excluded: false, ...extra,
});
/** 2238 on CMM: ratios vs entered 68/68/44/68 -> median 1.1765 */
export const cmmRecords = [
  rec('h1', 4, 81, '2026-12-01T14:55:00Z'),
  rec('h2', 4, 79, '2026-11-27T13:30:00Z'),
  rec('h3', 2, 55, '2026-11-25T10:40:00Z'),
  rec('h4', 4, 77, '2026-11-19T09:30:00Z'),
];
export { rec as historyRecord };
