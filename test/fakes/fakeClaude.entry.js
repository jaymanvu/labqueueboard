// Bundled into test/out/fake.js and injected before the page loads: a stand-in for window.claude.
import { createMemoryAdapter } from '../../src/store/memory.js';
import { fakeClaudeDb } from './fakeClaudeDb.js';
import { seedMockup, PEOPLE } from './seed.js';

const q = new URLSearchParams(location.search);
const role = q.get('role') || 'admin';
const userId = q.get('user') || ({ admin: 'lead', team: 'alex', tv: 'lab-tv' })[role];
const mem = createMemoryAdapter();
if (q.get('seed') !== 'empty') seedMockup(mem, { extraCmm: Number(q.get('extraCmm') || 0) });

let denyPrefix = q.get('denyWrites') || null;
let denyCode = q.get('denyCode') || 'permission_denied';
if (q.get('doneYesterday') === '1') {
  mem.setDoc('tasks/y1', {
    machine: 'Atos Q', jobNumber: '2894', parts: 4, reason: 'Re-check', reasonOther: null, assignee: 'sam', urgent: false,
    status: 'done', rank: 99, estimateOverrideMin: null, excludeFromHistory: false,
    statusLog: [{ status: 'in_progress', at: '2026-12-01T09:00:00Z', by: 'lead' }, { status: 'done', at: '2026-12-01T09:30:00Z', by: 'lead' }],
    createdAt: '2026-12-01T08:00:00Z', createdBy: 'lead', doneAt: '2026-12-01T09:30:00Z', doneBy: 'lead',
  });
}
const db = fakeClaudeDb(mem, { deny: (op, path) => (op === 'write' && denyPrefix && path.startsWith(denyPrefix) ? denyCode : null) });
const downloads = [];
const files = new Map();

const user = {
  isOwner: async () => role === 'admin',
  canEdit: async () => role === 'admin',
  // Real rules put root writes at admin, so only admins hold data.write.
  can: async (name) => (name === 'data.write' ? role === 'admin' : false),
  id: async () => userId,
  profiles: async (ids) => Object.fromEntries([].concat(ids).map((id) => [id, { id, name: PEOPLE.find((p) => p.id === id)?.label || '' }])),
  search: async (text) => PEOPLE.concat([{ id: 'kim', label: 'Kim' }])
    .filter((p) => p.label.toLowerCase().includes(String(text).toLowerCase()))
    .map((p) => ({ id: p.id, name: p.label, guest: false })),
};
const desktop = q.get('desktop') === '1'
  ? {
    install: { state: async () => 'installed' },
    permissions: { state: async () => 'granted', request: async () => ({ 'full-access': 'granted' }) },
    fs: {
      async writeFile(path, data) { if (window.__fake.fsFail) throw new Error('EACCES: denied'); files.set(path, data); },
      async readFile(path) { if (!files.has(path)) throw new Error('ENOENT: missing'); return files.get(path); },
      async readdir(path) { return [...files.keys()].filter((p) => p.startsWith(path + '/')).map((p) => ({ name: p.slice(path.length + 1), isFile: true, isDirectory: false, isSymbolicLink: false })); },
      async mkdir() {},
      async exists(path) { return files.has(path); },
      async rename(from, to) { files.set(to, files.get(from)); files.delete(from); },
    },
    shell: { async trashItem(path) { files.delete(path); } },
  }
  : { install: { state: async () => 'available', request: async () => 'installed' } };

const caps = {
  db,
  user,
  desktop,
  downloads: { save: async ({ filename, data }) => { downloads.push({ filename, data }); return {}; } },
};
window.claude = { use: async (name) => caps[name] ?? null };
window.__fake = {
  mem, db, downloads, files, role, userId,
  fail: (code) => db.fail(code),
  denyWrites: (prefix, code = 'permission_denied') => { denyPrefix = prefix; denyCode = code; },
  fsFail: false,
};
