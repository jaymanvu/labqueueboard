const waitingIds = (page, machine) => page.$$eval(`[data-col="${machine}"] article[data-task][data-status="waiting"]`, (els) => els.map((e) => e.dataset.task));
const taskCount = (page) => page.evaluate(() => window.__fake.count('tasks'));
async function openAdd(page) {
  await page.click('[data-add]');
  await page.waitForSelector('[data-dialog="add"]');
}

export const tests = {
  'add a CMM task for a known job': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await shot(page, 'admin-board');
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '8');
    assert.equal((await page.textContent('[data-est-text]')).trim(), '1 h 56 min');
    assert.equal((await page.textContent('[data-est-math]')).trim(), '20 min setup + 8 parts × 12 min');
    await shot(page, 'admin-add-known');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const last = page.locator('[data-col="CMM"] article[data-task][data-status="waiting"]').last();
    assert.match(await last.textContent(), /2238 · Gear[\s\S]*8 parts/);
  },
  'job without a CMM time asks only for that time': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '4410');
    assert.equal(await page.locator('[data-new-job]').count(), 0);
    assert.equal(await page.locator('[data-missing] input').count(), 2);
    await page.fill('input[name="qty"]', '4');
    // Add stays clickable and says what is missing (it used to be greyed out with no message).
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /minutes per part/);
    assert.equal(await page.locator('[data-dialog="add"]').count(), 1);
    await page.fill('[data-missing] input[name="tpp"]', '6');
    await shot(page, 'admin-add-missing');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const job = await page.evaluate(() => window.__fake.doc('jobs/4410'));
    assert.deepEqual(job.cmm, { minPerPart: 6 });
  },
  'a new job needs part name and cavities; blank setup is saved as none': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="CMM"]');
    await page.fill('input[name="job"]', '2240');
    await page.fill('input[name="qty"]', '4');
    await page.fill('[data-new-job] input[name="tpp"]', '10');
    assert.equal(await page.getAttribute('[data-new-job] input[name="partName"]', 'placeholder'), 'required');
    assert.equal(await page.getAttribute('[data-new-job] input[name="cavities"]', 'placeholder'), 'required');
    // Add is never greyed out: a click names the first missing field.
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /part name/);
    await page.fill('[data-new-job] input[name="partName"]', 'Cover');
    await page.click('[data-submit]');
    assert.match(await page.textContent('[data-form-error]'), /cavities/);
    assert.equal(await page.evaluate(() => window.__fake.doc('jobs/2240')), null, 'nothing saved yet');
    await page.fill('[data-new-job] input[name="cavities"]', '2');
    assert.equal(await page.isDisabled('[data-submit]'), false);
    await shot(page, 'admin-add-new');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const job = await page.evaluate(() => window.__fake.doc('jobs/2240'));
    assert.equal(job.partName, 'Cover');
    assert.equal(job.partsPerShot, 2);
    assert.deepEqual(job.cmm, { minPerPart: 10 });
  },
  'bad quantities block Add with a message': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    const before = await taskCount(page);
    await openAdd(page);
    await page.fill('input[name="job"]', '2238');
    for (const bad of ['0', '', '2.5']) {
      await page.fill('input[name="qty"]', bad);
      assert.match(await page.textContent('[data-form-error]'), /whole number/);
      await page.click('[data-submit]');
      assert.equal(await page.locator('[data-dialog="add"]').count(), 1, `still open for "${bad}"`);
    }
    assert.equal(await taskCount(page), before);
  },
  'shots convert to parts and an override sets the card estimate': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await openAdd(page);
    await page.click('[data-pick-machine="Atos Q"]');
    await page.fill('input[name="job"]', '2238');
    await page.fill('input[name="qty"]', '3');
    await page.click('[data-unit="shots"]');
    assert.equal((await page.textContent('[data-parts-line]')).trim(), '= 12 parts');
    await page.fill('input[name="override"]', '90');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-dialog="add"]', { state: 'detached' });
    const last = page.locator('[data-col="Atos Q"] article[data-task][data-status="waiting"]').last();
    assert.equal((await last.locator('[data-est]').textContent()).trim(), '1 h 30 min');
    const job = await page.evaluate(() => window.__fake.doc('jobs/2238'));
    assert.deepEqual(job.atos, { minPerPart: 3 });
  },
  'urgent, move buttons and drag reorder the queue': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    await page.click('[data-task="q3"] [data-down]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q4', 'q3']);
    await page.click('[data-task="q3"] [data-up]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    await page.dragAndDrop('[data-task="q4"] .card-title', '[data-task="q3"] .card-title');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q4', 'q3']);
    await page.click('[data-task="q3"] [data-urgent]');
    assert.deepEqual(await waitingIds(page, 'Atos Q'), ['q2', 'q3', 'q4']);
    assert.equal(await page.getAttribute('[data-task="q3"] [data-urgent]', 'aria-pressed'), 'true');
  },
  'Done moves a card to Done today and Reopen brings it back': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.selectOption('[data-task="m3"] select[data-status]', 'done');
    assert.equal(await page.locator('[data-col="CMM"] article[data-task="m3"]').count(), 0);
    assert.match(await page.textContent('[data-col="CMM"] [data-done]'), /2894 · Bracket/);
    await page.click('[data-col="CMM"] [data-done-task="m3"] [data-reopen]');
    assert.equal(await page.locator('[data-col="CMM"] article[data-task="m3"]').count(), 1);
  },
  'assign and delete with an in-page confirmation': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    await page.selectOption('[data-task="q4"] select[data-assign]', 'sam');
    assert.equal((await page.evaluate(() => window.__fake.doc('tasks/q4'))).assignee, 'sam');
    await page.click('[data-task="q4"] [data-delete]');
    assert.equal(await page.locator('[data-task="q4"]').count(), 1);
    await page.click('[data-task="q4"] [data-confirm-delete]');
    assert.equal(await page.locator('[data-task="q4"]').count(), 0);
  },
  'phone width stacks columns with no sideways scroll': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' }, { width: 390, height: 844 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
    await shot(page, 'admin-phone');
  },
};
