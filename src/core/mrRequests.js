// MR requests: what was read from photos of filled-in measurement request tags (see README, "Tag photos"). A photo can
// hold several tags: each becomes its own request, and they share the photo (photos[].where says which tag it is).
//
// Data folder: mrRequests/{id} — one document per tag. The id is the tag's number (MR-000123) when the QR code or
// the printed number could be read, otherwise photo-<random>. Photos live in photos/ (moved there from inbox/).
//   {mr, mrFrom ('qr' | 'printed' | 'paired' | 'typed'), photos: [{path, at, by, qr, where, tags}], fields: {jobNumber, shots, parts, requester, dateRun, dateDroppedOff, reason,
//    parentMr}, unsure: [field], note, readAt, status, taskIds, parent, addedAt, addedBy, dismissedAt, dismissedBy}
// status: 'check' (a person looks at it), 'added' (became a task), 'extra' (an extra bag of another request),
//         'dismissed' (not a request). An extra bag whose parent hasn't come in yet stays 'check' with parentMr set.
import { GENERAL_JOB, OTHER_REASON, UNASSIGNED } from './constants.js';
import { normalizeJobNumber, partsPerShotOf } from './jobs.js';
import { kindOfNumber, mrId, parseMrId, tagNumber } from './mrTags.js';

export const TAG_FIELDS = ['jobNumber', 'shots', 'parts', 'requester', 'dueDate', 'neededBy', 'dateRun', 'dateDroppedOff', 'reason', 'parentMr'];
/**
 * Production's "CMM Request" tag (kind 'prd', numbered PRD-000001 by a sticker): the job number, when the run started,
 * when the sample was taken, and which check it is. Every one of them is needed.
 */
export const PRD_FIELDS = ['jobNumber', 'runStart', 'sampleDate', 'sampleTime', 'checkType'];
export const CHECK_TYPES = { FO: 'First-off', IP: 'In-process', LO: 'Last-off' };
export const isPrd = (req) => Boolean(req && (req.kind === 'prd' || kindOfNumber(req.mr) === 'prd'));
/** The fields a request has: production tags have their own. */
export const fieldsOf = (req) => (isPrd(req) ? PRD_FIELDS : TAG_FIELDS);
export const FIELD_LABEL = {
  runStart: 'Start of run', sampleDate: 'Sample date', sampleTime: 'Time', checkType: 'Check',
  jobNumber: 'Job number', shots: '# of shots', parts: '# of parts', requester: 'Requester', dueDate: 'Due date (as written)',
  neededBy: 'Needed by', dateRun: 'Date run',
  dateDroppedOff: 'Date dropped off', reason: 'Reason', parentMr: 'Parent MR',
};
export const PHOTO_EXT = /\.(jpe?g|png|webp)$/i;
/** Photos the app can't open (iPhone HEIC, RAW): they stay in the inbox and are named in the Tag photos window. */
export const OTHER_IMAGE_EXT = /\.(heic|heif|dng|tiff?|bmp|gif)$/i;

const str = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());

/** A YYYY-MM-DD date that exists, between 2000 and 2100, or ''. */
export function isoDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v));
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && y <= 2100 && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? m[0] : '';
}

/** The digits of a count ("12", "12 pcs", "x12") or '' when there is none. */
export const countText = (v) => { const m = /\d+/.exec(str(v)); return m ? String(Number(m[0])) : ''; };

/**
 * Tidy what Claude read: every field a string ('' when the box is empty), counts as digits, the Parent MR as
 * MR-000123 (or '' when the boxes are empty), unsure limited to known fields.
 */
