import { me, wholeBoard, myTasks } from './menus.mjs';

export const tests = {
  'my tasks: mark complete and undo': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    const mine = await page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    assert.deepEqual(mine, ['q1', 'q3']);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.match(await page.textContent('[data-my="q3"]'), /Waiting/);
    await shot(page, 'team');
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-my="q1"]'), /Completed at 10:42 am/); // r2 #33: 12-hour clock
    assert.match(await page.textContent('[data-my="q1"]'), /Atos Q · finished/);
    const doc = await page.evaluate(() => window.__fake.doc('completions/alex'));
    assert.ok(doc.tasks.q1);
    await shot(page, 'team-completed');
    await wholeBoard(page);
    assert.equal(await page.locator('[data-board] [data-row="q1"]').count(), 0);
    await myTasks(page);
    await page.click('[data-my="q1"] [data-undo]');
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
    assert.ok(!(await page.evaluate(() => window.__fake.doc('completions/alex'))).tasks.q1, 'completion entry cleared');
  },
  '1.4.0: the whole board is the working board (a "⋯" on every card); own cards marked': async ({ open, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await wholeBoard(page);
    const cards = await page.locator('[data-board] [data-task]').count();
    assert.ok(cards > 5);
    assert.equal(await page.locator('[data-board] [data-task] [data-card-menu]').count(), cards, 'every card has its menu');
    const marked = await page.$$eval('[data-board] [data-mine]', (els) => els.map((e) => e.dataset.task));
    assert.deepEqual(marked.sort(), ['q1', 'q3']);
    // Redesign: the running job has Mark complete on its card; the waiting one (q3) has it in its panel, where it asks first.
    await myTasks(page);
    assert.equal(await page.locator('[data-my="q1"] [data-complete]').count(), 1);
    assert.equal(await page.locator('[data-my="q3"] [data-complete]').count(), 0);
    await page.click('[data-my="q3"] [data-open-details]');
    assert.equal(await page.locator('[data-dialog="card"] [data-detail-complete]').count(), 1);
  },
  'a refused save shows a message and changes nothing': async ({ open, assert }) => {
    const page = await open({ role: 'team', taskList: '0' });
    await page.evaluate(() => window.__fake.denyWrites('completions/'));
    await page.click('[data-my="q1"] [data-complete]');
    assert.match(await page.textContent('[data-toast]'), /Couldn't save/);
    assert.match(await page.textContent('[data-my="q1"]'), /In progress/);
  },
  'phone width works': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }, { width: 390, height: 844 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
    await shot(page, 'team-phone');
  },
  '#11 #26 "Who are you?" opens in view over the board, and picking a name goes back to the top': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: '' }, { width: 1024, height: 600 });
    await wholeBoard(page); // with no name My tasks is short: scroll down the whole board
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert.ok(await page.evaluate(() => window.scrollY) > 100, 'scrolled down to the board');
    // A plain DOM click, so nothing scrolls the page for us.
    await page.evaluate(() => document.querySelector('[data-who-switch]').click());
    await page.waitForSelector('[data-who-dialog]');
    for (const id of ['alex', 'sam']) {
      const box = await page.locator(`[data-who="${id}"]`).boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 600, `${id} button is on screen (y=${box.y})`);
      assert.ok(box.height >= 44, 'large name buttons');
    }
    assert.equal(await page.evaluate(() => document.activeElement.dataset.who), 'alex', 'focus on the first name');
    assert.match(await page.textContent('[data-who-dialog]'), /Not on the list\? Ask the lab lead to add you \(their name menu → People & reasons\)\./);
    await shot(page, 'team-who-dialog');
    await page.click('[data-who="sam"]');
    await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'back at the top');
    assert.match(await page.textContent('[data-me-menu]'), /Using this PC: Sam/);
    await page.waitForSelector('[data-my-tasks]'); // back on My tasks
    // Cancel and Esc close it without changing the name (Switch person… is in the "Sam ▾" menu).
    await me(page, '[data-who-switch]');
    await page.click('[data-cancel-who]');
    await me(page, '[data-who-switch]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-who-dialog]').count(), 0);
    assert.match(await page.textContent('[data-me-menu]'), /Sam/);
  },
  '#12 a finished card keeps its place, so a second tap does not finish the next card': async ({ open, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    const order = () => page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
    const before = await order();
    // Redesign: the running job is on top (Running now), then Needs attention with the overdue item first.
    assert.deepEqual(before.slice(0, 2), ['q1', 'l1'], 'the overdue item heads Needs attention');
    const box = await page.locator('[data-my="l1"] [data-complete]').boundingBox();
    const x = box.x + box.width / 3;
    const y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    await page.waitForSelector('[data-my="l1"] .completed');
    assert.deepEqual((await order()).slice(0, before.length), before, 'nothing moved (the next repeat is added at the end)');
    await page.mouse.click(x, y); // the double tap
    await page.waitForTimeout(300);
    const done = (await page.evaluate(() => window.__fake.doc('completions/alex'))).tasks;
    assert.deepEqual(Object.keys(done), ['l1']);
    assert.match(await page.textContent('[data-my="l1"]'), /Done/);
  },
  '#15 #28 with no name chosen, no whole-board row is highlighted as yours': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: '' });
    await wholeBoard(page);
    assert.ok(await page.locator('[data-board] [data-task]').count() > 5);
    assert.equal(await page.locator('[data-board] [data-mine], [data-board] .mine, [data-team-tasklist] .mini-row.mine').count(), 0);
  },
  '#16 a tap anywhere on a whole-board row opens the card; rows are at least 44 px tall': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    await wholeBoard(page);
    const heights = await page.$$eval('[data-board] [data-task], [data-team-tasklist] [data-row]', (els) => els.map((e) => e.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h >= 44), `row heights ${heights}`);
    const row = page.locator('[data-team-tasklist] [data-row="l3"]');
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2); // on the name, at the right-hand end
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await page.textContent('#card-title'), /Order new styli/);
    await page.keyboard.press('Escape'); // #19e: Esc closes the card here too
    assert.equal(await page.locator('[data-dialog="card"]').count(), 0);
  },
  '#17 #35 the unread marker says "New"; a lone card in My tasks keeps the column width': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    // Clarity round 1 (B8): only news from the last two days is New, and the sample comment on l1 is from 21 Nov: add a fresh one.
    await page.evaluate(() => window.__fake.write('set', 'comments/kfresh', { taskId: 'l1', by: 'lead', at: '2026-12-02T09:00:00Z', text: 'Booked for Friday', editedAt: null }));
    await page.waitForSelector('[data-my="l1"] [data-unread]', { timeout: 10000 });
    assert.equal((await page.textContent('[data-my="l1"] [data-unread]')).trim(), 'New');
    const widths = await page.$$eval('[data-my]', (els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    assert.equal(widths.length, 4);
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 1, `card widths ${widths}`);
    await shot(page, 'team-my-tasks');
  },
  '#19 #29 #30 wording: Task List due dates and "To do", one way to say the place in line, "Details", red overdue': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    const head = (id) => page.textContent(`[data-my="${id}"] .card-top .status-note`);
    assert.equal((await head('l1')).trim(), 'Task List · due 1 Dec');
    assert.equal((await head('l2')).trim(), 'Task List · due 2 Dec');
    assert.equal((await head('q3')).trim(), 'Atos Q · 2nd in line');
    assert.equal((await page.textContent('[data-my="l2"] .chip')).trim(), 'To do');
    assert.equal((await page.textContent('[data-my="q3"] .chip')).trim(), 'Waiting');
    assert.equal((await page.textContent('[data-my="q3"] [data-open-details]')).trim(), 'Details');
    await wholeBoard(page);
    const board = await page.textContent('[data-board]');
    assert.doesNotMatch(board, /in line #|Waiting #/);
    assert.equal(await page.getAttribute('[data-board] [data-task="q3"] .pos', 'title'), '2nd in line');
    assert.match(await page.textContent('[data-team-tasklist] [data-col="Task List"] .col-meta'), /^3 to do$/);
    assert.match(await page.textContent('[data-team-tasklist] [data-row="l3"]'), /To do/);
    const red = await page.$eval('[data-team-tasklist] [data-row="l1"] [data-row-overdue]', (e) => getComputedStyle(e).color);
    assert.equal(red, 'rgb(138, 28, 12)');
  },
};

