// Task List, card fields (dates, description, comments), repeats, PIN and "Who are you?".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, historyRecords } from '../../src/app/app.js';
import { foldFinished } from '../../src/app/fold.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { TASK_LIST } from '../../src/core/constants.js';
import { dueState, canEditField, canDeleteTask, dueFirst } from '../../src/core/cards.js';
import { nextOccurrence } from '../../src/core/repeat.js';
import { hashPin, verifyPin } from '../../src/core/pin.js';
import { createSession } from '../../src/app/session.js';
import { isDone } from '../../src/core/tasks.js';

function clock(start = '2026-12-08T09:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  return now;
}
async function setup() {
  const store = createMemoryAdapter();
  const now = clock();
  const admin = createApp({ store, me: { userId: 'lead' }, role: 'admin', now });
  await admin.ready;
  const team = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  await team.ready;
  return { store, now, admin, team };
}

test('dueState: overdue, due today or nothing', () => {
  assert.equal(dueState({ dueDate: '2026-12-07', status: 'waiting' }, '2026-12-08'), 'overdue');
  assert.equal(dueState({ dueDate: '2026-12-08', status: 'waiting' }, '2026-12-08'), 'today');
  assert.equal(dueState({ dueDate: '2026-12-09', status: 'waiting' }, '2026-12-08'), null);
  assert.equal(dueState({ dueDate: null, status: 'waiting' }, '2026-12-08'), null);
  assert.equal(dueState({ dueDate: '2026-12-01', status: 'done' }, '2026-12-08'), null);
});

test('dueFirst: overdue, then due today, else queue order; a completion never moves a card (team #12)', () => {
  const tasks = [
    { id: 'a', status: 'waiting', dueDate: null },
    { id: 'b', status: 'waiting', dueDate: '2026-12-08' },
    { id: 'c', status: 'waiting', dueDate: '2026-12-01' },
    { id: 'd', status: 'in_progress', dueDate: '2026-12-09' },
    { id: 'e', status: 'waiting', dueDate: '2026-11-30' },
  ];
  assert.deepEqual(dueFirst(tasks, '2026-12-08').map((t) => t.id), ['c', 'e', 'b', 'a', 'd']);
  // Wrapped items, and the same order whether or not 'c' has just been completed by its assignee.
  const items = tasks.map((t) => ({ t, done: { done: t.id === 'c' } }));
  assert.deepEqual(dueFirst(items, '2026-12-08', (x) => x.t).map((x) => x.t.id), ['c', 'e', 'b', 'a', 'd']);
});

test('canEditField (1.3.0): the admin and any team member under their name edit every field; TV and no name never', () => {
  const byAdmin = { machine: TASK_LIST, assignee: 'alex', createdBy: 'lead' };
  const own = { machine: TASK_LIST, assignee: 'alex', createdBy: 'alex' };
  const machine = { machine: 'CMM', assignee: 'alex', createdBy: 'lead' };
  for (const who of [{ role: 'admin', me: 'lead' }, { role: 'team', me: 'alex' }, { role: 'team', me: 'sam' }]) {
    for (const f of ['dueDate', 'description', 'repeat', 'title', 'jobNumber']) assert.equal(canEditField(f, byAdmin, who), true, `${who.me} ${f}`);
    for (const f of ['description', 'dueDate', 'neededBy', 'requestedBy']) assert.equal(canEditField(f, machine, who), true, `${who.me} machine ${f}`);
  }
  assert.equal(canEditField('description', own, { role: 'team', me: null }), false, 'a team PC with no name chosen');
  assert.equal(canEditField('description', own, { role: 'tv', me: null }), false);
  assert.equal(canEditField('title', machine, { role: 'team', me: 'alex' }), false, 'machine tasks have no title of their own');
  assert.equal(canEditField('neededBy', own, { role: 'admin', me: 'lead' }), false, 'Needed by is for machine tasks');
});

