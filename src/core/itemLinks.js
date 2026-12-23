// Task List items linked to machine jobs (1.13.0). The link is on the item: linkedJobs {taskId: {at, by}}. Finishing one
// never finishes the other, and the link stays once both are in History.

/** Ids of the machine jobs an item (or its History record) is linked to, oldest link first. */
export const linkedIds = (item) => Object.entries((item && item.linkedJobs) || {}).filter(([, v]) => v)
  .sort(([a, x], [b, y]) => (String(x.at) < String(y.at) ? -1 : String(x.at) > String(y.at) ? 1 : a < b ? -1 : 1)).map(([id]) => id);

/** The title without its own job number in front ("2265 - PPAP Reports" on job 2265 → "PPAP Reports"): the colored tag shows it. */
export function titleWithoutJob(title, jobNumber) {
  const t = String(title || '');
  if (!jobNumber || jobNumber === '0000' || !t.toUpperCase().startsWith(String(jobNumber).toUpperCase())) return t;
  const m = /^(?:\s*[-–—:·|#]+\s*|\s+)(\S.*)$/s.exec(t.slice(jobNumber.length));
  return m ? m[1] : t;
}