export function cleanReading(raw = {}, kind = raw.kind) {
  if (kind === 'prd') {
    const fields = Object.fromEntries(PRD_FIELDS.map((k) => [k, str(raw[k])]));
    if (!CHECK_TYPES[fields.checkType]) fields.checkType = '';
    return {
      kind, fields, unsure: [...new Set((raw.unsure || []).filter((k) => PRD_FIELDS.includes(k)))],
      printedMr: tagNumber(raw.mrNumber, 'prd') || '', notTag: Boolean(raw.notTag), note: str(raw.note),
    };
  }
  const fields = {};
  for (const k of TAG_FIELDS) fields[k] = str(raw[k]);
  fields.shots = countText(fields.shots);
  // Needed by: the Due date as a calendar date, only when Claude could tell which day it is.
  fields.neededBy = fields.dueDate ? isoDate(raw.dueDateIso) : '';
  fields.parts = countText(fields.parts);
  const p = parseMrId(fields.parentMr);
  fields.parentMr = p ? mrId(p) : '';
  const unsure = [...new Set((raw.unsure || []).filter((k) => TAG_FIELDS.includes(k)))];
  const printed = parseMrId(raw.mrNumber);
  return { fields, unsure, printedMr: printed ? mrId(printed) : '', notTag: Boolean(raw.notTag), note: str(raw.note) };
}

/** The document id for a request: its MR or PRD number, or a photo- id when the number couldn't be read. */
export const requestDocId = (mr, newId) => (kindOfNumber(mr) ? mr : `photo-${newId}`);

/** Parts from the tag: # of parts, else # of shots × the job's parts per shot, else null. */
export function partsFrom(fields, job) {
  const parts = Number(fields.parts);
  if (Number.isInteger(parts) && parts > 0) return parts;
  const shots = Number(fields.shots);
  const per = partsPerShotOf(job);
  return Number.isInteger(shots) && shots > 0 && per ? shots * per : null;
}

/**
 * The board's reason for the tag's words: a reason from the list when the words name one ("first article for PPAP"),
 * else Other with the words (cut to 60 characters; the description keeps them all).
 */
export function reasonFrom(text, reasons) {
  const t = str(text);
  const hit = (reasons || []).filter((r) => r !== OTHER_REASON).find((r) => t.toLowerCase().includes(r.toLowerCase()));
  if (hit) return { reason: hit, reasonOther: null };
  return { reason: OTHER_REASON, reasonOther: t.length > 60 ? `${t.slice(0, 59)}…` : t };
}

/** The board's reason for a production check: one from the list that says the same ("In process check"), else Other. */
export function checkReason(type, reasons) {
  const words = CHECK_TYPES[type] || '';
  const plain = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');
  const hit = words && (reasons || []).find((r) => r !== OTHER_REASON && plain(r).includes(plain(words)));
  return hit ? { reason: hit, reasonOther: null } : { reason: OTHER_REASON, reasonOther: words };
}

/** The task's description: the whole reason as written, then the dates and the tag's number. */
export function descriptionFrom(req) {
  const f = req.fields || {};
  if (isPrd(req)) {
    return [`Production check${CHECK_TYPES[f.checkType] ? `: ${CHECK_TYPES[f.checkType]}` : ''}`, f.runStart && `Start of run: ${f.runStart}`,
      (f.sampleDate || f.sampleTime) && `Sample: ${[f.sampleDate, f.sampleTime].filter(Boolean).join(', ')}`, req.mr && `Tag ${req.mr}`].filter(Boolean).join('\n');
  }
  return [f.reason, f.dueDate && `Due date: ${f.dueDate}`, f.dateRun && `Date run: ${f.dateRun}`, f.dateDroppedOff && `Dropped off: ${f.dateDroppedOff}`, req.mr && `Tag ${req.mr}`]
    .filter(Boolean).join('\n');
}

/**
 * What still stops a request from going to Unassigned by itself (each a short reason for the person checking it), or
 * [] when it can. Only a clean reading goes by itself: a known MR number, nothing marked unsure in the fields a task
 * needs, a job already in the Job library, a parts count, a reason, and no Parent MR.
 */