test('canDeleteTask: the admin any task; a team member only one they added', () => {
  const byAdmin = { machine: 'CMM', createdBy: 'lead' };
  const byAlex = { machine: TASK_LIST, createdBy: 'alex' };
  assert.equal(canDeleteTask(byAdmin, { role: 'admin', me: 'lead' }), true);
  assert.equal(canDeleteTask(byAdmin, { role: 'team', me: 'alex' }), false);
  assert.equal(canDeleteTask(byAlex, { role: 'team', me: 'alex' }), true);
  assert.equal(canDeleteTask(byAlex, { role: 'team', me: 'sam' }), false);
  assert.equal(canDeleteTask(byAlex, { role: 'tv', me: null }), false);
});

test('nextOccurrence: after completion or on a fixed schedule, months clamp to the month end', () => {
  const every90 = { every: 90, unit: 'days', from: 'completion' };
  assert.equal(nextOccurrence({ dueDate: '2026-12-01', repeat: every90 }, '2026-12-08'), '2027-03-08');
  const monthlyFixed = { every: 1, unit: 'months', from: 'due' };
  assert.equal(nextOccurrence({ dueDate: '2027-01-31', repeat: monthlyFixed }, '2027-02-10'), '2027-02-28');
  assert.equal(nextOccurrence({ dueDate: null, repeat: monthlyFixed }, '2026-12-08'), '2027-01-08', 'no due date: count from completion');
  const weekly = { every: 2, unit: 'weeks', from: 'due' };
  assert.equal(nextOccurrence({ dueDate: '2026-12-01', repeat: weekly }, '2026-12-20'), '2026-12-29', 'missed repeats are not back-filled: next slot after completion');
});

test('PIN: hash and verify; the hash never contains the PIN', async () => {
  const rec = await hashPin('4821');
  assert.equal(await verifyPin('4821', rec), true);
  assert.equal(await verifyPin('4822', rec), false);
  assert.equal(JSON.stringify(rec).includes('4821'), false);
});

test('session: "Who are you?" resets after 10 minutes without use on a shared PC', () => {
  const now = clock();
  const s = createSession({ now, resetAfterMs: 600000 });
  s.select('alex');
  now.advance(9 * 60000); s.touch();
  now.advance(9 * 60000);
  assert.equal(s.current(), 'alex');
  now.advance(2 * 60000);
  assert.equal(s.current(), null);
  const single = createSession({ now, resetAfterMs: null });
  single.select('sam');
  now.advance(10 * 3600000);
  assert.equal(single.current(), 'sam');
});

test('admin PIN is set once, then changing it needs the old one', async () => {
  const { admin } = await setup();
  assert.equal(admin.hasAdminPin(), false);
  await admin.setAdminPin('1234');
  assert.equal(await admin.checkAdminPin('1234'), true);
  await assert.rejects(() => admin.setAdminPin('9999'), /pin-exists/);
  await assert.rejects(() => admin.changeAdminPin('0000', '9999'), /wrong-pin/);
  await admin.changeAdminPin('1234', '9999');
  assert.equal(await admin.checkAdminPin('9999'), true);
});

test('Task List: admin assigns to anyone; a team member adds only for themselves', async () => {
  const { admin, team } = await setup();
  const a = await admin.addTaskListItem({ title: 'Write CMM report', assignee: 'sam', dueDate: '2026-12-10' });
  const t = admin.state.tasks.find((x) => x.id === a);
  assert.equal(t.machine, TASK_LIST);
  assert.equal(t.createdBy, 'lead');
  assert.ok(t.createdAt && t.assignedAt);
  await assert.rejects(() => team.addTaskListItem({ title: 'x', assignee: 'sam' }), /not-yours/);
  const b = await team.addTaskListItem({ title: 'Clean fixture', assignee: 'alex' });
  assert.equal(team.state.tasks.find((x) => x.id === b).createdBy, 'alex');
});

