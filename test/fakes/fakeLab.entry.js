// Bundled into test/out/fake.js and injected before the page loads: a stand-in for window.lab
// (electron/preload.cjs) with an in-memory data folder holding the mockup data.
import { createMemFs } from './memFs.js';
import { seedMockup } from './seed.js';
import { createFolderStore } from '../../src/store/folder/folderStore.js';
import { hashPin } from '../../src/core/pin.js';
import { FORMAT_VERSION } from '../../src/store/folder/changes.js';
import { linkAction } from '../../src/node/linkPath.js';
import { isoWeekId } from '../../src/core/time.js';
// ?fixture=1.0.0: a data folder written by that release (test/fixtures/compat), for the compatibility check.
// (esbuild bundles every lqb-*.json in the folder for this pattern.)
const loadFixture = (v) => import(`../fixtures/compat/lqb-${v}.json`).then((m) => m.default);

import { createJobFolders } from '../../src/node/jobFolders.js';
import { drive, put } from './memDrive.js';

const q = new URLSearchParams(location.search);
// Kept in window.name: it survives reloads of this tab (storage for file:// pages doesn't, reliably).
const KEY = 'lqb-fake:';
const saved = window.name.startsWith(KEY) ? JSON.parse(window.name.slice(KEY.length)) : null;
const fs = createMemFs();
let config;
const tv = { on: false };
const downloads = [];
const tagCalls = [];
// Tag photos: ?claudeKey=1 gives this PC a key; __fake.claudeReply(r) sets the next readings (a list, used in order).
const claude = { hasKey: q.get('claudeKey') === '1', replies: [], calls: [] };
const phone = { on: false, key: 1, fn: null, wifi: '', poster: null, hosts: ['192.168.1.20', '10.0.0.5', 'LAB-PC'] };
const phoneStatus = () => ({ on: phone.on, error: null, port: 8377, wifi: phone.wifi, poster: phone.poster && { address: phone.poster.address, works: phone.poster.key === phone.key && phone.hosts.includes(phone.poster.address) }, addresses: phone.on ? phone.hosts.map((address, i) => ({ address, name: ['Wi-Fi', 'Ethernet', 'pc-name'][i], url: `http://${address}:8377/p/key${phone.key}abcdefghij` })) : [] });
const DEFAULT_READING = { mrNumber: null, jobNumber: '2238', shots: null, parts: '8', requester: 'Priya', dueDate: null, dueDateIso: null, dateRun: '30 Nov', dateDroppedOff: '2 Dec', reason: 'First article for PPAP, full layout', parentMr: null, unsure: [], note: null };
let tagResult = null;
// Pop-up notifications: every one the page asks for (shown only while this PC has them on, as in electron/main.mjs).
const notes = [];
let noteClick = null;
// File links: every call is recorded; paths in `missing` are reported as gone; Browse returns `pick`.
const links = { calls: [], missing: new Set(), pick: { file: 'S:\\Jobs\\2238\\GOM report 2238.pdf', folder: '\\\\lab-server\\metrology\\2238\\CAD' } };
const linkOs = {
  exists: async (p) => !links.missing.has(p),
  openPath: async () => '',
  showItemInFolder: () => {},
};
let deny = { prefix: q.get('denyWrites') || null };