export function autoProblems(req, state) {
  const f = req.fields || {};
  const out = [];
  if (!req.mr) out.push("The tag's number couldn't be read.");
  else if (req.mrFrom === 'printed') out.push('Check the tag number: it was read from the printed text, not its QR code.');
  else if (req.mrFrom === 'paired') out.push("Check the tag number: it was matched to the only QR code left in the photo.");
  if (req.notTag) out.push("This doesn't look like a measurement request tag or a production CMM Request tag.");
  const prd = isPrd(req);
  const unsure = (req.unsure || []).filter((k) => (prd ? PRD_FIELDS : ['jobNumber', 'shots', 'parts', 'reason', 'parentMr']).includes(k));
  if (unsure.length) out.push(`Not sure of: ${unsure.map((k) => FIELD_LABEL[k]).join(', ')}.`);
  const jn = normalizeJobNumber(f.jobNumber);
  const job = jn && state.jobs.get(jn);
  if (!jn) out.push('No job number.');
  else if (jn === GENERAL_JOB) out.push('Job 0000 is for Task List items.');
  else if (!job) out.push(`Job ${jn} isn't in the Job library yet.`);
  if (prd) {
    if (job && !partsPerShotOf(job)) out.push(`Job ${jn} has no parts per shot in the Job library, so one shot can't be turned into parts.`);
    if (!CHECK_TYPES[f.checkType]) out.push('First-off, In-process or Last-off: none (or more than one) is marked.');
    const blank = ['runStart', 'sampleDate', 'sampleTime'].filter((k) => !f[k]);
    if (blank.length) out.push(`Left blank: ${blank.map((k) => FIELD_LABEL[k]).join(', ')}.`);
    return out;
  }
  if (job && !partsFrom(f, job)) out.push(f.shots && !f.parts ? `Job ${jn} has no parts per shot, so the shots can't be turned into parts.` : 'No number of parts.');
  if (!str(f.reason)) out.push('No reason.');
  if (f.dueDate && !isoDate(f.neededBy)) out.push(`Due date "${f.dueDate}" could mean more than one day: set Needed by.`);
  if ((req.unsure || []).includes('dueDate') && f.neededBy) out.push('Not sure of the Due date: check Needed by.');
  if (f.parentMr) out.push(`Parent MR ${f.parentMr}: an extra bag.`);
  return out;
}

/** The addTask arguments for a request going to Unassigned (machine chosen later). */
export function taskFrom(req, state) {
  const f = req.fields || {};
  const jn = normalizeJobNumber(f.jobNumber);
  // A production check is one shot: the job's parts per shot.
  if (isPrd(req)) return { machine: UNASSIGNED, jobNumber: jn, parts: partsPerShotOf(state.jobs.get(jn)), ...checkReason(f.checkType, state.reasons), requestedBy: '', description: descriptionFrom(req), mr: req.mr || null, neededBy: null };
  return {
    machine: UNASSIGNED, jobNumber: jn, parts: partsFrom(f, state.jobs.get(jn)),
    ...reasonFrom(f.reason, state.reasons), requestedBy: str(f.requester), description: descriptionFrom(req), mr: req.mr || null,
    neededBy: isoDate(f.neededBy) || null,
  };
}

/** The request an extra bag points to, when it has come in (by MR number). */
export const parentOf = (req, requests) => (req.fields && req.fields.parentMr ? requests.find((r) => r.mr === req.fields.parentMr) || null : null);

/** Requests that need a person, newest first; extra bags waiting for their parent are listed after them. */
export function toCheck(requests) {
  const open = requests.filter((r) => r.status === 'check');
  const by = (a, b) => (String(a.readAt) < String(b.readAt) ? 1 : -1);
  return [...open.filter((r) => !(r.fields && r.fields.parentMr)).sort(by), ...open.filter((r) => r.fields && r.fields.parentMr).sort(by)];
}

/** Extra bags of a request (by its MR number). */
export const extrasOf = (req, requests) => (req.mr ? requests.filter((r) => r.status === 'extra' && r.parent === req.mr) : []);