test('team members (1.3.0) change any Task List item, but delete only the ones they added', async () => {
  const { admin, team } = await setup();
  const fromLead = await admin.addTaskListItem({ title: 'Calibrate gauge', assignee: 'alex', dueDate: '2026-12-10' });
  await team.updateCard(fromLead, { description: 'Use block set B' });
  await team.updateCard(fromLead, { dueDate: '2026-12-20' });
  await team.setStatus(fromLead, 'in_progress');
  assert.equal(team.state.tasks.find((x) => x.id === fromLead).status, 'in_progress');
  await assert.rejects(() => team.deleteTask(fromLead), /not-allowed/);
  const own = await team.addTaskListItem({ title: 'Tidy bench', assignee: 'alex' });
  await team.updateCard(own, { dueDate: '2026-12-12' });
  const t = team.state.tasks.find((x) => x.id === own);
  assert.equal(t.dueDate, '2026-12-12');
  assert.deepEqual(t.dueLog.map((e) => [e.by, e.from, e.to]), [['alex', null, '2026-12-12']]);
  const dl = team.state.tasks.find((x) => x.id === fromLead).dueLog;
  assert.deepEqual(dl.map((e) => [e.by, e.to]), [['alex', '2026-12-20']], 'the change is logged under who made it');
  await team.deleteTask(own);
  assert.equal(team.state.tasks.some((x) => x.id === own), false);
});

test('comments: anyone adds; only the author edits; author or admin deletes', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  const c = await team.addComment(id, 'Started on it');
  await assert.rejects(() => admin.editComment(c, 'nope'), /not-allowed/);
  await team.editComment(c, 'Started on it — half done');
  const lc = await admin.addComment(id, 'Thanks');
  await assert.rejects(() => team.deleteComment(lc), /not-allowed/);
  await admin.deleteComment(c);
  assert.deepEqual(admin.state.comments.map((x) => x.text), ['Thanks']);
  assert.ok(admin.state.comments[0].at);
});

test('description saves record their base so a clash is kept (memory store too)', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex', description: 'v0' });
  const base = admin.state.tasks.find((x) => x.id === id).descriptionRev;
  await admin.updateCard(id, { description: 'Lead text' }, { descBase: base });
  await team.updateCard(id, { description: 'Alex text' }, { descBase: base });
  const t = admin.state.tasks.find((x) => x.id === id);
  assert.equal(t.description, 'Alex text');
  assert.deepEqual(t.descriptionConflicts.map((c) => c.text), ['Lead text']);
  await admin.resolveDescription(id, 'Merged text');
  const r = admin.state.tasks.find((x) => x.id === id);
  assert.equal(r.description, 'Merged text');
  assert.deepEqual(r.descriptionConflicts, []);
});

test('finishing a repeating item creates exactly one next item, even if two PCs do it', async () => {
  const { admin, team, now } = await setup();
  const id = await admin.addTaskListItem({ title: 'Calibrate gauge', assignee: 'alex', dueDate: '2026-12-08', repeat: { every: 90, unit: 'days', from: 'completion' }, description: 'Use block set B' });
  await team.completeOwn(id);
  await team.createNextRepeat(id); // the second PC doing the same is harmless
  const open = admin.state.tasks.filter((t) => t.machine === TASK_LIST && !isDone(t, admin.state.completions).done);
  assert.equal(open.length, 1);
  assert.equal(open[0].dueDate, '2027-03-08');
  assert.equal(open[0].description, 'Use block set B');
  assert.equal(open[0].seriesId, id);
  assert.equal(open[0].occurrence, 2);
  await admin.stopRepeat(open[0].id);
  assert.equal(admin.state.tasks.find((t) => t.id === open[0].id).repeat, null);
  void now;
});