async function seed() {
  if (saved) {
    for (const [p, f] of saved.files) fs._files.set(p, f);
    config = saved.config;
    return;
  }
  const role = q.get('role') || 'admin';
  config = { pcId: 'pc-test', folder: q.get('folder') === 'none' ? undefined : 'S:/Queue', role: q.get('role') === 'none' ? undefined : role };
  if (role === 'admin') config.person = q.get('person') || 'lead';
  if (q.get('notify') === '1') config.notifications = true;
  if (q.get('fixture')) {
    const fx = await loadFixture(q.get('fixture'));
    // Written oldest first, so the in-memory share's file times keep the fixture's order and later saves come after.
    for (const f of [...fx.files].sort((a, b) => a.mtimeMs - b.mtimeMs)) await fs.writeText(f.path, f.text);
    return;
  }
  if (q.get('seed') === 'empty') { if (q.get('pin') !== 'none') await seedPin({}); return; }
  const docs = {};
  seedMockup({ setDoc: (p, d) => { docs[p] = structuredClone(d); } }, { extraCmm: Number(q.get('extraCmm') || 0) });
  if (q.get('doneYesterday') === '1') {
    docs['tasks/y1'] = {
      machine: 'Atos Q', jobNumber: '2894', parts: 4, reason: 'Re-check', reasonOther: null, assignee: 'sam', urgent: false,
      status: 'done', rank: 99, estimateOverrideMin: null, excludeFromHistory: false,
      statusLog: [{ status: 'in_progress', at: '2026-12-01T09:00:00Z', by: 'lead' }, { status: 'done', at: '2026-12-01T09:30:00Z', by: 'lead' }],
      createdAt: '2026-12-01T08:00:00Z', createdBy: 'lead', doneAt: '2026-12-01T09:30:00Z', doneBy: 'lead',
    };
  }
  if (q.get('taskList') !== '0') seedTaskList(docs);
  if (q.get('seed') === 'busy') seedBusy(docs);
  if (q.get('stats') === '1') seedStats(docs);
  if (q.get('unassigned') === '1') seedUnassigned(docs);
  if (q.get('setups') === '1') seedSetups(docs);
  // ?links=1 (1.13.0): Task List items with job numbers, reasons and links to machine jobs, and finished ones in History.
  if (q.get('links') === '1') seedLinks(docs);
  // ?week=1 (1.12.0): machine owners from this week (Mon 30 Nov), and a Today line set at 8:12 (on the CMM: yesterday).
  if (q.get('week') === '1') {
    docs['settings/owners'] = { turns: ['sam', 'priya', 'alex'], start: '2026-11-30', swaps: { '2026-12-14': { 'Atos C': 'jordan' } } };
    const wait = (m) => Object.entries(docs).filter(([p, d]) => p.startsWith('tasks/') && d.machine === m && d.status === 'waiting')
      .sort(([, a], [, b]) => Number(b.urgent) - Number(a.urgent) || a.rank - b.rank).map(([p]) => p.slice(6));
    const line = (m, n, at) => ({ above: wait(m).slice(0, n), below: wait(m).slice(n), at, by: 'lead' });
    docs['settings/today'] = { 'Atos Q': line('Atos Q', 2, new Date(2026, 11, 2, 8, 12).toISOString()), 'Atos C': line('Atos C', 1, new Date(2026, 11, 2, 8, 12).toISOString()), CMM: line('CMM', 2, new Date(2026, 11, 1, 8, 5).toISOString()) };
  }
  if (q.get('pin') !== 'none') docs['settings/app'] = { adminPin: await hashPin('1234'), lastDailyBackupAt: '2026-12-02T07:00:00Z' };
  if (q.get('backup') === '1') fs._files.set('backups/board-2026-12-01.json', { text: JSON.stringify(backupSnapshot()), mtimeMs: 1 });
  fs._files.set('board.json', { text: JSON.stringify({ formatVersion: FORMAT_VERSION, savedAt: null, docs, folded: {} }), mtimeMs: 1 });
}
function seedLinks(docs) {
  const at = '2026-12-01T09:00:00Z';
  const link = (...ids) => ({ linkedJobs: Object.fromEntries(ids.map((id) => [id, { at, by: 'lead' }])) });
  const item = (id, title, jobNumber, assignee, o = {}) => { docs[`tasks/${id}`] = { machine: 'Task List', title, jobNumber, assignee, description: '', dueDate: null, dueLog: [], repeat: null, seriesId: null, occurrence: 1,
    urgent: false, status: 'waiting', rank: 30, statusLog: [], createdAt: at, createdBy: 'lead', assignedAt: at, doneAt: null, doneBy: null, excludeFromHistory: true, ...o }; };
  item('k1', '2238 - PPAP reports', '2238', 'alex', { reason: 'Reports', ...link('q1') });
  item('k2', 'Capability report', '3071', 'alex', { rank: 31, reason: 'Reports', dueDate: '2026-12-02', ...link('q3') });
  item('k3', 'Send results to customer', '2894', 'jordan', { reason: 'Follow-up' });
  item('k4', 'Write new CMM program', '4410', 'priya', { reason: 'Other', reasonOther: 'Fixture design' });
  const done = (id, day, title, jobNumber, who, reason, dueDate, links = []) => { const w = isoWeekId(new Date(`${day}T15:00:00Z`)); const doc = (docs[`history/${w}`] ||= { records: {} });
    doc.records[id] = { taskId: id, title, description: '', machine: 'Task List', jobNumber, assignee: who, doneBy: who, reason, reasonOther: null, dueDate, createdAt: '2026-11-20T09:00:00Z', createdBy: 'lead', finishedAt: `${day}T15:00:00Z`, comments: [], dueLog: [], estimatedMin: null, actualMin: null, excluded: true, ...(links.length ? link(...links) : {}) }; };
  const w = isoWeekId(new Date('2026-11-27T15:00:00Z'));
  (docs[`history/${w}`] ||= { records: {} }).records.hm1 = { taskId: 'hm1', machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'First article', reasonOther: null, assignee: 'sam', doneBy: 'sam', createdAt: '2026-11-25T09:00:00Z', startedAt: '2026-11-27T13:00:00Z', finishedAt: '2026-11-27T15:00:00Z', estimatedMin: 60, actualMin: 70, excluded: false, comments: [] };
  done('d1', '2026-12-01', 'PPAP reports', '2238', 'alex', 'Reports', '2026-12-04', ['hm1']);
  done('d2', '2026-11-30', 'Capability report', '3071', 'priya', 'Reports', '2026-11-28');
  done('d3', '2026-11-26', 'Calibrate height gauge', '0000', 'alex', null, null);
  done('d4', '2026-09-15', 'Write CMM program', '1513', 'sam', 'Programming', '2026-09-15');
}
/** ?setups=1 (1.6.0): job 6100 with three CMM and three Atos setups, added once: an Atos Q card and a running CMM card. */
function seedSetups(docs) {
  const cmm = [{ id: 'c1', name: 'Datum A up', minPerPart: 5, setupMin: 20 }, { id: 'c2', name: 'Flipped', minPerPart: 4, setupMin: 15 }, { id: 'c3', name: 'Side bores', minPerPart: 3, setupMin: 10 }];
  const atos = [{ id: 'a1', name: 'Top', minPerPart: 2, setupMin: 10 }, { id: 'a2', name: 'Bottom', minPerPart: 2, setupMin: 10 }, { id: 'a3', name: 'Side', minPerPart: 1, setupMin: 5 }];
  const sum = (l) => ({ minPerPart: l.reduce((a, x) => a + x.minPerPart, 0), setupMin: l.reduce((a, x) => a + x.setupMin, 0) });
  docs['jobs/6100'] = { jobNumber: '6100', partName: 'Housing', cavities: 1, partsPerShot: 1, estimateFrom: {}, setups: { cmm, atos }, cmm: sum(cmm), atos: sum(atos) };
  const base = { jobNumber: '6100', parts: 4, reason: 'First article', reasonOther: null, urgent: false, estimateOverrideMin: null, excludeFromHistory: false, requestId: 'r6100',
    createdAt: '2026-12-02T08:00:00Z', createdBy: 'lead', doneAt: null, doneBy: null };
  docs['tasks/s1'] = { ...base, machine: 'Atos Q', assignee: 'sam', status: 'waiting', rank: 50, setups: atos, setupsDone: 0, statusLog: [{ status: 'waiting', at: '2026-12-02T08:00:00Z', by: 'lead' }] };
  docs['tasks/s2'] = { ...base, machine: 'CMM', assignee: 'alex', status: 'in_progress', rank: 1, setups: cmm, setupsDone: 1,
    statusLog: [{ status: 'waiting', at: '2026-12-02T08:00:00Z', by: 'lead' }, { status: 'in_progress', at: '2026-12-02T09:50:00Z', by: 'alex' }] };
}
/** ?unassigned=1 (1.5.0): tasks with no machine yet, as an import or "Decide later" would leave them; one job has no times. */
function seedUnassigned(docs) {
  docs['jobs/5120'] = { jobNumber: '5120', partName: 'Bezel', cavities: 2, partsPerShot: 2, estimateFrom: {} };
  const rows = [['u1', '2238', 8, 'First article', null, true], ['u2', '4410', 32, 'Re-check', null, false], ['u3', '3071', 4, 'Customer return', 'sam', false],
    ['u4', '5120', 6, 'First article', null, false], ['u5', '2894', 16, 'Process change', null, false]];
  rows.forEach(([id, jobNumber, parts, reason, assignee, urgent], i) => {
    docs[`tasks/${id}`] = {
      machine: 'Unassigned', jobNumber, parts, reason, reasonOther: null, assignee, urgent, status: 'waiting', rank: 10 + i, estimateOverrideMin: null,
      excludeFromHistory: false, statusLog: [{ status: 'waiting', at: '2026-12-02T08:00:00Z', by: 'lead' }], createdAt: '2026-12-02T08:00:00Z', createdBy: 'lead', doneAt: null, doneBy: null,
    };
  });
}
/** ?seed=busy: a few weeks of queued work and upcoming Task List due dates, for the Calendar View demo. */
function seedBusy(docs) {
  const jobs = { 'Atos Q': ['2238', '3071', '2894', '4410', '1513'], 'Atos C': ['2894', '2238', '3071'], CMM: ['2238', '1513', '2894', '3071'] };
  const counts = { 'Atos Q': 18, 'Atos C': 9, CMM: 22 };
  const people = [null, 'alex', 'sam', 'jordan', 'priya'];
  const reasons = ['First article', 'Tool change', 'Process change', 'Re-check', 'Customer return'];
  for (const [machine, n] of Object.entries(counts)) {
    for (let i = 0; i < n; i += 1) {
      const id = `b-${machine.replace(/\W/g, '')}-${i}`;
      docs[`tasks/${id}`] = {
        machine, jobNumber: jobs[machine][i % jobs[machine].length], parts: 8 + ((i * 7) % 5) * 8, reason: reasons[i % 5], reasonOther: null,
        assignee: people[i % 5], urgent: false, status: 'waiting', rank: 100 + i, estimateOverrideMin: null, excludeFromHistory: false,
        statusLog: [{ status: 'waiting', at: '2026-12-01T08:00:00Z', by: 'lead' }], createdAt: '2026-12-01T08:00:00Z', createdBy: 'lead', doneAt: null, doneBy: null,
      };
    }
  }
  const items = [['Gauge R&R study', 'sam', '2026-12-11'], ['Calibrate CMM probe', 'priya', '2026-12-18'], ['Quarterly audit prep', 'lead', '2027-01-08'], ['Fixture inventory', 'jordan', '2026-12-22'], ['Update work instructions', 'alex', '2027-01-20']];
  items.forEach(([title, assignee, dueDate], i) => {
    docs[`tasks/bl${i}`] = {
      machine: 'Task List', jobNumber: '0000', title, description: '', dueDate, dueLog: [], repeat: null, seriesId: null, occurrence: 1,
      assignee, urgent: false, status: 'waiting', rank: 10 + i, statusLog: [{ status: 'waiting', at: '2026-12-01T08:00:00Z', by: 'lead' }],
      createdAt: '2026-12-01T08:00:00Z', createdBy: 'lead', assignedAt: '2026-12-01T08:00:00Z', doneAt: null, doneBy: null, excludeFromHistory: true,
    };
  });
}
/**
 * ?stats=1: about 12 weeks of finished work (with added and started times), finished Task List items and
 * past machine down time, for the Lab stats page. Made-up data.
 */
