import { me } from './menus.mjs';
// 1.6.0: jobs measured in several setups per machine (?setups=1: job 6100 with 3 CMM + 3 Atos setups, one request).
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
const all = (page) => page.evaluate(() => window.__fake.docs ? window.__fake.docs() : null);
async function until(fn, ok, tries = 60) {
  let v;
  for (let i = 0; i < tries; i++) { v = await fn(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  return v;
}

export const tests = {
  'Job library: "CMM: several setups…" lists named setups; the CMM time becomes their sum': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin' });
    await me(page, '[data-tab="jobs"]');
    await page.click('[data-job="2238"] [data-edit-job]');
    await page.click('[data-setups-on="cmm"]');
    await page.fill('input[name="cmmSetupName0"]', 'Datum A up');
    await page.fill('input[name="cmmSetupTpp0"]', '5');
    await page.fill('input[name="cmmSetupMin0"]', '20');
    await page.fill('input[name="cmmSetupName1"]', 'Flipped');
    await page.fill('input[name="cmmSetupTpp1"]', '4');
    await page.click('[data-setup-add="cmm"]');
    await page.fill('input[name="cmmSetupName2"]', 'Side bores');
    await page.fill('input[name="cmmSetupTpp2"]', '3');
    await shot(page, 'setups-job');
    await page.click('[data-save-job]');
    const job = await until(() => doc(page, 'jobs/2238'), (j) => j.setups && j.setups.cmm);
    assert.deepEqual(job.setups.cmm.map((x) => [x.name, x.minPerPart, x.setupMin]), [['Datum A up', 5, 20], ['Flipped', 4, 0], ['Side bores', 3, 0]]);
    assert.deepEqual(job.cmm, { minPerPart: 12, setupMin: 20 }, 'the CMM time is the sum, for versions before 1.6.0');
    await page.waitForSelector('[data-job="2238"] [data-job-setups="cmm"]');
    assert.match(await text(page, '[data-job="2238"] [data-job-setups="cmm"]'), /3 setups \(Datum A up, Flipped, Side bores\)/);
  },
  'Add task for a job with setups: all ticked, one linked card per machine; untick to measure only some': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', setups: '1' });
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '6100');
    await page.fill('input[name="qty"]', '4');
    await page.waitForSelector('[data-setups-pick]');
    assert.equal(await page.locator('[data-pick-machine]').count(), 0, 'machines are chosen in the setups picker');
    assert.equal(await page.locator('[data-pick-setup]:checked').count(), 6, 'all ticked to start');
    assert.equal(await text(page, '[data-submit]'), 'Add 2 cards');
    // Only Setup 2 on the CMM, nothing on the Atos.
    await page.click('[data-pick-all="atos"]');
    await page.click('[data-pick-setup="c1"]');
    await page.click('[data-pick-setup="c3"]');
    assert.equal(await text(page, '[data-submit]'), 'Add to CMM queue');
    assert.match(await text(page, '[data-card-est="cmm"]'), /CMM card · 1 of 3 setups ?31 min/);
    await shot(page, 'setups-add-one');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-added-toast]');
    const id = await page.$$eval('[data-col="CMM"] [data-task]', (els) => els.map((e) => e.dataset.task).find((x) => !/^(m\d|s\d)$/.test(x)));
    const t = await doc(page, `tasks/${id}`);
    assert.deepEqual([t.machine, t.setups.map((x) => x.name), t.requestId ?? null], ['CMM', ['Flipped'], null]);
    assert.match(await text(page, `[data-task="${id}"] .card-sub`), /4 parts · First article · Flipped/);
  },
  'the card shows its setups and its linked card; the counter counts setups and names the next one': async ({ open, shot, assert }) => {
    const page = await open({ role: 'team', setups: '1' }, { width: 1180, height: 820 });
    await page.click('[data-team-view="board"]');
    assert.match(await text(page, '[data-board] [data-task="s1"] .card-sub'), /3 setups · also CMM/);
    await page.click('[data-board] [data-task="s2"] [data-open-card]');
    assert.match(await text(page, '[data-setups-block] h3'), /Setups · 1 of 3 done/);
    assert.match(await text(page, '[data-setup-list] li.next'), /2\. Flipped/);
    assert.match(await text(page, '[data-next-setup]'), /Next: Flipped/);
    assert.match(await text(page, '[data-progress-edit="s2"] .progress-words'), /of 3 setups done/);
    await shot(page, 'setups-panel');
    await page.click('[data-progress-edit="s2"] [data-parts-plus]');
    assert.equal(await until(() => doc(page, 'tasks/s2').then((d) => d.setupsDone), (n) => n === 2), 2);
    await page.waitForFunction(() => /Next: Side bores/.test(document.querySelector('[data-next-setup]')?.textContent || ''));
    assert.match(await text(page, '[data-request]'), /Same request on 2 machines · 0 of 2 done: Atos Q \(Waiting\)/);
    await page.click('[data-open-sibling="s1"]');
    await page.waitForFunction(() => /6100 · Housing/.test(document.querySelector('#card-title')?.textContent || '') && /Atos Q/.test(document.querySelector('[data-dialog="card"]').textContent));
  },
  'Decide later: a job with setups waits in Unassigned, marked Atos or CMM, and only goes to that kind of machine': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', setups: '1' });
    await page.click('[data-add]');
    await page.fill('input[name="job"]', '6100');
    await page.fill('input[name="qty"]', '4');
    await page.click('[data-pick-later]');
    assert.equal(await page.inputValue('select[name="cmmMachine"]'), 'Unassigned');
    assert.equal(await page.inputValue('select[name="atosMachine"]'), 'Unassigned');
    assert.match(await text(page, '[data-card-est="cmm"]'), /CMM card, decide later/);
    await shot(page, 'setups-decide-later');
    await page.click('[data-submit]');
    await page.waitForSelector('[data-unassigned] [data-kind="cmm"]');
    assert.equal(await page.locator('[data-unassigned] [data-kind]').count(), 2);
    assert.match(await text(page, '[data-added-toast]'), /added to Unassigned/);
    await shot(page, 'setups-unassigned');
    const id = (k) => page.$eval(`[data-unassigned] [data-task]:has([data-kind="${k}"])`, (e) => e.dataset.task);
    const cmm = await id('cmm');
    const atos = await id('atos');
    // Its menu offers only its kind of machine.
    await page.click(`[data-task="${atos}"] [data-open-card]`);
    assert.deepEqual(await page.$$eval('[data-route-to]', (els) => els.map((e) => e.dataset.routeTo)), ['Atos Q', 'Atos C']);
    assert.match(await text(page, '[data-route-note]'), /Its setups are for the Atos/);
    await page.keyboard.press('Escape');
    // Dragged over an Atos column the CMM card doesn't land there; on the CMM it does.
    const drag = async (to, check) => {
      const r = await page.locator(`[data-task="${cmm}"] .r1`).boundingBox();
      const col = await page.locator(`[data-col="${to}"]`).boundingBox();
      await page.mouse.move(r.x + r.width - 6, r.y + 6); await page.mouse.down();
      await page.mouse.move(col.x + col.width / 2, col.y + 120, { steps: 8 });
      if (check) await check();
      await page.mouse.up(); await page.waitForTimeout(250);
    };
    await drag('Atos C', async () => assert.equal(await page.locator('[data-col].no-drop').count(), 2));
    assert.equal((await doc(page, `tasks/${cmm}`)).machine, 'Unassigned');
    await drag('CMM');
    const t = await until(() => doc(page, `tasks/${cmm}`), (d) => d.machine === 'CMM');
    assert.deepEqual([t.machine, t.setups.length], ['CMM', 3]);
    await page.waitForSelector(`[data-col="CMM"] [data-task="${cmm}"]`);
    assert.equal(await page.locator('.no-drop').count(), 0);
  },
};
