import { me } from './menus.mjs';
export const tests = {
  'three columns with backlog hours, urgent tag and no controls': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    const heads = await page.locator('[data-col] h2').allTextContents();
    assert.deepEqual(heads.map((s) => s.trim()), ['Atos Q', 'Atos C', 'CMM']);
    // r2 #20 (changed): work left, with the running job counted by what is left of it (here: nothing, it is over).
    // r2 #25 (changed): under 10 hours in hours and minutes, like the cards (was "2.2 h left", "3.7 h left").
    assert.equal((await page.locator('[data-col="Atos Q"] [data-hours]').textContent()).trim(), '2 h 12 min left');
    // Clarity round 2 (C2B3): the sample data has one more running job, m5 on the CMM (on track, 38 min left), so the
    // CMM's work left is 38 min more (was '3 h 43 min left').
    assert.equal((await page.locator('[data-col="CMM"] [data-hours]').textContent()).trim(), '4 h 21 min left');
    assert.match(await page.locator('[data-col="Atos Q"] [data-row="q2"]').textContent(), /urgent/i);
    assert.match(await page.locator('[data-col="Atos C"] [data-card="c2"]').textContent(), /Paused since 09:15|Paused/);
    assert.equal(await page.locator('button, input, select, textarea').count(), 0);
    await shot(page, 'tv');
  },
  'connection lost banner': async ({ open, assert }) => {
    const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
    await page.evaluate(() => window.__fake.setPresent(false));
    await page.waitForSelector('[data-banner]', { timeout: 10000 });
    const text = (await page.locator('[data-banner]').textContent()).trim();
    assert.match(text, /^Can't reach the data folder — last update \d{1,2}:\d\d [ap]m$/); // r2 #33: 12-hour clock
    await page.evaluate(() => window.__fake.setPresent(true));
    await page.waitForSelector('[data-banner]', { state: 'detached', timeout: 10000 });
  },
  'a column that overflows ends with +N more': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', extraCmm: '12' }, { width: 1920, height: 1080 });
    const more = page.locator('[data-col="CMM"] [data-more]');
    // and the hidden rows' hours (#20); Clarity round 2 (C2B9): whole hours from 10 h up, never "12.3 h" beside "1 h 48 min".
    assert.match((await more.textContent()).trim(), /^\+\d+ more · \d+ h$/);
    const box = await page.locator('[data-col="CMM"]').boundingBox();
    assert.ok(box.y + box.height <= 1080, 'CMM column fits on screen');
    await shot(page, 'tv-overflow');
  },
};
tests['the TV account (not on the People list) gets the TV view'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' });
  assert.equal(await page.locator('[data-col] h2').count(), 3);
  assert.equal(await page.locator('[data-my], [data-complete]').count(), 0);
};
tests['Ctrl+Shift+Q asks for the admin PIN before leaving TV mode'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true);
  await page.keyboard.press('Control+Shift+Q');
  await page.fill('input[name="pin"]', '0000');
  await page.click('[data-pin-submit]');
  assert.match(await page.textContent('[data-pin-error]'), /not right/);
  await page.fill('input[name="pin"]', '1234');
  await page.click('[data-pin-submit]');
  await page.waitForSelector('[data-role="team"]');
  assert.equal(await page.evaluate(() => window.__fake.tv.on), false);
};
tests['the TV shows how many Task List items are overdue'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  // Said as Task List items, so it doesn't read as one of the machine jobs on screen (#21).
  assert.equal((await page.textContent('[data-overdue]')).trim(), '1 Task List item overdue');
  assert.equal(await page.locator('[data-overdue-jobs]').count(), 0, 'no machine job is overdue');
};
tests['#21 an overdue machine job gets the red Overdue chip and its own count; due today gets the amber chip'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  await page.evaluate(() => window.__fake.write('update', 'tasks/c3', { dueDate: '2026-12-01' }));
  await page.evaluate(() => window.__fake.write('update', 'tasks/q1', { dueDate: '2026-12-02' }));
  await page.waitForSelector('[data-row="c3"] [data-due-tag="overdue"]', { timeout: 10000 });
  await page.waitForSelector('[data-card="q1"] [data-due-tag="today"]', { timeout: 10000 });
  // Clarity round 1 (B6): "Overdue: 2238 Gear — Atos C, 1st" on the header's late line (was "1 overdue job").
  assert.equal((await page.textContent('[data-overdue-jobs]')).trim(), 'Overdue');
  assert.equal((await page.textContent('[data-overdue-where]')).trim(), ': 2238 Gear — Atos C, 1st');
  assert.equal((await page.textContent('[data-overdue]')).trim(), '1 Task List item overdue');
};
tests['#22 a paused job is counted as paused, not running'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal((await page.textContent('[data-col="Atos C"] [data-counts]')).trim(), '1 running · 1 paused · 1 waiting');
  assert.equal((await page.textContent('[data-col="Atos Q"] [data-counts]')).trim(), '1 running · 3 waiting');
};
tests['#20 the 1080p layout is scaled to 1366x768, 1280x720 and 4K screens: every waiting job shows'] = async ({ open, shot, assert }) => {
  const sizes = [[1366, 768], [1280, 720], [3840, 2160]];
  const heads = {};
  for (const [width, height] of sizes) {
    const page = await open({ role: 'tv' }, { width, height });
    const got = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('.tv-col')].map((c) => c.querySelectorAll('.tv-row:not([hidden])').length),
      more: [...document.querySelectorAll('[data-more]')].filter((m) => !m.hidden).length,
      page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      tv: (({ width: w, height: h }) => [Math.round(w), Math.round(h)])(document.querySelector('.tv').getBoundingClientRect()),
      head: document.querySelector('.tv-head h1').getBoundingClientRect().height,
    }));
    // Clarity round 2 (C2B3): the sample CMM now has two running jobs (m5, on track, was added), so its third waiting row
    // goes under "+1 more" on every screen size alike (was [3, 1, 3] with nothing hidden). What this checks is unchanged:
    // every size shows exactly what a 1080p TV shows.
    assert.deepEqual(got.rows, [3, 1, 2], `${width}x${height}: the same waiting rows as 1080p`);
    assert.equal(got.more, 1, `${width}x${height}: only the CMM's last row is hidden`);
    assert.deepEqual(got.page, [width, height], `${width}x${height}: no scrolling`);
    assert.deepEqual(got.tv, [width, height], `${width}x${height}: fills the screen`);
    heads[width] = got.head;
    if (width === 1366) await shot(page, 'tv-1366');
    await page.close();
  }
  assert.ok(Math.abs(heads[3840] / heads[1280] - 3) < 0.1, '4K text is three times the 720p size (twice 1080p)');
};
tests['#23 with the data folder unreachable the header says it is not updating, in large type'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.match(await page.textContent('.tv-head'), /updates live/);
  await page.evaluate(() => window.__fake.setPresent(false));
  await page.waitForSelector('[data-not-updating]', { timeout: 10000 });
  assert.match((await page.textContent('[data-not-updating]')).trim(), /^Not updating since \d{1,2}:\d\d [ap]m$/); // r2 #33
  assert.doesNotMatch(await page.textContent('.tv-head'), /updates live/);
  assert.ok(parseFloat(await page.$eval('[data-banner]', (e) => getComputedStyle(e).fontSize)) >= 30, 'TV-sized warning');
  assert.ok(await page.$eval('.tv', (e) => e.classList.contains('stale')), 'the columns are dimmed');
  await shot(page, 'tv-offline');
  await page.evaluate(() => window.__fake.setPresent(true));
  await page.waitForSelector('[data-not-updating]', { state: 'detached', timeout: 10000 });
  assert.match(await page.textContent('.tv-head'), /updates live/);
};
tests['#24 Ctrl+Shift+Q: a dark TV-sized PIN prompt about leaving TV mode, with Cancel, that goes back to the board after a minute'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1366, height: 768 });
  await page.keyboard.press('Control+Shift+Q');
  await page.waitForSelector('[data-tv-pin]');
  assert.match(await page.textContent('[data-tv-pin] h1'), /Leave TV mode/);
  assert.match(await page.textContent('[data-pin-message]'), /admin PIN to leave TV mode/);
  assert.equal(await page.$eval('[data-tv-pin]', (e) => getComputedStyle(e).backgroundColor), 'rgb(14, 18, 23)', 'dark, like the board');
  await shot(page, 'tv-exit');
  // Cancel goes back to the board.
  await page.click('[data-pin-cancel]');
  await page.waitForSelector('[data-col]');
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true);
  // Left alone, it goes back to the board after a minute; typing keeps it open.
  await page.keyboard.press('Control+Shift+Q');
  await page.waitForSelector('[data-tv-pin]');
  await page.clock.runFor(40000);
  await page.keyboard.press('1');
  await page.clock.runFor(40000);
  assert.equal(await page.locator('[data-tv-pin]').count(), 1, 'still open 40 s after the last key');
  await page.clock.runFor(25000);
  await page.waitForSelector('[data-col]');
  assert.equal(await page.locator('[data-tv-pin]').count(), 0);
  assert.equal(await page.evaluate(() => window.__fake.tv.on), true, 'still in TV mode');
};
tests['#25 admin Preview: TV shows the TV\'s 16:9 board scaled to fit, with Back to admin above it'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'admin' }, { width: 1440, height: 900 });
  await me(page, '[data-preview="tv"]');
  await page.waitForSelector('[data-tv-preview] [data-col]');
  const tv = await page.locator('[data-tv-preview] .tv').boundingBox();
  const back = await page.locator('[data-exit-preview]').boundingBox();
  assert.ok(Math.abs(tv.width / tv.height - 16 / 9) < 0.01, 'a 16:9 frame, like the TV');
  assert.ok(tv.width <= 1440 && tv.y + tv.height <= 900, 'fits the window');
  assert.ok(back.y + back.height <= tv.y, 'the button sits above the board, not over it');
  const rows = await page.$$eval('[data-tv-preview] .tv-col', (cols) => cols.map((c) => c.querySelectorAll('.tv-row:not([hidden])').length));
  // Clarity round 2 (C2B3): [3, 1, 2] since the sample CMM has a second running job (m5); was [3, 1, 3].
  assert.deepEqual(rows, [3, 1, 2], 'the same rows as a 1080p TV');
  await shot(page, 'admin-preview-tv');
  await page.click('[data-exit-preview]');
  await page.waitForSelector('[data-tab="board"]');
};
tests['r2 #20 a running job shows the time left or how far over its estimate it is, not its whole estimate'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  // m1 (CMM, estimate 1 h 10 min) has run since 8:30; at 10:42 it is 1 h 2 min over.
  assert.equal((await page.textContent('[data-card="m1"] [data-left]')).trim(), 'Over by 1 h 2 min');
  assert.match(await page.textContent('[data-card="m1"] .tv-sub'), /est\. 1 h 10 min/);
  // Clarity round 2 (C2A1): amber once it has worked more than 1.5x its estimate (2 h 12 min on 1 h 10 min), and that is
  // the only "over" marker: no Over chip (the class was 'overrun', given from 1x).
  assert.ok(await page.$eval('[data-card="m1"] [data-left]', (e) => e.classList.contains('bigover')), 'amber');
  assert.equal(await page.locator('[data-card="m1"] .chip.bigover, [data-card="m1"] [data-big-over]:not([data-left])').count(), 0, 'no Over chip');
  // The on-track job (m5, added to the sample data) is not amber.
  assert.equal((await page.textContent('[data-card="m5"] [data-left]')).trim(), '38 min left');
  assert.ok(!(await page.$eval('[data-card="m5"] [data-left]', (e) => e.classList.contains('bigover'))), 'on track: not amber');
  // Waiting jobs keep their estimate.
  assert.equal((await page.textContent('[data-row="m3"] .tv-est')).trim(), '1 h 35 min');
  await shot(page, 'tv-running-left');
  // Later in the day a fresh start shows the time left: restart q1 (24 min) now.
  await page.evaluate(() => window.__fake.write('update', 'tasks/q1', { statusLog: [{ status: 'in_progress', at: new Date(Date.now() - 10 * 60000).toISOString(), by: 'lead' }] }));
  // Clarity round 2 (C2B2): "~" only on a figure from the rate per part, on every screen; this one is the estimate minus
  // the time worked, so it has none (was "~14 min left", which only the TV said).
  await page.waitForFunction(() => /(^|[^~])14 min left/.test(document.querySelector('[data-card="q1"] [data-left]').textContent), null, { timeout: 10000 });
};
tests['r2 #20 #21 the TV gives the same hours and Booked until as the Calendar View, and no summed backlog hours'] = async ({ open, assert }) => {
  const tv = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  const tvSays = {};
  for (const m of ['Atos Q', 'Atos C', 'CMM']) {
    tvSays[m] = [(await tv.textContent(`[data-col="${m}"] [data-hours]`)).trim(), (await tv.textContent(`[data-col="${m}"] [data-booked-until]`)).trim()];
  }
  // r2 #25: was '3.7 h left'. Clarity round 2 (C2B3): the sample CMM has one more running job (m5, 38 min left), so
  // 38 min more work and a later Booked until (was '3 h 43 min left', 2:25 pm), and 12 tasks (was 11).
  assert.deepEqual(tvSays.CMM, ['4 h 21 min left', 'Booked until Wed 2 Dec, 3:03 pm']);
  assert.equal((await tv.textContent('.tv-head .sub')).split('·')[0].trim(), '12 tasks queued across 3 machines');
  assert.doesNotMatch(await tv.textContent('.tv-head'), /backlog|\d+\.\d h/);
  const admin = await open({ role: 'admin' });
  await admin.click('[data-tab="calendar"]');
  for (const m of ['Atos Q', 'Atos C', 'CMM']) {
    const cal = [(await admin.textContent(`[data-lane-head="${m}"] [data-work]`)).trim(), (await admin.textContent(`[data-lane-head="${m}"] [data-booked-until]`)).replace(/\s+/g, ' ').trim()];
    assert.deepEqual(cal, tvSays[m], `${m}: TV and Calendar View agree`);
  }
  await admin.click('[data-tab="board"]');
  for (const m of ['Atos Q', 'Atos C', 'CMM']) assert.equal((await admin.textContent(`[data-col="${m}"] [data-hours]`)).trim(), tvSays[m][0], `${m}: board agrees`);
};
tests['r2 #21 with weeks of work the TV says the date the queue should be done'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv', seed: 'busy' }, { width: 1920, height: 1080 });
  for (const m of ['Atos Q', 'Atos C', 'CMM']) assert.match((await page.textContent(`[data-col="${m}"] [data-booked-until]`)).trim(), /^Booked until \w{3} \d{1,2} \w{3}, \d{1,2}:\d\d [ap]m$/);
  await shot(page, 'tv-busy');
};
tests['r2 #18 an overdue job hidden under "+N more" is named in the header and counted on the overflow line'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv', seed: 'busy' }, { width: 1920, height: 1080 });
  await page.evaluate(() => window.__fake.write('update', 'tasks/b-CMM-15', { dueDate: '2026-11-27' }));
  await page.evaluate(() => window.__fake.write('update', 'tasks/b-AtosQ-12', { dueDate: '2026-12-02' }));
  await page.waitForSelector('[data-overdue-where]', { timeout: 10000 });
  assert.equal(await page.isVisible('[data-row="b-CMM-15"]'), false, 'the overdue row itself is below the fold');
  // Clarity round 1 (B6): shorter and on its own larger line (was "1 overdue job: 3071 · Housing (CMM, 19th in line)").
  assert.equal((await page.textContent('[data-overdue-jobs]')).trim(), 'Overdue');
  assert.equal((await page.textContent('[data-overdue-where]')).trim(), ': 3071 Housing — CMM, 19th');
  // Rows stay in queue order; the overflow line says what is hidden, in red / amber.
  await page.waitForSelector('[data-col="CMM"] [data-more-overdue]');
  // Clarity round 2 (C2B7): one hidden flagged job is named on the overflow line (was "· 1 overdue" alone), in whole hours (C2B9).
  assert.match((await page.textContent('[data-col="CMM"] [data-more]')).trim(), /^\+\d+ more · \d+ h · 1 overdue: 3071 Housing$/);
  assert.match((await page.textContent('[data-col="Atos Q"] [data-more]')).trim(), /^\+\d+ more · .+ · 1 due today: \d+ \w+$/);
  assert.equal(await page.$eval('[data-more-overdue]', (e) => getComputedStyle(e).color), 'rgb(255, 180, 160)');
  await shot(page, 'tv-hidden-overdue');
};
tests['r2 #19 #24 an idle machine says Free and what is next; an empty one says Free · Nothing queued, once'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal(await page.locator('[data-free]').count(), 0, 'every machine is running something');
  await page.evaluate(() => window.__fake.write('update', 'tasks/q1', { status: 'done', doneAt: new Date().toISOString(), doneBy: 'lead' }));
  await page.waitForSelector('[data-col="Atos Q"] [data-free]', { timeout: 10000 });
  const free = page.locator('[data-col="Atos Q"] [data-free]');
  assert.equal((await free.locator('.tv-free-word').textContent()).trim(), 'Free');
  assert.match((await free.locator('[data-free-next]').textContent()).trim(), /^Next: \S+ · .+/);
  const first = await page.$eval('[data-col="Atos Q"] .tv-row', (e) => e.querySelector('.tv-row-name').textContent.trim());
  assert.equal((await free.locator('[data-free-next]').textContent()).trim(), `Next: ${first}`, 'the first job in line');
  const box = await free.boundingBox();
  const label = await page.locator('[data-col="Atos Q"] .tv-label').boundingBox();
  assert.ok(box.y < label.y, 'in the card slot, above Up next');
  await shot(page, 'tv-free');
  const empty = await open({ role: 'tv', seed: 'empty' }, { width: 1366, height: 768 });
  for (const m of ['Atos Q', 'Atos C', 'CMM']) {
    const col = (await empty.textContent(`[data-col="${m}"]`)).replace(/\s+/g, ' ').trim();
    assert.equal(col, `${m} Free Nothing queued`, `${m}: said once, no "0 min left"`);
  }
  assert.match(await empty.textContent('.tv-head .sub'), /^Nothing queued on any machine/);
  await shot(empty, 'tv-empty');
};
tests['r2 #22 #23 row flags are larger and Overdue differs from Urgent by shape; a long name does not squash In progress'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1366, height: 768 });
  await page.evaluate(() => window.__fake.write('set', 'people/kod', { label: 'Katharina Oberhausen-Delacroix', active: true }));
  await page.evaluate(() => window.__fake.write('update', 'tasks/m1', { assignee: 'kod' }));
  await page.evaluate(() => window.__fake.write('update', 'tasks/q3', { dueDate: '2026-11-30' }));
  await page.waitForSelector('[data-row="q3"] [data-due-tag="overdue"]', { timeout: 10000 });
  await page.waitForFunction(() => /Katharina/.test(document.querySelector('[data-card="m1"] .tv-who').textContent), null, { timeout: 10000 });
  const style = (sel) => page.$eval(sel, (e) => { const c = getComputedStyle(e); return { size: parseFloat(c.fontSize), bg: c.backgroundColor, ring: c.boxShadow, h: e.getBoundingClientRect().height }; });
  const urgent = await style('[data-row="q2"] .chip.urgent');
  const overdue = await style('[data-row="q3"] .chip.overdue');
  assert.ok(urgent.size >= 20 && overdue.size >= 20, `row chips ${urgent.size}/${overdue.size} px (were 16)`);
  assert.equal(overdue.bg, 'rgba(0, 0, 0, 0)', 'Overdue is an outlined pill');
  assert.notEqual(urgent.bg, 'rgba(0, 0, 0, 0)', 'Urgent stays solid');
  assert.match(overdue.ring, /inset/);
  // The In progress chip stays on one line next to a long name; the name is cut short with an ellipsis.
  const chip = await style('[data-card="m1"] .chip.in_progress');
  const who = await page.$eval('[data-card="m1"] .tv-who', (e) => ({ h: e.getBoundingClientRect().height, cut: e.scrollWidth > e.clientWidth, ws: getComputedStyle(e).whiteSpace }));
  const ref = await style('[data-card="q1"] .chip.in_progress');
  assert.equal(Math.round(chip.h), Math.round(ref.h), 'chip height as on a short-named card');
  assert.equal(who.ws, 'nowrap');
  assert.ok(who.h < 40, `name on one line (${who.h} px)`);
  await shot(page, 'tv-long-name');
};
// 1.2.1: the way out of TV mode is visible. Moving the mouse (or a tap) shows "Exit TV mode…" for 10 seconds.
tests['moving the mouse shows Exit TV mode for 10 seconds; it asks for the admin PIN'] = async ({ open, shot, assert }) => {
  const page = await open({ role: 'tv' }, { width: 1920, height: 1080 });
  assert.equal(await page.locator('[data-tv-controls]').count(), 0, 'nothing shows until someone moves the mouse');
  await page.mouse.move(900, 500);
  await page.mouse.move(960, 540);
  await page.waitForSelector('[data-tv-exit]');
  assert.match(await page.textContent('[data-tv-controls]'), /This PC is in TV mode/);
  assert.equal(await page.$eval('.tv', (e) => getComputedStyle(e).cursor), 'default', 'the pointer shows while the controls are up');
  await shot(page, 'tv-controls');
  // Left alone it goes away after 10 s; more movement keeps it up.
  await page.clock.runFor(6000);
  await page.mouse.move(970, 545);
  await page.clock.runFor(6000);
  assert.equal(await page.locator('[data-tv-controls]').count(), 1, 'still up 6 s after the last move');
  await page.clock.runFor(5000);
  await page.waitForSelector('[data-tv-controls]', { state: 'detached' });
  assert.equal(await page.$eval('.tv', (e) => getComputedStyle(e).cursor), 'none');
  // A tap shows it too; Exit TV mode… opens the admin PIN screen, and the right PIN leaves TV mode.
  await page.mouse.down(); await page.mouse.up();
  await page.click('[data-tv-exit]');
  await page.waitForSelector('[data-tv-pin]');
  assert.equal(await page.locator('[data-tv-controls]').count(), 0, 'hidden behind the PIN screen');
  await page.fill('input[name="pin"]', '1234');
  await page.click('[data-pin-submit]');
  await page.waitForSelector('[data-role="team"]');
  assert.equal(await page.evaluate(() => window.__fake.tv.on), false);
  // The TV choice says how to leave it later, and points a shared PC at the TV window.
  const tvText = await page.textContent('[data-role="tv"]');
  assert.match(tvText, /move the mouse or tap the screen, then Exit TV mode/);
  assert.match(tvText, /Open TV window/);
};
tests['the TV window: moving the mouse shows Full screen on / off and Close TV window'] = async ({ open, assert }) => {
  const page = await open({ role: 'tv', window: 'tv' }, { width: 1280, height: 720 });
  await page.mouse.move(600, 300);
  await page.mouse.move(640, 360);
  await page.waitForSelector('[data-tv-fullscreen]');
  assert.equal(await page.locator('[data-tv-exit]').count(), 0, 'the TV window is closed, not left');
  assert.match(await page.textContent('[data-tv-controls]'), /Esc: leave full screen/);
  await page.evaluate(() => { window.__fake.tv.window = true; });
  await page.click('[data-tv-close]');
  await page.waitForFunction(() => window.__fake.tv.window === false);
};
