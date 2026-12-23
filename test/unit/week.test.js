// 1.12.0: machine owners (weekly turns, one-week changes) and the Today line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app/app.js';
import { createMemoryAdapter } from '../../src/store/memory.js';
import { mondayOf, addWeeks, ownersIn, turnsFrom, swapPatch, normalizeOwners, normalizeToday, linePlace, lineAfterMove } from '../../src/core/week.js';
import { orderQueue } from '../../src/core/tasks.js';
import { buildSnapshot, parseSnapshot } from '../../src/core/backup.js';

const P = ['sam', 'priya', 'alex', 'jo'].map((id) => ({ id, label: id, active: true }));
const own = (o) => normalizeOwners({ turns: ['sam', 'priya', 'alex'], start: '2026-11-30', ...o });
const who = (o, w, p = P) => Object.values(ownersIn(o, p, w)).map((x) => x.id);

test('weeks start on Monday, also across the new year and clock changes', () => {
  assert.equal(mondayOf(new Date(2026, 11, 2)), '2026-11-30');
  assert.equal(mondayOf(new Date(2026, 11, 6, 23, 59)), '2026-11-30', 'Sunday belongs to the week before');
  assert.equal(mondayOf(new Date(2026, 11, 7)), '2026-12-07');
  assert.equal(mondayOf(new Date(2027, 0, 1)), '2026-12-28');
  assert.equal(addWeeks('2026-10-19', 1), '2026-10-26');
  assert.equal(addWeeks('2026-03-23', 1), '2026-03-30');
});

test('everyone moves on one machine each Monday; with four people one has the week off', () => {
  assert.deepEqual(who(own(), '2026-11-30'), ['sam', 'priya', 'alex']);
  assert.deepEqual(who(own(), '2026-12-07'), ['alex', 'sam', 'priya']);
  assert.deepEqual(who(own(), '2026-12-21'), ['sam', 'priya', 'alex']);
  assert.deepEqual(who(own(), '2026-11-23'), ['priya', 'alex', 'sam'], 'a PC whose clock is behind still works');
  const four = own({ turns: ['sam', 'priya', 'alex', 'jo'] });
  assert.deepEqual(who(four, '2026-12-07'), ['jo', 'sam', 'priya']);
  assert.deepEqual(who(own({ turns: ['sam'] }), '2026-12-07'), ['sam', 'sam', 'sam']);
  assert.deepEqual(who(normalizeOwners(null), '2026-12-07'), [null, null, null]);
});

test('a change is for one week, and trades places with someone who already has a machine', () => {
  assert.deepEqual(swapPatch(own(), P, '2026-11-30', 'Atos C', 'jo'), { 'Atos C': 'jo' });
  assert.deepEqual(swapPatch(own(), P, '2026-11-30', 'Atos Q', 'priya'), { 'Atos Q': 'priya', 'Atos C': 'sam' });
  const o = own({ swaps: { '2026-11-30': { 'Atos Q': 'priya', 'Atos C': 'sam' } } });
  assert.deepEqual(who(o, '2026-11-30'), ['priya', 'sam', 'alex']);
  assert.deepEqual(who(o, '2026-12-07'), ['alex', 'sam', 'priya'], 'next week is as the turns say');
  assert.deepEqual(swapPatch(o, P, '2026-11-30', 'Atos Q', 'sam'), { 'Atos Q': null, 'Atos C': null }, 'back to the turns');
  assert.deepEqual(who(own({ swaps: { '2026-11-30': { CMM: 'none' } } }), '2026-11-30'), ['sam', 'priya', null]);
  const gone = P.map((p) => (p.id === 'jo' ? { ...p, active: false } : p));
  assert.deepEqual(who(own({ swaps: { '2026-11-30': { CMM: 'jo' } } }), '2026-11-30', gone), ['sam', 'priya', 'alex'], 'a removed person is not shown');
});