tests['r2 #17 #20: running work shows the time left or how far over it is; totals match the admin board'] = async ({ open, assert }) => {
  const page = await open({ role: 'team', taskList: '0' });
  // q1 (24 min) has run since 8:30: 1 h 48 min over at 10:42.
  assert.equal((await page.textContent('[data-my="q1"] [data-left]')).trim(), 'over by 1 h 48 min');
  assert.equal(await page.locator('[data-my="q3"] [data-left]').count(), 0, 'waiting work shows only its estimate');
  await wholeBoard(page);
  const team = {};
  for (const m of ['Atos Q', 'Atos C', 'CMM']) team[m] = (await page.textContent(`[data-board] [data-col="${m}"] [data-hours]`)).trim();
  assert.equal(team['Atos Q'], '2 h 12 min left'); // r2 #25: was '2.2 h left'
  const admin = await open({ role: 'admin', taskList: '0' });
  for (const m of ['Atos Q', 'Atos C', 'CMM']) assert.equal((await admin.textContent(`[data-col="${m}"] [data-hours]`)).trim(), team[m], m);
  assert.equal((await admin.textContent('[data-task="q1"] [data-left]')).trim(), 'over by 1 h 48 min');
  assert.equal((await admin.textContent('[data-task="q1"] [data-est]')).trim(), '24 min', 'the estimate itself is unchanged');
  await admin.click('[data-tab="calendar"]');
  for (const m of ['Atos Q', 'Atos C', 'CMM']) assert.equal((await admin.textContent(`[data-lane-head="${m}"] [data-work]`)).trim(), team[m], `${m}: Calendar View agrees`);
};
tests['r2 #17: finished cards and the next repeat I made by finishing one are not New'] = async ({ open, assert }) => {
  const page = await open({ role: 'team' });
  // Clarity round 1 (B8): only news from the last two days is New, and the sample comment on l1 is from 21 Nov: add a fresh one.
  await page.evaluate(() => window.__fake.write('set', 'comments/kfresh', { taskId: 'l1', by: 'lead', at: '2026-12-02T09:00:00Z', text: 'Booked for Friday', editedAt: null }));
  await page.waitForSelector('[data-my="l1"] [data-unread]', { timeout: 10000 });
  // Clarity round 2 (C2B5): running and paused work never says New (it is already in front of the person), so the
  // "given to me" New is checked on q3, which the lead gave Alex and is waiting (was q1, which is running).
  assert.equal(await page.locator('[data-my="q1"] [data-unread]').count(), 0, 'running: no New');
  assert.equal(await page.locator('[data-my="q3"] [data-unread]').count(), 1, 'the lead gave Alex q3');
  assert.equal(await page.locator('[data-my="l1"] [data-unread]').count(), 1);
  await page.click('[data-my="q1"] [data-complete]');
  await page.waitForSelector('[data-my="q1"] [data-undo]');
  assert.equal(await page.locator('[data-my="q1"] [data-unread]').count(), 0, 'finished: no New');
  await page.click('[data-my="l1"] [data-complete]');
  await page.waitForSelector('[data-my="l1-r2"]');
  assert.equal(await page.locator('[data-my="l1"] [data-unread]').count(), 0);
  assert.equal(await page.locator('[data-my="l1-r2"] [data-unread]').count(), 0, 'the next one came from my own completion');
};