function seedStats(docs) {
  const machines = ['Atos Q', 'Atos C', 'CMM'];
  const jobs = ['2238', '1513', '3071', '2894'];
  const end = Date.parse('2026-12-01T15:00:00Z');
  const weeks = {};
  const put = (r) => { const w = isoWeekId(new Date(r.finishedAt)); (weeks[w] ||= {})[r.taskId] = r; };
  for (let i = 0; i < 60; i += 1) {
    const fin = end - i * 31 * 3600000;
    const created = fin - (8 + (i % 6) * 9) * 3600000;
    const est = 40 + (i % 5) * 20;
    const act = Math.round(est * (0.75 + ((i * 7) % 10) / 20));
    put({
      taskId: `s${i}`, machine: machines[i % 3], jobNumber: jobs[i % 4], parts: 4 + (i % 4) * 4, reason: 'Re-check', reasonOther: null,
      assignee: 'sam', doneBy: 'sam', createdAt: new Date(created).toISOString(), startedAt: new Date(created + (2 + (i % 4)) * 3600000).toISOString(),
      finishedAt: new Date(fin).toISOString(), estimatedMin: est, actualMin: act, excluded: i % 9 === 0,
    });
  }
  for (let i = 0; i < 14; i += 1) {
    const fin = new Date(end - i * 5 * 86400000);
    const due = new Date(fin.getTime() + ((i % 3) - 1) * 2 * 86400000);
    put({
      taskId: `st${i}`, machine: 'Task List', jobNumber: '0000', title: `Weekly check ${i + 1}`, parts: undefined, reason: undefined,
      assignee: 'alex', doneBy: 'alex', createdAt: new Date(fin.getTime() - 3 * 86400000).toISOString(), dueDate: due.toISOString().slice(0, 10),
      finishedAt: fin.toISOString(), estimatedMin: null, actualMin: null, excluded: true,
    });
  }
  for (const [w, records] of Object.entries(weeks)) {
    const prev = docs[`history/${w}`];
    docs[`history/${w}`] = { records: { ...(prev ? prev.records : {}), ...records } };
  }
  docs['settings/downtime'] = { list: [
    { id: 'sd1', machine: 'CMM', from: '2026-11-24T08:00:00Z', to: '2026-11-24T14:00:00Z', reason: 'Calibration', note: '', by: 'lead', at: '2026-11-24T08:00:00Z' },
    { id: 'sd2', machine: 'Atos C', from: '2026-08-03T08:00:00Z', to: '2026-08-04T12:00:00Z', reason: 'Breakdown', note: 'Turntable', by: 'lead', at: '2026-08-03T08:00:00Z' },
  ] };
}
async function seedPin(docs) {
  docs['settings/app'] = { adminPin: await hashPin('1234') };
  fs._files.set('board.json', { text: JSON.stringify({ formatVersion: FORMAT_VERSION, savedAt: null, docs, folded: {} }), mtimeMs: 1 });
}
function seedTaskList(docs) {
  const base = { machine: 'Task List', urgent: false, status: 'waiting', statusLog: [], doneAt: null, doneBy: null, excludeFromHistory: true, dueLog: [], repeat: null, seriesId: null, occurrence: 1 };
  docs['tasks/l1'] = { ...base, title: 'Calibrate height gauge', description: 'Use the 100 mm block set.\nRecord results in the log.', dueDate: '2026-12-01', assignee: 'alex', createdBy: 'lead', createdAt: '2026-11-20T09:00:00Z', assignedAt: '2026-11-20T09:00:00Z', rank: 1, repeat: { every: 90, unit: 'days', from: 'completion' }, seriesId: 'l1' };
  docs['tasks/l2'] = { ...base, title: 'Write CMM capability report', description: '', dueDate: '2026-12-02', assignee: 'alex', createdBy: 'alex', createdAt: '2026-11-28T09:00:00Z', assignedAt: '2026-11-28T09:00:00Z', rank: 2 };
  docs['tasks/l3'] = { ...base, title: 'Order new styli', description: 'Renishaw M2 styli, 2 mm ruby.', dueDate: null, assignee: null, createdBy: 'lead', createdAt: '2026-11-30T09:00:00Z', assignedAt: '2026-11-30T09:00:00Z', rank: 1 };
  docs['comments/k1'] = { taskId: 'l1', by: 'lead', at: '2026-11-21T10:00:00Z', text: 'Last one was done in August.', editedAt: null };
}
function backupSnapshot() {
  return {
    version: 1, savedAt: '2026-12-01T18:00:00.000Z',
    jobs: [{ jobNumber: '1513', partName: 'Lever', cavities: 8, partsPerShot: 8, atos: { minPerPart: 3 }, estimateFrom: {} }],
    tasks: [{ id: 'k1', machine: 'Atos Q', jobNumber: '1513', parts: 8, status: 'waiting', rank: 1, statusLog: [] }],
    completions: {}, people: [{ id: 'lead', label: 'Lead', active: true }, { id: 'alex', label: 'Alex', active: true }],
    reasons: ['Tool change'], settings: {}, history: {}, comments: [],
  };
}
const persist = () => { window.name = KEY + JSON.stringify({ files: [...fs._files.entries()], config, drive: [...drive.nodes] }); };