test('folding keeps description, dates and comments; Task List items stay out of estimates', async () => {
  const { store, admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex', dueDate: '2026-12-09', description: 'Weekly CMM report' });
  await team.addComment(id, 'Done, emailed it');
  await team.completeOwn(id);
  assert.equal(historyRecords(admin.state).find((r) => r.taskId === id).title, 'Report', 'today\'s finished items show in History');
  await foldFinished(admin, store, 'tab-1', { now: new Date('2026-12-08T10:00:00Z') });
  const rec = historyRecords(admin.state).find((r) => r.taskId === id);
  assert.equal(rec.machine, TASK_LIST);
  assert.equal(rec.description, 'Weekly CMM report');
  assert.equal(rec.dueDate, '2026-12-09');
  assert.ok(rec.createdAt);
  assert.deepEqual(rec.comments.map((c) => c.text), ['Done, emailed it']);
  assert.equal(rec.estimatedMin, null);
  assert.equal(admin.state.comments.length, 0, 'comment documents move into the record');
});

test('removing a person with open work moves it to Open or to someone else', async () => {
  const { admin } = await setup();
  await admin.addPerson({ userId: 'alex', label: 'Alex' });
  await admin.addPerson({ userId: 'sam', label: 'Sam' });
  const a = await admin.addTaskListItem({ title: 'A', assignee: 'alex' });
  const b = await admin.addTaskListItem({ title: 'B', assignee: 'alex' });
  assert.equal(admin.openWorkFor('alex'), 2);
  await admin.removePerson('alex', { reassignTo: 'sam' });
  assert.deepEqual(admin.state.tasks.filter((t) => [a, b].includes(t.id)).map((t) => t.assignee), ['sam', 'sam']);
  assert.equal(admin.state.people.find((p) => p.id === 'alex').active, false);
});

test('"new" dot: a card is unread for its assignee after someone else comments', async () => {
  const { admin, team, now } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  assert.equal(team.isUnread(id), true, 'newly assigned');
  now.advance(1000); await team.markSeen(id);
  assert.equal(team.isUnread(id), false);
  now.advance(1000); await admin.addComment(id, 'Any update?');
  assert.equal(team.isUnread(id), true);
  now.advance(1000); await team.markSeen(id);
  now.advance(1000); await team.addComment(id, 'Tomorrow');
  assert.equal(team.isUnread(id), false, 'your own comment is not news');
});

test('the person using the app can change at run time ("Who are you?")', async () => {
  const { store, now } = await setup();
  const app = createApp({ store, me: { userId: null }, role: 'team', now });
  await app.ready;
  await assert.rejects(() => app.addTaskListItem({ title: 'x', assignee: null }), /no-person/);
  app.setMe('sam');
  const id = await app.addTaskListItem({ title: 'x', assignee: 'sam' });
  assert.equal(app.state.tasks.find((t) => t.id === id).createdBy, 'sam');
});

test('restoring a backup keeps the current admin PIN', async () => {
  const { admin } = await setup();
  await admin.setAdminPin('1234');
  await admin.importSnapshot({ version: 1, jobs: [], tasks: [], completions: {}, people: [], reasons: ['x'], settings: {}, history: {}, comments: [] });
  assert.equal(admin.hasAdminPin(), true);
  assert.equal(await admin.checkAdminPin('1234'), true);
});

// ---- review fixes: app ----
test('the admin Status menu can reopen an item a team member completed', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Report', assignee: 'alex' });
  await team.completeOwn(id);
  await admin.setStatus(id, 'waiting');
  assert.equal(isDone(admin.state.tasks.find((t) => t.id === id), admin.state.completions).done, false);
});

test('undoing or reopening a repeating item removes its untouched next item', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Calibrate', assignee: 'alex', dueDate: '2026-12-08', repeat: { every: 90, unit: 'days', from: 'completion' } });
  await team.completeOwn(id);
  assert.ok(admin.state.tasks.find((t) => t.id === `${id}-r2`));
  await team.undoOwn(id);
  assert.equal(admin.state.tasks.find((t) => t.id === `${id}-r2`), undefined);
  await team.completeOwn(id);
  await admin.addComment(`${id}-r2`, 'Booked already');
  await admin.reopen(id);
  assert.ok(admin.state.tasks.find((t) => t.id === `${id}-r2`), 'a next item someone already used is kept');
});

test('r2 #17: the next repeat made by finishing an item is not New for the person who finished it', async () => {
  const { admin, team, now } = await setup();
  const id = await admin.addTaskListItem({ title: 'Calibrate', assignee: 'alex', dueDate: '2026-12-08', repeat: { every: 90, unit: 'days', from: 'completion' } });
  assert.equal(team.isUnread(id), true, 'the lead put it on Alex\'s list');
  await team.completeOwn(id);
  assert.ok(team.state.tasks.find((t) => t.id === `${id}-r2`));
  assert.equal(team.isUnread(`${id}-r2`), false);
  // A comment on it later still makes it New.
  now.advance(60000);
  await admin.addComment(`${id}-r2`, 'Use the new block set');
  assert.equal(team.isUnread(`${id}-r2`), true);
});