tests['r2 #12 when the shared-PC name resets, the last person\'s open card and comment draft close; only the same person gets them back'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'team' }, { width: 1024, height: 768 });
  await page.click('[data-my="l1"] [data-open-details]');
  await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Started fixturing, ');
  await page.clock.fastForward('15:00'); // 15 minutes without use
  await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
  assert.match(await page.textContent('[data-who-switch]'), /Who are you\?/);
  assert.match(await page.textContent('[data-toast]'), /name was cleared and what was open was closed/);
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'back at the top');
  await shot(page, 'team-name-reset');
  // Sam walks up: nothing of Alex's is open, and Alex's words are not in Sam's comment box.
  await page.click('[data-who-switch]');
  await page.click('[data-who="sam"]');
  await page.waitForSelector('[data-who-dialog]', { state: 'detached' });
  assert.equal(await page.locator('[data-dialog]').count(), 0, 'no dialog left open');
  assert.equal(await page.locator('[data-toast]').count(), 0);
  await wholeBoard(page);
  await page.click('[data-team-tasklist] [data-row="l1"] .card-open');
  await page.waitForSelector('[data-dialog="card"] textarea[name="comment"]');
  assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), '', 'Sam gets an empty comment box');
  await page.keyboard.press('Escape');
  // The same person picking their name again gets the card and the draft back.
  await me(page, '[data-who-switch]');
  await page.click('[data-who="alex"]');
  await page.click('[data-my="l1"] [data-open-details]');
  await page.fill('[data-dialog="card"] textarea[name="comment"]', 'Back after lunch');
  await page.clock.fastForward('15:00');
  await page.waitForSelector('[data-dialog="card"]', { state: 'detached' });
  await page.click('[data-who-switch]');
  await page.click('[data-who="alex"]');
  await page.waitForSelector('[data-dialog="card"] textarea[name="comment"]');
  assert.equal(await page.inputValue('[data-dialog="card"] textarea[name="comment"]'), 'Back after lunch');
  await page.click('[data-add-comment]');
  await page.waitForSelector('[data-dialog="card"] .comment >> text=Back after lunch');
  assert.match(await page.textContent('[data-dialog="card"] .comment:last-child .comment-head'), /^Alex/, 'posted as Alex');
};

