// Bundled into test/out/fake.js and injected before the page loads: a stand-in for window.lab
// (electron/preload.cjs) with an in-memory data folder holding the mockup data.
import { createMemFs } from './memFs.js';
import { seedMockup } from './seed.js';
import { createFolderStore } from '../../src/store/folder/folderStore.js';
import { hashPin } from '../../src/core/pin.js';
import { FORMAT_VERSION } from '../../src/store/folder/changes.js';
import { linkAction } from '../../src/node/linkPath.js';

const q = new URLSearchParams(location.search);
// Kept in window.name: it survives reloads of this tab (storage for file:// pages doesn't, reliably).
const KEY = 'lqb-fake:';
const saved = window.name.startsWith(KEY) ? JSON.parse(window.name.slice(KEY.length)) : null;
const fs = createMemFs();
let config;
const tv = { on: false };
const downloads = [];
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
  if (q.get('pin') !== 'none') docs['settings/app'] = { adminPin: await hashPin('1234'), lastDailyBackupAt: '2026-12-02T07:00:00Z' };
  if (q.get('backup') === '1') fs._files.set('backups/board-2026-12-01.json', { text: JSON.stringify(backupSnapshot()), mtimeMs: 1 });
  fs._files.set('board.json', { text: JSON.stringify({ formatVersion: FORMAT_VERSION, savedAt: null, docs, folded: {} }), mtimeMs: 1 });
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
const persist = () => { window.name = KEY + JSON.stringify({ files: [...fs._files.entries()], config }); };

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
  setTvMode: async (on) => { tv.on = on; },
  mirrorBackup: async () => ({ copied: null }),
  version: async () => '1.0.0-test',
  reload: async () => { location.reload(); },
};
window.__fake = {
  fs, downloads, tv, ready, links,
  setMissing: (p) => { links.missing.add(p); },
  denyWrites: (prefix) => { deny = { prefix }; },
  setPresent: (v) => fs.setPresent(v),
  doc: async (p) => (await peek()).getDoc(p),
  count: async (col) => { const s = await peek(); return new Promise((r) => s.watchCollection(col, (d) => r(d.length), () => {})); },
  write: async (op, p, data) => { const s = await peek(); if (op === 'update') await s.updateDoc(p, data); else await s.setDoc(p, data); persist(); },
  get files() { return fs._files; },
};
