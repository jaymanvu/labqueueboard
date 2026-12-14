import { details, me } from './menus.mjs';
const est = (page, id) => page.locator(`[data-task="${id}"] [data-est]`).textContent().then((s) => s.trim());

export const tests = {
  'job library: history figures and the Entered / History switch': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await est(page, 'm2'), '1 h 8 min');
    await me(page, '[data-tab="jobs"]');
    const cmm2238 = page.locator('[data-job="2238"] [data-group="cmm"]');
    // n2 L4: measured against each task's own estimate, as on the Stats page (was "+18% vs entered").
    assert.equal((await cmm2238.locator('[data-hist]').textContent()).trim(), '+18% vs their estimates · 4 tasks');
    assert.equal(await cmm2238.locator('[data-from="history"]').isDisabled(), false);
    const cmm3071 = page.locator('[data-job="3071"] [data-group="cmm"]');
    assert.equal((await cmm3071.locator('[data-hist]').textContent()).trim(), '0 of 3 tasks');
    assert.equal(await cmm3071.locator('[data-from="history"]').isDisabled(), true);
    await cmm2238.locator('[data-from="history"]').click();
    assert.equal(await cmm2238.locator('[data-from="history"]').getAttribute('aria-pressed'), 'true');
    await shot(page, 'admin-jobs');
    await page.click('[data-tab="board"]');
    assert.equal(await est(page, 'm2'), '1 h 20 min');
  },
  'history: filters, Don\'t count and the fallback to Entered': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-group="cmm"] [data-from="history"]');
    await page.click('[data-tab="history"]');
    await page.fill('input[name="hJob"]', '2238');
    await page.selectOption('select[name="hMachine"]', 'CMM');
    assert.equal(await page.locator('tr[data-hrow]').count(), 4);
    await shot(page, 'admin-history');
    await page.click('tr[data-hrow="h04"] [data-count]');
    await page.click('tr[data-hrow="h08"] [data-count]');
    assert.match(await page.textContent('tr[data-hrow="h04"]'), /Left out of estimates/); // n4 L4: was "Not counted"
    await page.click('[data-tab="board"]');
    assert.equal(await est(page, 'm2'), '1 h 8 min');
  },
  'history: Export CSV saves a dated file': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.click('[data-tab="history"]');
    await page.click('[data-export]');
    const saved = await page.evaluate(() => window.__fake.downloads.map((d) => ({ filename: d.defaultName, head: String(d.data).split('\r\n')[0] })));
    assert.deepEqual(saved, [{ filename: 'queue-history-2026-12-02.csv', head: 'Finished date,Finished time,Title,Added on date,Added on time,Started date,Started time,Due,Needed by,Requested by,Job,Part,Machine,Parts,Reason,Done by,Estimated min,Actual min,Counted' }]); // n3 L2: local date and time columns
  },
  'edit a job: own Atos C time and parts per shot': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await est(page, 'c3'), '12 min');
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-edit-job]');
    await page.waitForSelector('[data-dialog="job"]');
    assert.equal(await page.locator('[data-dialog="job"] input[name="atosCTpp"]').count(), 0);
    await page.click('[data-atosc-toggle]');
    await page.fill('[data-dialog="job"] input[name="atosCTpp"]', '4');
    await page.fill('[data-dialog="job"] input[name="partsPerShot"]', '3');
    await shot(page, 'admin-job-edit');
    await page.click('[data-save-job]');
    await page.waitForSelector('[data-dialog="job"]', { state: 'detached' });
    await page.click('[data-tab="board"]');
    assert.equal(await est(page, 'c3'), '16 min');
    assert.equal(await est(page, 'q1'), '24 min');
    await page.click('[data-add]');
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '2');
    await page.click('[data-unit="shots"]');
    assert.equal((await page.textContent('[data-parts-line]')).trim(), '= 6 parts');
  },
  'people: add by name, and removing someone with open work asks where it goes': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="people"]');
    await page.fill('input[name="personName"]', 'Kim');
    await page.click('[data-add-person]');
    await page.waitForSelector('[data-person] >> text=Kim');
    await page.click('[data-person="sam"] [data-remove-person]');
    await page.waitForSelector('[data-remove-confirm]');
    await page.selectOption('[data-remove-confirm] select[data-reassign]', 'jordan');
    await page.click('[data-confirm-remove]');
    await page.waitForFunction(() => !document.querySelector('[data-person="sam"]'));
    await shot(page, 'admin-people');
    assert.equal((await page.evaluate(() => window.__fake.doc('tasks/m3'))).assignee, 'jordan');
    await page.click('[data-tab="board"]');
    await details(page, 'q4'); // Redesign: the Assigned drop-down is in the card panel
    const opts = await page.$$eval('[data-dialog="card"] select[data-assign] option', (o) => o.map((x) => x.textContent.trim()));
    assert.ok(opts.includes('Kim'));
    assert.ok(!opts.includes('Sam'));
  },
  'reasons: add, move up, remove; Other stays last': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="people"]');
    await page.fill('input[name="newReason"]', 'Gauge R&R');
    await page.click('[data-add-reason]');
    await page.click('[data-reason="Gauge R&R"] [data-reason-up]');
    const names = await page.$$eval('[data-reason]', (els) => els.map((e) => e.dataset.reason));
    assert.deepEqual(names.slice(-2), ['Gauge R&R', 'Re-check']);
    await page.click('[data-reason="Gauge R&R"] [data-reason-remove]');
    assert.equal(await page.locator('[data-reason="Gauge R&R"]').count(), 0);
    assert.equal(await page.locator('[data-reason-other] [data-reason-remove]').count(), 0);
    const list = await page.evaluate(() => window.__fake.doc('settings/reasons'));
    assert.deepEqual(list.list, ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check']);
  },
};