tests['r2 #13 a finished card keeps its place until a natural break, then moves under "Done today" with Undo'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'team' }, { width: 1024, height: 768 });
  const order = () => page.$$eval('[data-my]', (els) => els.map((e) => e.dataset.my));
  const doneGroup = () => page.$$eval('[data-done-group] [data-my]', (els) => els.map((e) => e.dataset.my));
  const before = await order();
  // Redesign: Running now (q1), Needs attention (l1 overdue, l2 due today), Up next (q3).
  assert.deepEqual(before, ['q1', 'l1', 'l2', 'q3']);
  await page.click('[data-my="l2"] [data-complete]');
  await page.waitForSelector('[data-my="l2"] .completed');
  assert.deepEqual(await order(), before, 'right after the tap nothing moves');
  assert.equal(await page.locator('[data-done-head]').count(), 0);
  // Picking the name again is a natural break: the finished card goes below the open ones.
  await me(page, '[data-who-switch]');
  await page.click('[data-who="alex"]');
  await page.waitForSelector('[data-done-head]');
  assert.deepEqual(await order(), ['q1', 'l1', 'q3', 'l2']);
  assert.equal((await page.textContent('[data-done-head]')).trim(), 'Done today (1)');
  assert.deepEqual(await doneGroup(), ['l2']);
  await page.waitForTimeout(500); // let the cards finish sliding
  await shot(page, 'team-done-today');
  // Undo is still there; the card stays where it was tapped until the screen is left alone for a while.
  await page.click('[data-my="l2"] [data-undo]');
  await page.waitForSelector('[data-my="l2"] [data-complete]');
  assert.deepEqual(await order(), ['q1', 'l1', 'q3', 'l2'], 'an undone card does not jump under the finger');
  await page.clock.runFor(80000); // no one touches the screen for over a minute
  await page.waitForFunction(() => document.querySelectorAll('[data-done-head]').length === 0);
  assert.deepEqual(await order(), before, 'back in its place among the open cards');
  // Same for a finished card: left alone, it moves down to Done today.
  await page.click('[data-my="l1"] [data-complete]');
  await page.waitForSelector('[data-my="l1"] .completed');
  assert.deepEqual((await order()).slice(0, 2), ['q1', 'l1'], 'kept in place while the person is still tapping');
  await page.clock.runFor(80000);
  await page.waitForSelector('[data-done-group] [data-my="l1"]');
  assert.equal(await page.locator('[data-my-section="attention"] [data-my="l1"]').count(), 0, 'gone from Needs attention: the next job is at the top again');
};

