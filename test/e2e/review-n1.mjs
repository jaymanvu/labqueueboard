import { openCol, openMe, wholeBoard, closeLabSetup } from './menus.mjs';
// User review n1 (lab lead + technician on a 1024 px tablet + TV): search order and placement, Mark down from the
// column header, date hints, local-only links, Stats labels, all parts done, the TV's Late jobs and bigger text,
// down machines on My tasks, the calendar's At risk / Yours marks, and Mark complete on waiting cards.
const write = (page, p, data) => page.evaluate(([x, d]) => window.__fake.write('update', x, d), [p, data]);
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = (page, sel) => page.textContent(sel).then((s) => s.replace(/\s+/g, ' ').trim());
const results = (page) => page.$$eval('[data-result]', (els) => els.map((e) => `${e.closest('[data-result-group]').dataset.resultGroup}:${e.dataset.result}`));
/** CMM down now with no back time, and planned down time on the Atos C tomorrow afternoon. */
const downScenario = (page) => page.evaluate(() => window.__fake.write('set', 'settings/downtime', { list: [
  { id: 'dp1', machine: 'Atos C', from: '2026-12-03T13:00:00', to: '2026-12-03T16:00:00', reason: 'Maintenance', note: 'Turntable service', by: 'lead', at: '2026-12-01T08:00:00Z' },
  { id: 'dn1', machine: 'CMM', from: '2026-12-02T10:20:00', to: null, reason: 'Breakdown', note: 'Probe crash', by: 'lead', at: '2026-12-02T10:20:00' },
] }));

