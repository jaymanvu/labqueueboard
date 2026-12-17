// Admin → Stats: totals, charts (inline SVG with a description), tables, range and machine choice, CSV export.
export const tests = {
  'admin: Stats tab shows totals, charts and tables; range and machine can be changed; CSV export': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', stats: '1' });
    await page.click('[data-tab="stats"]');
    await page.waitForSelector('[data-stats]');
    assert.equal(await page.inputValue('select[name="statsWeeks"]'), '12');
    // Three charts, each an image with a description of its numbers.
    const charts = await page.$$eval('[data-chart] svg[role="img"]', (els) => els.map((e) => e.getAttribute('aria-label')));
    assert.equal(charts.length, 3);
    assert.match(charts[0], /^Bar chart of jobs completed per week, All machines\. 14 Sep: \d+;/);
    // 12 weeks in the week table, machines + All machines in the machine table.
    assert.equal(await page.locator('[data-stats-weeks] tbody tr').count(), 12);
    assert.deepEqual(await page.$$eval('[data-stats-machines] [data-stats-row]', (els) => els.map((e) => e.dataset.statsRow)), ['Atos Q', 'Atos C', 'CMM', 'All machines']);
    const jobs = Number(await page.textContent('[data-stat="jobs"] strong'));
    assert.ok(jobs > 20, `jobs completed: ${jobs}`);
    assert.match(await page.textContent('[data-stat="wait"] strong'), /^\d+(\.\d)? h$/);
    assert.match(await page.textContent('[data-stat="within"] strong'), /^\d+%$/);
    assert.match(await page.textContent('[data-stat="down"] strong'), /^6 h$/, 'only the CMM calibration is inside the last 12 weeks');
    assert.match(await page.textContent('[data-stats-footnote]'), /"Left out of estimates" in History \(\d+ in this period\).*left out of it, but they are still counted in jobs completed/s);
    assert.match(await page.textContent('[data-stats-tasklist]'), /Items completed\s*\d+/);
    await shot(page, 'stats-12-weeks');
    // Last 26 weeks: more weeks and the Atos C breakdown (28 h) comes in.
    await page.selectOption('select[name="statsWeeks"]', '26');
    await page.waitForFunction(() => document.querySelectorAll('[data-stats-weeks] tbody tr').length === 26);
    assert.match(await page.textContent('[data-stat="down"] strong'), /^34 h$/);
    const jobs26 = Number(await page.textContent('[data-stat="jobs"] strong'));
    assert.ok(jobs26 >= jobs);
    // One machine.
    await page.selectOption('select[name="statsMachine"]', 'CMM');
    await page.waitForSelector('[data-chart="jobs"] >> text=Jobs completed per week · CMM');
    assert.match(await page.textContent('[data-stat="down"] strong'), /^6 h$/);
    const cmmRow = await page.textContent('[data-stats-row="CMM"] td');
    assert.equal(await page.textContent('[data-stat="jobs"] strong'), cmmRow);
    // Last 4 weeks.
    await page.selectOption('select[name="statsWeeks"]', '4');
    await page.waitForFunction(() => document.querySelectorAll('[data-stats-weeks] tbody tr').length === 4);
    await shot(page, 'stats-cmm-4-weeks');
    // Export CSV goes through lab.saveFile.
    await page.click('[data-export-stats]');
    const dl = await page.evaluate(() => window.__fake.downloads.at(-1));
    assert.match(dl.defaultName, /^lab-stats-4-weeks-2026-12-02\.csv$/);
    assert.match(dl.data, /^Week starting,Week,Machine,Jobs completed/);
    assert.match(dl.data, /,CMM,/);
    assert.match(dl.data, /Task List/);
  },
  'Stats on a phone-width window: nothing spills sideways off the page': async ({ open, assert }) => {
    const page = await open({ role: 'admin', stats: '1' }, { width: 420, height: 900 });
    await page.click('[data-tab="stats"]');
    await page.waitForSelector('[data-stats]');
    const wide = await page.evaluate(() => [...document.querySelectorAll('[data-chart]')].some((c) => c.getBoundingClientRect().right > window.innerWidth + 1));
    assert.equal(wide, false);
  },
  'the team view has no Stats tab': async ({ open, assert }) => {
    const page = await open({ role: 'team' });
    assert.equal(await page.locator('[data-tab="stats"]').count(), 0);
  },
};
