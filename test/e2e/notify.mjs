import { me } from './menus.mjs';
// Pop-up notifications (This PC → Show pop-up notifications): what another PC does shows up as a pop-up for
// the person signed in here; nothing on load or after a reload; a click opens the card.
const notes = (page) => page.evaluate(() => window.__fake.notes.map((n) => n.title));
const nowIso = (page) => page.evaluate(() => new Date().toISOString());
const comment = async (page, id, taskId, by = 'lead') => {
  const at = await nowIso(page);
  await page.evaluate(([i, t, b, a]) => window.__fake.write('set', `comments/${i}`, { taskId: t, by: b, at: a, text: 'Please check the datum.', editedAt: null }), [id, taskId, by, at]);
};
const waitNotes = (page, n) => page.waitForFunction((k) => window.__fake.notes.length >= k, n, { timeout: 10000 });

export const tests = {
  'This PC: the switch is off by default, on admin and team PCs only, and saved for this PC': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await me(page, '[data-open-pc]');
    assert.equal(await page.isChecked('[data-notifications]'), false);
    assert.match(await page.textContent('[data-notifications-hint]'), /new comments on your cards/);
    await page.check('[data-notifications]');
    assert.equal((await page.evaluate(() => window.lab.config.get())).notifications, true);
    const admin = await open({ role: 'admin' });
    await me(admin, '[data-open-pc]');
    assert.match(await admin.textContent('[data-notifications-hint]'), /machine marked down/);
    const tv = await open({ role: 'tv' });
    assert.equal(await tv.locator('[data-notifications]').count(), 0);
  },
  'team: a comment from the lead on my card pops up once; clicking it opens the card; nothing on load or after a reload': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', notify: '1' });
    await page.waitForTimeout(3500); // a full poll of the data folder: the old seeded comment is not news
    assert.deepEqual(await notes(page), []);
    await comment(page, 'n1', 'q1');
    await waitNotes(page, 1);
    const [n] = await page.evaluate(() => window.__fake.notes);
    assert.equal(n.title, 'New comment from Lead');
    assert.equal(n.body, 'On 2238 · Gear');
    await page.waitForTimeout(3500);
    assert.equal((await notes(page)).length, 1, 'shown once');
    await page.evaluate((id) => window.__fake.clickNote(id), n.id);
    await page.waitForSelector('[data-dialog="card"] >> text=2238 · Gear');
    await shot(page, 'notify-click-opens-card');
    await page.keyboard.press('Escape');
    // My own comment: nothing.
    await comment(page, 'n2', 'q1', 'alex');
    await page.waitForTimeout(3500);
    assert.equal((await notes(page)).length, 1);
    // After a reload the recent comment is not shown again.
    await page.reload();
    await page.waitForSelector('[data-ready]');
    await page.click('[data-who-switch]');
    await page.click('[data-who="alex"]');
    await page.waitForTimeout(3500);
    assert.deepEqual(await notes(page), []);
  },
  'team: three comments at once become one "3 new comments" pop-up; switched off, nothing pops up': async ({ open, assert }) => {
    const page = await open({ role: 'team', notify: '1' });
    await page.waitForTimeout(500);
    const at = await nowIso(page);
    await page.evaluate(async (a) => {
      await Promise.all([['b1', 'q1'], ['b2', 'q3'], ['b3', 'l1']].map(([i, t]) => window.__fake.write('set', `comments/${i}`, { taskId: t, by: 'lead', at: a, text: 'x', editedAt: null })));
    }, at);
    await waitNotes(page, 1);
    await page.waitForTimeout(1000);
    const all = await page.evaluate(() => window.__fake.notes);
    assert.equal(all.length, 1, JSON.stringify(all));
    assert.equal(all[0].title, '3 new comments on your cards');
    assert.equal(all[0].body, '2238 · Gear, 3071 · Housing, Calibrate height gauge');
    // Switched off on this PC: nothing more.
    await me(page, '[data-open-pc]');
    await page.uncheck('[data-notifications]');
    await page.keyboard.press('Escape');
    await comment(page, 'b4', 'q1');
    await page.waitForTimeout(3500);
    assert.equal((await notes(page)).length, 1);
  },
  'team: a task newly assigned to me, and urgent work moved onto the machine I am running': async ({ open, assert }) => {
    const page = await open({ role: 'team', notify: '1' });
    await page.waitForTimeout(500);
    const at = await nowIso(page);
    await page.evaluate((a) => window.__fake.write('update', 'tasks/m4', { assignee: 'alex', assignedAt: a, assignedBy: 'lead' }), at);
    await waitNotes(page, 1);
    assert.deepEqual(await notes(page), ['New task for you']);
    // c3 (Atos C, waiting) is moved to the Atos Q as urgent work, where Alex runs q1.
    await page.evaluate((a) => window.__fake.write('update', 'tasks/c3', { machine: 'Atos Q', urgent: true, movedAt: a, movedBy: 'lead', rank: 0.5 }), at);
    await waitNotes(page, 2);
    const n = (await page.evaluate(() => window.__fake.notes))[1];
    assert.equal(n.title, 'Urgent job on the Atos Q');
    assert.equal(n.body, '2238 · Gear was moved to the Atos Q, where you are running 2238 · Gear');
  },
  'admin: a machine marked down on another PC pops up; clicking it opens the Calendar View': async ({ open, assert }) => {
    const page = await open({ role: 'admin', notify: '1' });
    await page.waitForTimeout(500);
    const at = await nowIso(page);
    await page.evaluate((a) => window.__fake.write('set', 'settings/downtime', { list: [{ id: 'dn1', machine: 'CMM', from: a, to: null, reason: 'Breakdown', note: '', by: 'sam', at: a }] }), at);
    await waitNotes(page, 1);
    const n = (await page.evaluate(() => window.__fake.notes))[0];
    assert.equal(n.title, 'CMM is down');
    assert.equal(n.body, 'Breakdown, back time not known (marked by Sam)');
    await page.evaluate((id) => window.__fake.clickNote(id), n.id);
    await page.waitForSelector('[data-tab="calendar"][aria-pressed="true"]');
    await page.waitForSelector('[data-downtime]');
  },
};