test('the line stays under the jobs it was set under as they finish, start or are added', () => {
  const line = { above: ['a', 'b', 'c'], below: ['d', 'e'] };
  assert.equal(linePlace(line, ['a', 'b', 'c', 'd', 'e']), 3);
  assert.equal(linePlace(line, ['b', 'c', 'd', 'e']), 2, 'one finished');
  assert.equal(linePlace(line, ['d', 'e']), 0, 'all finished: at the top');
  assert.equal(linePlace(line, ['a', 'b', 'c', 'e']), 3, 'one below finished');
  assert.equal(linePlace(line, ['new', 'a', 'b', 'c', 'd', 'e']), 4, 'urgent work arrived at the top');
  assert.equal(linePlace(line, ['a', 'b', 'c', 'd', 'e', 'new']), 3);
  assert.equal(linePlace({ above: ['a', 'b'], below: [] }, ['a', 'b', 'new']), 2, 'new work goes below');
  assert.equal(linePlace({ above: ['a'], below: ['b'] }, ['b', 'a']), 2);
  assert.equal(linePlace(line, []), 0);
});

test('a job moved by hand takes the side it lands on; the others keep theirs', () => {
  const line = { above: ['a', 'b'], below: ['c', 'd'], at: 'x', by: null };
  const after = (ids, id, side) => { const l = lineAfterMove(line, ids, id, side) || line; return ids.slice(0, linePlace(l, ids)).join('') + '|' + ids.slice(linePlace(l, ids)).join(''); };
  assert.equal(after(['a', 'c', 'b', 'd'], 'c'), 'acb|d', 'moved up past b');
  assert.equal(after(['a', 'c', 'b', 'd'], 'b'), 'a|cbd', 'the same order, but b was moved down');
  assert.equal(after(['a', 'b', 'c', 'd'], 'c', 'above'), 'abc|d', 'dropped just above the line');
  assert.equal(after(['a', 'b', 'c', 'd'], 'b', 'below'), 'a|bcd');
  assert.equal(after(['a', 'b', 'd', 'c'], 'c'), 'ab|dc');
  assert.equal(after(['a', 'b', 'n', 'c', 'd'], 'n'), 'ab|ncd', 'new to this machine: below');
  assert.equal(after(['a', 'b', 'n', 'c', 'd'], 'n', 'above'), 'abn|cd');
  assert.equal(after(['d', 'a', 'b', 'c'], 'd'), 'dab|c');
});

test('odd saved data shows as not set instead of breaking', () => {
  assert.deepEqual(normalizeToday(null), {});
  assert.deepEqual(normalizeToday({ 'Atos Q': null, CMM: { above: 'x', at: '2026-12-02T08:00:00Z' }, Laser: { at: 'x' } }), { CMM: { above: [], below: [], at: '2026-12-02T08:00:00Z', by: null } });
  assert.deepEqual(normalizeOwners({ turns: [1, 'sam', 'sam'], start: 'soon', swaps: { x: {}, '2026-12-07': { Laser: 'sam', CMM: null } } }), { turns: ['sam'], start: null, swaps: {} });
});

async function setup() {
  const store = createMemoryAdapter();
  let t = new Date(2026, 11, 2, 8, 0).getTime();
  const now = () => new Date(t);
  const lead = createApp({ store, me: { userId: 'sam' }, role: 'admin', now });
  const tech = createApp({ store, me: { userId: 'alex' }, role: 'team', now });
  const tv = createApp({ store, me: { userId: null }, role: 'tv', now });
  await Promise.all([lead.ready, tech.ready, tv.ready]);
  for (const p of P) await lead.addPerson({ userId: p.id, label: p.label });
  await lead.saveJob({ jobNumber: '2238', partName: 'Gear', cavities: 4, atos: { minPerPart: 3 }, cmm: { minPerPart: 3 } });
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await lead.addTask({ machine: 'CMM', jobNumber: '2238', parts: 4, reason: 'Re-check' }));
  const above = (m = 'CMM') => { const q = orderQueue(lead.state.tasks, m).filter((x) => x.status === 'waiting').map((x) => x.id); return q.slice(0, linePlace(lead.state.today[m], q)); };
  return { store, lead, tech, tv, ids, above, advance: (min) => { t += min * 60000; } };
}