test('the next item keeps who last wrote the description', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Calibrate', assignee: 'alex', repeat: { every: 1, unit: 'weeks', from: 'completion' } });
  await team.updateCard(id, { description: 'Alex notes' });
  await team.completeOwn(id);
  assert.equal(admin.state.tasks.find((t) => t.id === `${id}-r2`).descriptionBy, 'alex');
});

test('fixed-schedule repeats skip to the next future date and keep the day of the month', () => {
  const weekly = { every: 1, unit: 'weeks', from: 'due' };
  assert.equal(nextOccurrence({ dueDate: '2026-12-01', repeat: weekly }, '2026-12-20'), '2026-12-22', 'no back-filling');
  const monthly = { every: 1, unit: 'months', from: 'due', anchor: '2027-01-31' };
  assert.equal(nextOccurrence({ dueDate: '2027-02-28', repeat: monthly }, '2027-02-27'), '2027-03-31', 'back to the 31st after February');
});

test('due tags drop once the assignee has marked the item complete', async () => {
  const { admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Late report', assignee: 'alex', dueDate: '2026-12-01' });
  assert.equal(dueState(team.state.tasks.find((t) => t.id === id), '2026-12-08', team.state.completions), 'overdue');
  await team.completeOwn(id);
  assert.equal(dueState(team.state.tasks.find((t) => t.id === id), '2026-12-08', team.state.completions), null);
});

test('the New dot is not shown on an item a person added for themselves', async () => {
  const { admin, team } = await setup();
  const own = await team.addTaskListItem({ title: 'Clean fixture', assignee: 'alex' });
  const given = await admin.addTaskListItem({ title: 'Write report', assignee: 'alex' });
  assert.equal(team.isUnread(own), false);
  assert.equal(team.isUnread(given), true);
});

test('deleting a card deletes its comments too', async () => {
  const { store, admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Temp', assignee: 'alex' });
  await team.addComment(id, 'note');
  assert.equal(admin.state.comments.filter((c) => c.taskId === id).length, 1);
  await admin.deleteTask(id);
  assert.equal(admin.state.comments.filter((c) => c.taskId === id).length, 0);
  assert.equal(store.dump ? Object.keys(store.dump()).some((p) => p.startsWith('comments/')) : false, false);
});

test('history keeps an unresolved description clash and the due-date changes', async () => {
  const { store, now, admin, team } = await setup();
  const id = await admin.addTaskListItem({ title: 'Clash', assignee: 'alex', dueDate: '2026-12-09', description: 'v1' });
  await admin.updateCard(id, { dueDate: '2026-12-10' });
  const base = admin.state.tasks.find((t) => t.id === id).descriptionRev ?? null;
  await admin.updateCard(id, { description: 'admin text' }, { descBase: base });
  await team.updateCard(id, { description: 'alex text' }, { descBase: base });
  assert.ok((admin.state.tasks.find((t) => t.id === id).descriptionConflicts || []).length, 'clash recorded');
  await team.completeOwn(id);
  now.advance(2 * 86400000);
  await foldFinished(admin, store, 'pc', { now: now() });
  const rec = historyRecords(admin.state).find((r) => r.taskId === id);
  assert.ok(rec.descriptionConflicts.length >= 1);
  assert.equal(rec.dueLog.length, 1);
});

test('the New dot shows on a person\'s own item once someone else comments on it', async () => {
  const { admin, team } = await setup();
  const own = await team.addTaskListItem({ title: 'Clean fixture', assignee: 'alex' });
  await admin.addComment(own, 'Use the new cleaner');
  assert.equal(team.isUnread(own), true);
});

test('drag and drop: reorder, move to another machine at a spot, reassign a Task List item at a spot', async () => {
  const { admin } = await setup();
  const { rankAt, orderQueue } = await import('../../src/core/tasks.js');
  // rankAt keeps urgency groups: a non-urgent task dropped above an urgent one lands first among non-urgent.
  const q = [
    { id: 'u', machine: 'CMM', status: 'waiting', urgent: true, rank: 1 },
    { id: 'a', machine: 'CMM', status: 'waiting', rank: 1 },
    { id: 'b', machine: 'CMM', status: 'waiting', rank: 2 },
    { id: 'c', machine: 'CMM', status: 'waiting', rank: 3 },
  ];
  const place = (id, before) => { const r = rankAt(q, 'CMM', id, before); return orderQueue(q.map((t) => (t.id === id ? { ...t, rank: r } : t)), 'CMM').map((t) => t.id).join(''); };
  assert.equal(place('c', 'a'), 'ucab');
  assert.equal(place('a', null), 'ubca');
  assert.equal(place('c', 'u'), 'ucab', 'dropped above an urgent task: top of the non-urgent ones');
  assert.equal(place('b', 'c'), 'uabc', 'dropped where it already is');

  const x = await admin.addTaskListItem({ title: 'X', assignee: 'alex' });
  const y = await admin.addTaskListItem({ title: 'Y', assignee: 'alex' });
  const z = await admin.addTaskListItem({ title: 'Z', assignee: 'sam' });
  const list = (who) => orderQueue(admin.state.tasks.filter((t) => t.machine === TASK_LIST && t.assignee === who), TASK_LIST).map((t) => t.title).join('');
  await admin.dropTask(y, { to: 'alex', beforeId: x });
  assert.equal(list('alex'), 'YX');
  await admin.dropTask(z, { to: 'alex', beforeId: x });
  assert.equal(list('alex'), 'YZX');
  assert.equal(list('sam'), '');
  await admin.dropTask(x, { to: null, beforeId: null });
  assert.equal(admin.state.tasks.find((t) => t.id === x).assignee, null);
  await assert.rejects(() => admin.dropTask(x, { to: 'CMM' }), /not-allowed/);
});

test('title: anyone running the queue can rename a Task List item; machine tasks have none', () => {
  const byAdmin = { machine: TASK_LIST, assignee: 'alex', createdBy: 'lead' };
  assert.equal(canEditField('title', byAdmin, { role: 'admin', me: 'lead' }), true);
  assert.equal(canEditField('title', byAdmin, { role: 'team', me: 'alex' }), true);
  assert.equal(canEditField('title', byAdmin, { role: 'team', me: null }), false);
  assert.equal(canEditField('title', { machine: 'CMM' }, { role: 'admin', me: 'lead' }), false);
});

test('Task List items carry a job number: 0000 for odd jobs, a new number adds the job', async () => {
  const { admin, team } = await setup();
  const a = await admin.addTaskListItem({ title: 'Sweep the lab', assignee: 'alex' });
  assert.equal(admin.state.tasks.find((t) => t.id === a).jobNumber, '0000');
  assert.equal(admin.state.jobs.get('0000').partName, 'General / odd jobs');
  await assert.rejects(() => admin.addTaskListItem({ title: 'FAI report', jobNumber: '9911', assignee: 'alex' }), /job-missing/);
  const b = await admin.addTaskListItem({ title: 'FAI report', jobNumber: '9911', newJobPart: 'Cover', assignee: 'alex' });
  assert.equal(admin.state.tasks.find((t) => t.id === b).jobNumber, '9911');
  assert.equal(admin.state.jobs.get('9911').partName, 'Cover');
  // Changing it later: the admin or a team member, on any item (1.3.0).
  await admin.updateCard(a, { jobNumber: '9911' });
  assert.equal(admin.state.tasks.find((t) => t.id === a).jobNumber, '9911');
  await team.updateCard(b, { jobNumber: '0000' });
  assert.equal(team.state.tasks.find((t) => t.id === b).jobNumber, '0000');
  const own = await team.addTaskListItem({ title: 'Mine', assignee: 'alex', jobNumber: '9911' });
  await team.updateCard(own, { jobNumber: '0000' });
  assert.equal(team.state.tasks.find((t) => t.id === own).jobNumber, '0000');
  await assert.rejects(() => admin.updateCard(own, { title: '   ' }), /bad-title/);
});