export const tests = {
  'L1 T8: equal matches put the running card first, then urgent and by place in line; At risk chips; a hint that helps': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await write(page, 'tasks/m2', { neededBy: '2026-12-01' });
    await page.waitForSelector('[data-task="m2"] [data-risk="late"]', { timeout: 10000 });
    await page.fill('input[name="quickSearch"]', '2238');
    await page.waitForSelector('[data-search-results]');
    const board = (await results(page)).filter((r) => r.startsWith('board:')).map((r) => r.split(':')[1]);
    assert.equal(board[0], 'q1', 'the running 2238 card comes first');
    assert.equal(board[1], 'm2', 'then the urgent one waiting');
    assert.equal(await page.locator('[data-result="m2"] [data-risk="late"]').count(), 1, 'Late chip on the result row');
    assert.match(await text(page, '[data-result-group="board"] [data-more-hint]'), /^and \d+ more for job 2238 — add a person or machine after the number to narrow it down, e\.g\. “2238 cmm”$/);
    await shot(page, 'review-n1-search-2238');
    // The hint works: a machine after the number narrows it to that machine.
    await page.fill('input[name="quickSearch"]', '2238 cmm');
    await page.waitForFunction(() => !document.querySelector('[data-result-group="board"] [data-more-hint]'));
    const cmm = (await results(page)).filter((r) => r.startsWith('board:')).map((r) => r.split(':')[1]);
    assert.equal(cmm[0], 'm2');
    assert.ok(cmm.every((id) => id === 'm2' || id.startsWith('b-CMM-')), cmm.join());
  },
  'T1: on a 1024 px tablet the search results stay on screen': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' }, { width: 1024, height: 768 });
    await page.fill('input[name="quickSearch"]', '3071');
    await page.waitForSelector('[data-search-results]');
    const r = await page.$eval('[data-search-results]', (e) => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right }; });
    assert.ok(r.left >= 15 && r.right <= 1024 - 15, JSON.stringify(r));
    await shot(page, 'review-n1-search-1024');
    // Wide screens: lined up with the box (admin: its right edge; team: its left edge).
    const wide = await open({ role: 'admin' });
    await wide.fill('input[name="quickSearch"]', '3071');
    await wide.waitForSelector('[data-search-results]');
    const edges = (p) => p.evaluate(() => [document.querySelector('[data-quick-search]').getBoundingClientRect(), document.querySelector('[data-search-results]').getBoundingClientRect()].map((b) => [b.left, b.right]));
    const [abox, apanel] = await edges(wide);
    // Redesign: the admin's search box sits on the right of the header, so its results line up with its right edge.
    assert.ok(Math.abs(abox[1] - apanel[1]) < 1, `${abox} ${apanel}`);
    const teamWide = await open({ role: 'team' });
    await teamWide.fill('input[name="quickSearch"]', '3071');
    await teamWide.waitForSelector('[data-search-results]');
    const [tbox, tpanel] = await edges(teamWide);
    // Redesign: the team header's search box sits on the left, by the title, so its results line up with its left edge.
    assert.ok(Math.abs(tbox[0] - tpanel[0]) < 1, `${tbox} ${tpanel}`);
  },
  'L2: "Mark down…" sits in each column header; the Calendar View has a link to the down time panel': async ({ open, assert }) => {
    const page = await open({ role: 'admin', seed: 'busy' });
    await openCol(page, 'CMM'); // Redesign: in the column header's "⋯" menu
    assert.equal(await page.locator('[data-col="CMM"] .col-head [data-mark-down="CMM"]').count(), 1, 'in the header, next to the hours');
    const y = await page.$eval('[data-mark-down="CMM"]', (e) => e.getBoundingClientRect().top);
    assert.ok(y < 300, `near the top of the board (${y})`);
    await page.click('[data-mark-down="CMM"]');
    await page.waitForSelector('[data-down-form]');
    assert.equal(await page.inputValue('select[name="downMachine"]'), 'CMM');
    // Pass 2: the down time panel moved out of the page bottom into the "Lab hours & down time" drawer, which "Mark down…"
    // opens on the form (with the focus on its Machine box). Closed, it is gone from the page; the link opens it again
    // with Machine down time in view.
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.name), 'downMachine');
    await closeLabSetup(page);
    assert.equal(await page.locator('[data-downtime]').count(), 0, 'not on the Calendar View page itself');
    // Clarity round 1 (A6): opened from the board, closing the drawer goes back to the board; the Calendar keeps its link.
    await page.waitForSelector('[data-tab="board"][aria-pressed="true"]');
    await page.click('[data-tab="calendar"]');
    await page.click('[data-jump-down]');
    await page.waitForFunction(() => { const d = document.querySelector('[data-downtime]'); return d && d.getBoundingClientRect().top < innerHeight / 2; });
  },
  'L5 L7: Due date and Needed by explain themselves; the Requested by box looks like the date boxes': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-add]');
    await page.click('[data-pick-machine="CMM"]');
    assert.match(await text(page, '[data-dialog="add"] [data-due-hint]'), /should be done.*Overdue/);
    assert.match(await text(page, '[data-dialog="add"] [data-needed-hint]'), /requester needs the results.*At risk/);
    await page.click('[data-cancel]');
    await page.click('[data-task="m3"] [data-open-card]');
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await text(page, '[data-dialog="card"] [data-due-hint]'), /Overdue/);
    assert.match(await text(page, '[data-dialog="card"] [data-needed-hint]'), /At risk/);
    const [req, due] = await page.evaluate(() => ['input[name="requestedBy"]', 'input[name="neededBy"]'].map((s) => {
      const c = getComputedStyle(document.querySelector(`[data-dialog="card"] ${s}`));
      return `${c.minHeight} ${c.borderRadius} ${c.fontSize}`;
    }));
    assert.equal(req, due);
  },
  'L6: a link on this PC\'s own drive asks first; "Add anyway" adds it': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-task="q1"] [data-open-card]');
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', 'C:\\Users\\alex\\Desktop\\report.pdf');
    await page.click('[data-link-save]');
    await page.waitForSelector('[data-link-local-warn]');
    assert.match(await text(page, '[data-link-local-warn]'), /This is on this PC only/);
    assert.equal(await page.locator('[data-link]').count(), 0, 'not added yet');
    await page.click('[data-link-local-yes]');
    await page.waitForSelector('[data-link] >> text=report.pdf');
    // A shared-drive path is added straight away.
    await page.click('[data-link-new]');
    await page.fill('input[name="linkPath"]', 'S:\\Jobs\\2238\\CAD');
    await page.click('[data-link-save]');
    await page.waitForFunction(() => document.querySelectorAll('[data-link]').length === 2);
    assert.equal(await page.locator('[data-link-local-warn]').count(), 0);
  },
  'L8 L9: Stats week labels never overlap; the page says what + means': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', stats: '1' });
    await page.click('[data-tab="stats"]');
    for (const weeks of ['4', '12', '26']) {
      await page.selectOption('select[name="statsWeeks"]', weeks);
      const boxes = await page.$$eval('[data-chart="jobs"] [data-week-label]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
      for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] > boxes[i - 1][1] + 2, `${weeks} weeks: labels ${i - 1} and ${i} overlap`);
      assert.ok(boxes.length >= 3, `${weeks}: some labels`);
    }
    await shot(page, 'review-n1-stats-26');
    assert.match(await text(page, '[data-plus-means]'), /\+ = took longer than estimated/);
    assert.match(await text(page, '[data-stats-footnote]'), /\+ means the job took longer than estimated/);
  },
  'L10: at 8 of 8 parts the card says all parts are done and offers Mark complete': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await write(page, 'tasks/q1', { partsDone: 8 });
    await page.waitForSelector('[data-task="q1"] [data-all-parts-done]', { timeout: 10000 });
    assert.match(await text(page, '[data-task="q1"] [data-all-parts-done]'), /^All 8 parts done — Mark complete$/);
    assert.match(await page.getAttribute('[data-col="Atos Q"] [data-hours]', 'title'), /parts done/);
    await page.click('[data-task="q1"] [data-all-done-complete]');
    await page.waitForSelector('[data-task="q1"]', { state: 'detached' });
    assert.equal((await doc(page, 'tasks/q1')).status, 'done');
    // My tasks: the nudge points at the Mark complete button below it.
    const team = await open({ role: 'team' });
    await write(team, 'tasks/m1', { assignee: 'alex', partsDone: 2 });
    await team.waitForSelector('[data-my="m1"] [data-all-parts-done]', { timeout: 10000 });
    assert.match(await text(team, '[data-my="m1"] [data-all-parts-done]'), /All 2 parts done — mark it complete/);
    assert.match(await team.getAttribute('[data-my="m1"] [data-left]', 'title'), /parts done/);
  },
  'T2 T5 T6 T7 T12: the TV names Late jobs, counts them under +N more, says Finish unknown for a down machine, shows planned down time; bigger text': async ({ open, shot, assert }) => {
    const page = await open({ role: 'tv', seed: 'busy' });
    await write(page, 'tasks/b-AtosQ-17', { neededBy: '2026-12-01' }); // far down the Atos Q line: hidden under "+N more"
    await write(page, 'tasks/q4', { neededBy: '2026-11-30' });
    await write(page, 'tasks/q1', { partsDone: 3 });
    await downScenario(page);
    await page.waitForSelector('[data-col="CMM"][data-machine-down]', { timeout: 10000 });
    await page.waitForSelector('[data-late-jobs]', { timeout: 10000 });
    // Clarity round 1 (B6): shorter, on its own larger line (was "2 jobs Late for Needed by: 4410 · Clip (Atos Q, 3rd in line), …").
    assert.equal(await text(page, '[data-late-jobs]'), 'Late');
    assert.match(await text(page, '[data-late-where]'), /^: 4410 Clip — Atos Q, 3rd · 2894 Bracket — Atos Q, 21st$/);
    assert.ok(await page.$eval('[data-tv-late]', (e) => parseFloat(getComputedStyle(e).fontSize)) >= 30, 'the late line is larger than the sub line');
    // Clarity round 2 (C2B7): the hidden late job is named too (was "… · 1 late").
    assert.match(await text(page, '[data-col="Atos Q"] [data-more]'), /^\+\d+ more · .* · 1 late: 2894 Bracket$/);
    // CMM: down with no back time.
    assert.equal(await text(page, '[data-col="CMM"] [data-hours]'), 'Finish unknown');
    assert.match(await text(page, '[data-col="CMM"] [data-booked-until]'), /^\d+(\.\d)? h of work waiting for it$/);
    // Atos C: planned down time tomorrow.
    assert.match(await text(page, '[data-col="Atos C"] [data-planned-down="dp1"]'), /^Planned down — Maintenance, Thu 3 Dec, 1:00 pm to 4:00 pm$/);
    // The running card: the job name on one line, the time on its own line; parts done big.
    const lines = await page.$eval('[data-card="q1"] [data-tv-title]', (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
    assert.equal(lines, 1, 'job name on one line');
    // Clarity round 1 (B1): one number from the real rate, 3 parts in 2 h 12 min, 5 to go (was "Over by 1 h 48 min · 15 min left").
    // Clarity round 2 (C2A1): 2 h 12 min on a 24 min estimate is past 1.5x, so the time is amber and, as the words come
    // from the rate and don't say "over by", " · over its estimate" follows them (was '~3 h 40 min left' and an Over chip).
    assert.equal(await text(page, '[data-card="q1"] [data-left]'), '~3 h 40 min left · over its estimate');
    assert.equal(await text(page, '[data-card="q1"] .tv-progress-num'), '3/8');
    // At 1920 x 1080 the small lines are at least 34 px (24 px on a 1366 TV).
    for (const sel of ['[data-col="Atos Q"] [data-booked-until]', '[data-col="Atos Q"] [data-more]', '[data-card="q1"] .tv-progress-num']) {
      const px = await page.$eval(sel, (e) => parseFloat(getComputedStyle(e).fontSize));
      assert.ok(px >= 34, `${sel}: ${px}px`);
    }
    await shot(page, 'review-n1-tv');
  },
  'T4 T6 T7: My tasks says when my machine is down; the whole board shows Finish unknown and planned down time': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', who: 'sam' });
    await downScenario(page);
    // Redesign: said once, in the header of the section of My tasks that holds the job.
    const section = '[data-my-section]:has([data-my="m3"])';
    await page.waitForSelector(`${section} [data-my-down]`, { timeout: 10000 });
    assert.equal(await text(page, `${section} [data-my-down]`), 'CMM down — Breakdown, back time not known');
    await wholeBoard(page);
    assert.match(await text(page, '[data-board] [data-col="CMM"] [data-hours]'), /^Finish unknown · .* of work$/);
    assert.match(await text(page, '[data-board] [data-col="Atos C"] [data-down-ahead="Atos C"]'), /^Planned down — Maintenance, Thu 3 Dec/);
    await shot(page, 'review-n1-team-down');
    // Jordan's Atos C work runs past tomorrow 1 pm: his card says the planned down time comes first.
    const jordan = await open({ role: 'team', who: 'jordan', seed: 'busy' });
    await downScenario(jordan);
    await jordan.waitForSelector('[data-my-down-planned]', { timeout: 10000 });
    assert.match(await text(jordan, '[data-my-down-planned]'), /^Atos C: Planned down — Maintenance, Thu 3 Dec.*before this job is expected to finish$/);
  },
  'T9: At risk blocks are outlined in amber, Late in red, and "Yours" keeps its own blue bar': async ({ open, assert }) => {
    const page = await open({ role: 'team', who: 'sam' });
    await write(page, 'tasks/m3', { neededBy: '2026-12-01' });
    await write(page, 'tasks/m4', { neededBy: '2026-12-02', assignee: 'sam', estimateOverrideMin: 900 });
    await page.click('[data-calendar-view]');
    await page.waitForSelector('[data-block="m3"][data-risk="late"]', { timeout: 10000 });
    await page.waitForSelector('[data-block="m4"][data-risk="risk"]', { timeout: 10000 });
    const look = (id) => page.$eval(`[data-block="${id}"]`, (e) => ({ outline: getComputedStyle(e).outlineColor, style: getComputedStyle(e).outlineStyle, bar: getComputedStyle(e, '::before').backgroundColor }));
    const late = await look('m3');
    const risk = await look('m4');
    assert.equal(late.outline, 'rgb(180, 35, 24)');
    assert.equal(risk.outline, 'rgb(224, 160, 48)', 'amber, not the red of "No estimate"');
    assert.equal(risk.style, 'solid');
    assert.equal(late.bar, 'rgb(31, 95, 209)', 'Yours: blue bar');
    assert.equal(risk.bar, 'rgb(31, 95, 209)');
  },
  // Redesign: a waiting job's Mark complete… is in its card panel (the My tasks row opens it); it is still smaller and asks first.
  'T10: a waiting machine card has a smaller Mark complete that asks first, naming the job; running work and Task List items stay one tap': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team' });
    const h = (sel) => page.$eval(sel, (e) => e.getBoundingClientRect().height);
    const running = await h('[data-my="q1"] [data-complete]');
    assert.equal(await page.locator('[data-my="q1"] [data-complete-waiting], [data-my="l1"] [data-complete-waiting]').count(), 0);
    assert.equal(await page.locator('[data-my="q3"] [data-complete]').count(), 0, 'not on the waiting row');
    await page.click('[data-my="q3"] [data-open-details]');
    const btn = '[data-dialog="card"] [data-complete]';
    assert.ok(await h(btn) < running, 'smaller than on the running job');
    await page.click(btn);
    assert.equal(await text(page, '[data-dialog="card"] [data-complete-confirm] > span'), 'Mark 3071 · Housing (Atos Q · 2nd in line) complete? It hasn\'t been started.');
    const before = await doc(page, 'completions/alex');
    assert.ok(!(before && before.tasks && before.tasks.q3), 'nothing saved yet');
    await shot(page, 'review-n1-complete-confirm');
    await page.click('[data-dialog="card"] [data-complete-no]');
    await page.waitForSelector('[data-dialog="card"] [data-complete-confirm]', { state: 'detached' });
    await page.click(btn);
    await page.click('[data-dialog="card"] [data-complete-yes]');
    await page.waitForSelector('[data-dialog="card"] [data-detail-undo]');
    assert.ok((await doc(page, 'completions/alex')).tasks.q3);
    await page.click('[data-close-card]');
    await page.waitForSelector('[data-my="q3"] >> text=Completed at');
    // In progress: one tap, as before.
    await page.click('[data-my="q1"] [data-complete]');
    await page.waitForSelector('[data-my="q1"] >> text=Completed at');
  },
  'T11: on a touch screen the small buttons are 48 px; a tap beside a narrow calendar block opens it': async ({ open, assert }) => {
    const page = await open({ role: 'team', seed: 'busy' }, { width: 1024, height: 768 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.waitForFunction(() => matchMedia('(pointer: coarse)').matches);
    await openMe(page); // Redesign: This PC… is in the "Alex ▾" menu
    for (const sel of ['[data-my="q1"] [data-parts-plus]', '[data-calendar-view]', '[data-me-menu]', '[data-open-pc]']) {
      const box = await page.$eval(sel, (e) => e.getBoundingClientRect().height);
      assert.ok(box >= 48, `${sel}: ${box}px`);
    }
    await page.keyboard.press('Escape');
    await page.click('[data-calendar-view]');
    await page.click('[data-cal-zoom="weeks"]');
    // Just left of the first block (the running job at the now line): empty lane, 8 px from the block.
    const b = await page.$$eval('[data-lane="Atos Q"] [data-block]', (els) => {
      const first = els.map((e) => ({ e, r: e.getBoundingClientRect() })).sort((p, q) => p.r.left - q.r.left)[0];
      return { x: first.r.left - 8, y: first.r.top + first.r.height / 2, id: first.e.dataset.block };
    });
    const hit = await page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return el && el.closest('[data-block]') ? 'block' : el && el.closest('[data-lane]') ? 'lane' : 'other'; }, b);
    assert.equal(hit, 'lane', 'the tap lands on the lane, not on a block');
    await page.mouse.click(b.x, b.y);
    await page.waitForSelector('[data-dialog="card"]');
    assert.match(await text(page, '[data-dialog="card"]'), /2238 · Gear/);
  },
};