test('the lead and technicians can set the line; the TV and a tablet with no name can’t; nothing else changes', async () => {
  const { lead, tech, tv, ids, above, store } = await setup();
  const before = JSON.stringify(lead.state.tasks);
  await lead.setTodayLine('CMM', 2);
  assert.deepEqual(above(), ids.slice(0, 2));
  await tech.setTodayLine('CMM', 3);
  assert.deepEqual(above(), ids.slice(0, 3));
  assert.equal(lead.state.today.CMM.by, 'alex');
  assert.equal(JSON.stringify(lead.state.tasks), before, 'no task is touched');
  await assert.rejects(() => tv.setTodayLine('CMM', 1), /not-allowed/);
  const nobody = createApp({ store, me: { userId: null }, role: 'team' }); await nobody.ready;
  await assert.rejects(() => nobody.setTodayLine('CMM', 1), /no-person/);
  await tech.clearTodayLine('CMM');
  assert.deepEqual(lead.state.today, {});
});

test('finishing, moving and dropping jobs keep the line where the team put it, with the time it was set', async () => {
  const { lead, ids, above, advance } = await setup();
  const [a, b, c, d] = ids;
  await lead.setTodayLine('CMM', 2);
  const at = lead.state.today.CMM.at;
  advance(60);
  await lead.dropTask(c, { to: 'CMM', beforeId: d, lineSide: 'above' });
  assert.deepEqual(above(), [a, b, c]);
  await lead.move(c, 1);
  assert.deepEqual(above(), [a, b], 'moved down past d: out of today');
  await lead.dropTask(d, { to: 'Atos Q', beforeId: null });
  await lead.dropTask(d, { to: 'CMM', beforeId: c, lineSide: 'below' });
  assert.deepEqual(above(), [a, b]);
  await lead.setStatus(a, 'in_progress');
  await lead.setStatus(b, 'done');
  assert.deepEqual(above(), []);
  await lead.setStatus(a, 'waiting');
  assert.deepEqual(above(), [a], 'put back: planned for today again');
  assert.equal(lead.state.today.CMM.at, at);
});

test('owners: only the lead changes them; removing a person takes them out of the turns', async () => {
  const { lead, tech } = await setup();
  await assert.rejects(() => tech.setOwnerTurns(['alex']), /not-allowed/);
  await assert.rejects(() => tech.setOwner('2026-11-30', 'CMM', 'jo'), /not-allowed/);
  await lead.setOwnerTurns(['sam', 'priya', 'alex', 'jo']);
  await lead.setOwner('2026-12-07', 'CMM', 'alex');
  const at = (w) => who(tech.state.owners, w, tech.state.people);
  assert.deepEqual(at('2026-11-30'), ['sam', 'priya', 'alex']);
  assert.deepEqual(at('2026-12-07'), ['jo', 'sam', 'alex']);
  await lead.setOwner('2026-12-07', 'CMM', 'priya');
  assert.deepEqual(tech.state.owners.swaps, {}, 'back to the turns leaves nothing saved');
  await lead.removePerson('jo');
  assert.deepEqual(turnsFrom(lead.state.owners, lead.state.people, '2026-11-30'), ['sam', 'priya', 'alex']);
  assert.deepEqual(at('2026-11-30'), ['sam', 'priya', 'alex'], 'this week is unchanged');
});

test('owners and lines are in the backup; an older backup keeps the current ones', async () => {
  const { lead } = await setup();
  await lead.setOwnerTurns(['sam', 'priya', 'alex']);
  await lead.setTodayLine('CMM', 1);
  const snap = parseSnapshot(JSON.stringify(buildSnapshot(lead.state, new Date())));
  assert.equal(snap.error, undefined);
  await lead.setOwnerTurns(['jo']); await lead.clearTodayLine('CMM');
  const { owners, today, ...older } = structuredClone(snap);
  await lead.importSnapshot(older);
  assert.deepEqual(lead.state.owners.turns, ['jo']);
  await lead.importSnapshot(snap);
  assert.deepEqual(lead.state.owners.turns, ['sam', 'priya', 'alex']);
  assert.equal(lead.state.today.CMM.above.length, 1);
  assert.match(parseSnapshot(JSON.stringify({ ...older, owners: [] })).error, /machine owners/);
});