const ready = seed().then(persist);
const guardWrite = (rel, text) => {
  if (deny.prefix && rel.startsWith('changes/') && String(text).includes(`"path":"${deny.prefix}`)) {
    throw Object.assign(new Error('EACCES: refused'), { code: 'EACCES' });
  }
};
const lfs = {
  ...fs,
  async writeText(rel, text) { guardWrite(rel, text); await fs.writeText(rel, text); persist(); },
  async rename(a, b) { await fs.rename(a, b); persist(); },
  async createExclusive(rel, text) { const r = await fs.createExclusive(rel, text); persist(); return r; },
  async remove(rel) { await fs.remove(rel); persist(); },
};
async function peek() { const s = createFolderStore({ fs, pc: 'peek', pollMs: 0 }); await s.start(); return s; }

// ?drive=1: this PC reaches M:, with the mockup's jobs on it (one of them old, one there twice, one missing).
const ROOT = 'M:\\Engineering';
if (saved && saved.drive) { drive.nodes.clear(); for (const [k, v] of saved.drive) drive.nodes.set(k, v); } else if (q.has('drive')) {
  const dims = ['1. In-process Measurements', '2. Development Dimensionals'];
  for (const [y, j] of [['2026 Jobs 2261 -', '2265 - Poly Nova - FLVV Seal Carrier'], ['2025 Jobs 2225 -', '2238 - Gear Co - Gear']]) for (const d of dims) put(`${ROOT}/${y}/${j}/8 - Dimensionals/${d}`);
  put(`${ROOT}/2238 Vari-Roll`);
}
const jobsDrive = createJobFolders({ root: ROOT });
const jobPick = { path: null };
const update = { on: q.has('update'), folder: 'U:\\Updates', state: q.get('update') === 'ready' ? 'ready' : 'current', next: q.get('update') === 'ready' ? '9.9.9' : null, folderOk: true, githubOk: true, checkedAt: null, failed: null, needsAdmin: false };
let updateFn = null;
window.lab = {
  fs: lfs,
  config: {
    get: async () => { await ready; return { ...config }; },
    set: async (patch) => { await ready; config = { ...config, ...patch }; persist(); return { ...config }; },
  },
  pickFolder: async () => 'S:/Queue',
  keepFolder: async (keep) => { if (keep) { config.folder = 'S:/Queue'; persist(); } return config.folder || null; },
  saveFile: async (opts) => { downloads.push(opts); return { saved: true }; },
  links: {
    pick: async (kind) => { links.calls.push(['pick', kind]); return links.pick[kind] ?? null; },
    open: async (p) => { links.calls.push(['open', p]); return linkAction('open', p, linkOs); },
    show: async (p) => { links.calls.push(['show', p]); return linkAction('show', p, linkOs); },
  },
  notify: {
    show: async (note) => {
      const shown = Boolean(config.notifications) && config.role !== 'tv';
      if (shown) notes.push({ id: note.id, title: note.title, body: note.body });
      return shown ? { shown: true } : { shown: false, code: 'off' };
    },
    onClick: (fn) => { noteClick = fn; },
  },
  // MR tags: every call is recorded (window.__fake.tags); __fake.tagsResult sets the next answer.
  tags: {
    output: async (opts) => {
      tagCalls.push({ mode: opts.mode, defaultName: opts.defaultName, size: opts.html.length, tags: (opts.html.match(/data-mr="/g) || []).length, first: (/data-mr="([^"]+)"/.exec(opts.html) || [])[1], html: /poster/.test(opts.html) ? opts.html : undefined });
      const r = tagResult; tagResult = null;
      return r || (opts.mode === 'pdf' ? { ok: true, path: `C:/Users/lab/Documents/${opts.defaultName}` } : { ok: true });
    },
  },
  claude: {
    status: async () => ({ hasKey: claude.hasKey, canEncrypt: true, model: 'claude-opus-5-6', role: config.role }),
    setKey: async (key) => {
      if (config.role !== 'admin') return { ok: false, code: 'not-allowed' };
      if (!key) { claude.hasKey = false; return { ok: true, hasKey: false }; }
      if (!/^sk-ant-/.test(key)) return { ok: false, code: 'bad-key', message: "That doesn't look like a Claude API key (it starts with sk-ant-)." };
      claude.hasKey = true; return { ok: true, hasKey: true };
    },
    test: async () => (claude.hasKey ? { ok: true, model: 'claude-opus-5-6' } : { ok: false, code: 'no-key', message: 'No Claude API key on this PC.' }),
    // One tag per close-up (or one tag when no QR code was found), each from the next queued reply; a reply with
    // `tags` is the whole answer, and {ok: false} an error.
    readTag: async (o) => {
      const crops = o.crops || [];
      claude.calls.push({ mediaType: o.mediaType, size: o.image.length, crops: crops.map((c) => c.mr) });
      if (!claude.hasKey) return { ok: false, code: 'no-key', message: 'No Claude API key on this PC (Settings → Tag photo reading).' };
      if (claude.replies.length && (claude.replies[0].ok === false || claude.replies[0].tags)) {
        const r = claude.replies.shift();
        return r.ok === false ? r : { ok: true, reading: { note: null, ...r } };
      }
      const tags = (crops.length ? crops : [{ mr: null }]).map((c, i) => {
        const r = claude.replies.length ? claude.replies.shift() : {};
        const { notTag, ...rest } = r;
        return notTag ? null : { ...DEFAULT_READING, mrNumber: c.mr, where: crops.length > 1 ? `tag ${i + 1}` : null, ...rest };
      }).filter(Boolean);
      return { ok: true, reading: { tags, note: null } };
    },
  },
  // Photos from a phone: __fake.phonePhoto(name, b64) puts one in the inbox as the phone server does, and says so.
  phone: {
    status: async () => phoneStatus(),
    set: async ({ on, renew, wifi, poster } = {}) => { if (on !== undefined) phone.on = on; if (renew) phone.key += 1; if (wifi !== undefined) phone.wifi = wifi; if (poster) phone.poster = { address: poster, key: phone.key }; return phoneStatus(); },
    onPhoto: (fn) => { phone.fn = fn; },
  },
  setTvMode: async (on) => { tv.on = on; },
  // The separate TV window: the fake only remembers whether it is open and tells the page.
  tvWindow: {
    open: async () => { tv.window = true; if (tv.onWindow) tv.onWindow(true); return true; },
    close: async () => { tv.window = false; if (tv.onWindow) tv.onWindow(false); return false; },
    isOpen: async () => Boolean(tv.window),
    toggleFullScreen: async () => {},
    onChange: (fn) => { tv.onWindow = fn; },
  },
  jobs: {
    status: async () => ({ on: q.has('drive'), root: ROOT, reachable: q.has('drive') && await jobsDrive.reachable() }),
    sync: async (req) => { try { const value = await jobsDrive.sync(req); persist(); return { ok: true, value }; } catch (e) { return { ok: false, code: e.code || 'error', message: String(e.message) }; } },
    pick: async () => { jobsDrive.forget(); return jobPick.path && !jobPick.path.startsWith('..') ? { ok: true, value: jobPick.path } : jobPick.path ? { ok: false, code: 'outside' } : { ok: true, value: null }; },
    open: async (rel) => { links.calls.push(['folder', rel]); return drive.nodes.has(`M:/Engineering/${rel}`) ? { ok: true } : { ok: false, code: 'not-found' }; },
  },
  mirrorBackup: async () => ({ copied: null }),
  // ?localBackups=1: this PC holds its own copy of the 1 Dec backup.
  localBackups: {
    list: async () => ({ dir: 'C:\\Users\\lead\\AppData\\Roaming\\Lab Queue Board\\backups',
      files: q.get('localBackups') === '1' ? [{ name: 'board-2026-11-30.json', mtimeMs: new Date(2026, 10, 30, 7, 5).getTime() }] : [] }),
    read: async (name) => (name === 'board-2026-11-30.json' ? { ok: true, value: JSON.stringify(backupSnapshot()) } : { ok: false, code: 'ENOENT', message: 'missing' }),
  },
  // ?update=ready: a newer version waits in the update folder.
  updates: {
    status: async () => ({ ...update }),
    check: async () => { update.checkedAt = new Date().toISOString(); return { ...update }; },
    install: async () => { update.state = 'installing'; if (updateFn) updateFn({ ...update }); return true; },
    onChange: (fn) => { updateFn = fn; },
  },
  version: async () => '1.0.0-test',
  reload: async () => { location.reload(); },
};
window.__fake = {
  update: (patch) => { Object.assign(update, patch); if (updateFn) updateFn({ ...update }); },
  fs, downloads, tv, ready, links, notes, tags: tagCalls, claude,
  claudeReply: (...r) => { claude.replies.push(...r); },
  phoneHosts: (h) => { phone.hosts = h; },
  phonePhoto: (name, b64) => { fs._putBase64(`inbox/${name}`, b64); if (phone.fn) phone.fn(); },
  putPhoto: (name, b64) => fs._putBase64(`inbox/${name}`, b64, 0),
  tagsResult: (r) => { tagResult = r; },
  clickNote: (id) => { if (noteClick) noteClick(id); },
  config: () => ({ ...config }),
  setMissing: (p) => { links.missing.add(p); },
  denyWrites: (prefix) => { deny = { prefix }; },
  setPresent: (v) => fs.setPresent(v),
  doc: async (p) => (await peek()).getDoc(p),
  count: async (col) => { const s = await peek(); return new Promise((r) => s.watchCollection(col, (d) => r(d.length), () => {})); },
  write: async (op, p, data) => { const s = await peek(); if (op === 'update') await s.updateDoc(p, data); else await s.setDoc(p, data); persist(); },
  // The drive: every path under M:/Engineering; put a folder or a file; rename one as someone would in Explorer.
  drive: { list: () => [...drive.nodes.keys()].filter((k) => k !== 'M:/Engineering').map((k) => k.slice(15)).sort(), state: drive,
    put: (p, kind) => { put(`${ROOT}/${p}`, kind); persist(); },
    rename: (a, b) => { for (const [k, v] of [...drive.nodes]) { const f = `M:/Engineering/${a}`; if (k === f || k.startsWith(`${f}/`)) { drive.nodes.delete(k); drive.nodes.set(`M:/Engineering/${b}${k.slice(f.length)}`, v); } } persist(); },
    pick: (p) => { jobPick.path = p; } },
  get files() { return fs._files; },
};