// ---- Redesign: the tablet view ----
tests['tablet: header with Search, Calendar and "<name> ▾"; My tasks / Whole board; Running now, Needs attention, Up next; 48 px targets'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'team' }, { width: 1024, height: 768 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.waitForFunction(() => matchMedia('(pointer: coarse)').matches);
  assert.equal(await page.locator('[data-team-head] input[name="quickSearch"]').count(), 1);
  assert.match(await page.textContent('[data-team-head] [data-calendar-view]'), /Calendar/);
  assert.match(await page.getAttribute('[data-me-menu]', 'aria-label'), /^Using this PC: Alex\./);
  assert.equal((await page.textContent('[data-team-view="mine"]')).trim(), 'My tasks · 4');
  assert.equal(await page.getAttribute('[data-team-view="mine"]', 'aria-pressed'), 'true');
  // Running now: the big card; Needs attention: overdue and due today; Up next: the rest, with a chevron to the panel.
  assert.match(await page.textContent('[data-my="q1"] .tc-where'), /Running now on Atos Q/);
  assert.deepEqual(await page.$$eval('[data-my-section="attention"] [data-my]', (els) => els.map((e) => e.dataset.my)), ['l1', 'l2']);
  assert.deepEqual(await page.$$eval('[data-my-section="next"] [data-my]', (els) => els.map((e) => e.dataset.my)), ['q3']);
  for (const sel of ['[data-me-menu]', '[data-calendar-view]', '[data-add-own]', '[data-team-view="board"]', '[data-my="q1"] [data-parts-plus]', '[data-my="q1"] [data-complete]',
    '[data-my="l1"] [data-complete]', '[data-my="q3"] [data-open-details]', 'input[name="quickSearch"]']) {
    const h = await page.$eval(sel, (e) => e.getBoundingClientRect().height);
    assert.ok(h >= 44, `${sel}: ${h}px`);
  }
  for (const sel of ['[data-me-menu]', '[data-calendar-view]', '[data-my="q1"] [data-parts-plus]', '[data-my="q3"] [data-open-details]']) {
    const h = await page.$eval(sel, (e) => e.getBoundingClientRect().height);
    assert.ok(h >= 48, `${sel}: ${h}px (touch)`);
  }
  await shot(page, 'redesign-team-mytasks');
  // A full-page picture of a page taller than the screen switches touch emulation off again.
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.waitForFunction(() => matchMedia('(pointer: coarse)').matches);
  // The "Alex ▾" menu: Switch person… and This PC…, 48 px items on touch.
  await page.click('[data-me-menu]');
  assert.deepEqual(await page.$$eval('[data-menu="me"] .mi-label', (els) => els.map((e) => e.textContent.trim())), ['Print MR tags…', 'Print production QR codes…', 'Tag photos…', 'Switch person…', 'This PC…']);
  assert.ok(await page.$eval('[data-menu="me"] [data-who-switch]', (e) => e.getBoundingClientRect().height) >= 48);
  await page.click('[data-menu="me"] [data-open-pc]');
  await page.waitForSelector('[data-pc-menu]');
  await page.keyboard.press('Escape');
  // A machine that is down is said once, in the header of the section with my jobs on it.
  await page.evaluate(() => window.__fake.write('set', 'settings/downtime', { list: [{ id: 'dn1', machine: 'Atos Q', from: '2026-12-02T10:00:00', to: '2026-12-02T14:00:00', reason: 'Calibration', note: '', by: 'lead', at: '2026-12-02T10:00:00' }] }));
  await page.waitForSelector('[data-my-section="next"] [data-my-down]', { timeout: 10000 });
  assert.equal(await page.locator('[data-my-section="next"] [data-my-down]').count(), 1);
  assert.match(await page.textContent('[data-my-section="next"] [data-my-down]'), /Atos Q down — Calibration, back 2:00 pm/);
  assert.equal(await page.locator('[data-my="q3"] [data-my-down]').count(), 0, 'not repeated on the row');
  // Whole board.
  await wholeBoard(page);
  assert.equal(await page.getAttribute('[data-team-view="board"]', 'aria-pressed'), 'true');
  assert.equal(await page.locator('[data-my-tasks]').count(), 0);
  await shot(page, 'redesign-team-board');
};
tests['tablet: Up next shows a few rows, then "Show all N"'] = async ({ open, assert }) => {
  const page = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
  const n = await page.$$eval('[data-my-section="next"] [data-my]', (els) => els.length);
  const all = Number((await page.textContent('[data-my-section="next"] h3')).match(/(\d+)/)[1]);
  if (all > 7) {
    assert.equal(n, 6);
    await page.click('[data-next-all]');
    assert.equal(await page.locator('[data-my-section="next"] [data-my]').count(), all);
    await page.click('[data-next-all]');
    assert.equal(await page.locator('[data-my-section="next"] [data-my]').count(), 6);
  } else assert.equal(n, all);
};
