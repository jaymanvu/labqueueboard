// 1.17.0: job folders on M: — turning them on, making and renaming task folders, counting, and the jobs the lead decides on.
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
const until = async (fn, tries = 100) => { let e = null; for (let i = 0; i < tries; i += 1) { try { const v = await fn(); if (v) return v; } catch (x) { e = x; } await new Promise((r) => setTimeout(r, 100)); } throw e || new Error('never happened'); };
const doc = (page, p) => page.evaluate((x) => window.__fake.doc(x), p);
const write = (page, op, p, d) => page.evaluate(([a, b, c]) => window.__fake.write(a, b, c), [op, p, d]);
const list = (page) => page.evaluate(() => window.__fake.drive.list());
const put = (page, ...files) => page.evaluate((f) => f.forEach((x) => window.__fake.drive.put(x, 'file')), files);
const DEV = '2025 Jobs 2225 -/2238 - Gear Co - Gear/8 - Dimensionals/2. Development Dimensionals';
const tick = async (page) => { for (let i = 0; i < 14; i += 1) { await page.clock.runFor(5000); await new Promise((r) => setTimeout(r, 15)); } };
const review = async (page) => { await page.click('[data-folders-review]'); await page.waitForSelector('[data-folders-plan], [data-folders-on]'); };
const turnOn = async (page) => { await review(page); await page.click('[data-folders-turn-on]'); await page.waitForSelector('[data-folders-on]'); };
/** A task of job 2238 on Atos Q with an MR number, and its folder. */
const withFolder = async (page, more = {}) => {
  await write(page, 'set', 'tasks/mrt', { machine: 'Atos Q', jobNumber: '2238', parts: 8, reason: 'First article', reasonOther: null, assignee: null, urgent: false, status: 'in_progress', rank: 0.5, mr: 'MR-000001',
    estimateOverrideMin: null, excludeFromHistory: false, statusLog: [{ status: 'waiting', at: '2026-12-01T10:00:00', by: 'lead' }, { status: 'in_progress', at: '2026-12-02T09:00:00', by: 'lead' }], createdAt: '2026-12-01T10:00:00', createdBy: 'lead', doneAt: null, doneBy: null, ...more });
  await write(page, 'set', 'settings/jobFolders', { on: true, issues: [] });
  return until(async () => { await tick(page); return ((await doc(page, 'tasks/mrt')).folder || {}).path; }, 20);
};

export const tests = {
  'Turning it on shows every folder first, makes them, and leaves the jobs it is not sure about to the lead': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', drive: 1 });
    const before = await list(page);
    assert.match(await text(page, '[data-folders-note]'), /Job folders are ready to turn on/);
    await review(page);
    const plan = await text(page, '[data-folders-plan]');
    assert.match(plan, /2238 - Gear Co - Gear\\8 - Dimensionals\\2\. Development Dimensionals\s*20261202 - MSC-\d{6} \(Tool change\), with Counted STLs in it/);
    assert.match(await text(page, '[data-dialog="job-folders"]'), /can’t delete, move or change files/);
    assert.deepEqual(await list(page), before, 'only looked');
    await shot(page, 'folders-plan');
    await page.click('[data-folders-turn-on]');
    const row = await until(async () => { await tick(page); return (await page.locator('[data-folder-issue]').count()) && page.locator('[data-folder-issue]').first(); }, 20);
    assert.match(await row.textContent(), /No folder in the year folders starts with this number/);
    await shot(page, 'folders-on');
    const now = await list(page);
    assert.ok(before.every((p) => now.includes(p)), 'nothing went away');
    assert.ok(now.some((p) => p.startsWith(`${DEV}/20261202 - MSC-`) && p.endsWith('/Counted STLs')));
    assert.ok(!now.some((p) => p.startsWith('2238 Vari-Roll/')), 'the loose folder is not a job folder');
    // Its folder is chosen once and kept with the job; the older job is shown what will be made first.
    const jn = await row.getAttribute('data-folder-issue');
    await page.evaluate((j) => { window.__fake.drive.put(`2015 Jobs 1605 -/Old ${j}/Dimensional reports`); window.__fake.drive.pick(`2015 Jobs 1605 -/Old ${j}`); }, jn);
    await page.click(`[data-folder-issue="${jn}"] [data-choose-folder]`);
    await page.waitForSelector(`[data-folder-issue="${jn}"] [data-allow-folders]`);
    assert.match(await text(page, `[data-folder-issue="${jn}"]`), /these would be made:.*8 - Dimensionals.*Already there, and left alone: Dimensional reports/);
    assert.ok(!(await list(page)).some((p) => p.startsWith(`2015 Jobs 1605 -/Old ${jn}/8`)));
    await shot(page, 'folders-older');
    await page.click(`[data-folder-issue="${jn}"] [data-allow-folders]`);
    await until(async () => (await list(page)).some((p) => p.startsWith(`2015 Jobs 1605 -/Old ${jn}/8 - Dimensionals/2. Development Dimensionals/2026`)));
    assert.equal((await doc(page, `jobs/${jn}`)).folder, `2015 Jobs 1605 -/Old ${jn}`);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-dialog="job-folders"]').count(), 0);
  },
  'The files count by themselves; a number set by hand stays until the folder’s count is taken again': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', drive: 1 });
    const at = await withFolder(page);
    assert.equal(at, `${DEV}/20261201 - MR-000001 (First article)`);
    await put(page, ...[1, 2, 3].map((n) => `${at}/Counted STLs/p${n}.stl`), `${at}/Counted STLs/notes.txt`);
    await tick(page);
    assert.equal((await doc(page, 'tasks/mrt')).partsDone, 3);
    await page.click('[data-task="mrt"] [data-open-card], [data-task="mrt"]');
    await page.waitForSelector('[data-folder-row]');
    assert.match(await text(page, '[data-folder-row]'), /First article.*Open folder.*20261201 - MR-000001 \(First article\).*3 of 8 STLs in the folder/);
    await shot(page, 'folders-card');
    await write(page, 'update', 'tasks/mrt', { partsDone: 5 });
    await put(page, `${at}/Counted STLs/p4.stl`);
    await tick(page);
    assert.equal((await doc(page, 'tasks/mrt')).partsDone, 5, 'set by hand');
    await until(async () => /4 of 8 STLs in the folder · done was set by hand/.test(await text(page, '[data-folder-count]')));
    await page.click('[data-count-folder]');
    await until(async () => (await doc(page, 'tasks/mrt')).partsDone === 4);
    await put(page, ...[5, 6, 7, 8, 9].map((n) => `${at}/Counted STLs/p${n}.stl`));
    await tick(page);
    const t = await doc(page, 'tasks/mrt');
    assert.deepEqual([t.partsDone, t.status], [8, 'in_progress'], 'full, but a person finishes it');
    await page.click('[data-open-folder]');
    assert.deepEqual((await page.evaluate(() => window.__fake.links.calls)).at(-1), ['folder', at]);
  },
  'Folder Reason: an edit renames the brackets, and a rename in Explorer shows on the card': async ({ open, assert }) => {
    const page = await open({ role: 'admin', drive: 1 });
    const at = await withFolder(page);
    await put(page, `${at}/Counted STLs/a.stl`);
    await page.click('[data-task="mrt"] [data-open-card], [data-task="mrt"]');
    await page.click('[data-edit-folder-reason]');
    await page.fill('input[name="folderReason"]', 'Gate: trial 2');
    assert.match(await text(page, '[data-folder-row]'), /\(Gate- trial 2\)/);
    await page.click('[data-save-folder-reason]');
    const next = `${DEV}/20261201 - MR-000001 (Gate- trial 2)`;
    await until(async () => { await tick(page); return (await list(page)).includes(`${next}/Counted STLs/a.stl`); }, 20);
    assert.ok(!(await list(page)).includes(at));
    assert.equal((await doc(page, 'tasks/mrt')).reason, 'First article', 'the task’s own reason stays');
    await page.evaluate(([a, b]) => window.__fake.drive.rename(a, b), [next, `${DEV}/20261201 - MR-000001 (Named by hand)`]);
    await until(async () => { await tick(page); return (await text(page, '[data-folder-reason]')) === 'Named by hand'; }, 20);
    assert.equal((await list(page)).filter((p) => /MR-000001[^/]*$/.test(p)).length, 1, 'no second folder');
  },
  'CMM: what counts as one measurement is set for the job; setups each make their own files': async ({ open, shot, assert }) => {
    const page = await open({ role: 'admin', drive: 1 });
    const at = await withFolder(page, { machine: 'CMM', parts: 2, setups: [{ id: 'a', name: 'Top', minPerPart: 5, setupMin: 0 }, { id: 'b', name: 'Side', minPerPart: 5, setupMin: 0 }], setupsDone: 0 });
    await page.click('[data-me-menu]'); await page.click('[data-tab="jobs"]');
    await page.click('[aria-label="Edit job 2238"]');
    await page.fill('input[name="cmmCount"]', 'one of each');
    assert.match(await text(page, '[data-dialog="job"] .form-error'), /write file types/);
    await page.fill('input[name="cmmCount"]', '1 PDF + 1 .xls + 1 .igs');
    await shot(page, 'folders-job');
    await page.click('[data-save-job]');
    await until(async () => (await doc(page, 'jobs/2238')).cmmCount);
    const files = (n) => ['pdf', 'xls', 'igs'].map((x) => `${at}/Counted CMM/${n}.${x}`);
    await put(page, ...files(1), `${at}/Counted CMM/2.pdf`, `${at}/Counted CMM/2.xls`);
    await tick(page);
    assert.equal((await doc(page, 'tasks/mrt')).setupsDone, 0);
    assert.equal((await doc(page, 'tasks/mrt')).counted.units, 1);
    await put(page, `${at}/Counted CMM/2.igs`);
    await tick(page);
    assert.equal((await doc(page, 'tasks/mrt')).setupsDone, 1, 'two parts measured = one of two setups');
  },
  'A technician’s PC keeps the folders too, without the lead’s questions; a typed tag number names the folder': async ({ open, assert }) => {
    const page = await open({ role: 'team', drive: 1 });
    assert.equal(await page.locator('[data-folders-note]').count(), 0);
    await withFolder(page);
    const lead = await open({ role: 'admin', drive: 1 });
    await write(lead, 'set', 'settings/jobFolders', { on: true, issues: [] });
    await lead.click('[data-add]');
    await lead.fill('[data-dialog="add"] input[name="job"]', '2238');
    await lead.fill('[data-dialog="add"] input[name="tagNo"]', 'nope');
    await lead.fill('[data-dialog="add"] input[name="qty"]', '4');
    await lead.click('[data-submit]');
    assert.match(await text(lead, '[data-dialog="add"]'), /That is not a tag number/);
    await lead.fill('[data-dialog="add"] input[name="tagNo"]', 'prd 12');
    await lead.click('[data-dialog="add"] [data-pick-machine="Atos Q"]');
    await lead.selectOption('[data-dialog="add"] select[name="reason"]', 'Tool change');
    await lead.click('[data-submit]');
    await until(async () => { await tick(lead); return (await list(lead)).some((p) => p.endsWith('/1. In-process Measurements/20261202 - PRD-000012 (Tool change)/Counted STLs')); }, 20);
  },
  'Off, away from the drive, or on a PC without it: no folder rows and no change': async ({ open, assert }) => {
    const page = await open({ role: 'admin' });
    assert.equal(await page.locator('[data-folders-note]').count(), 0);
    await page.click('[data-me-menu]'); await page.click('[data-open-job-folders]');
    await page.waitForSelector('[data-folders-away]');
    assert.ok(await page.isDisabled('[data-folders-turn-on]'));
    const on = await open({ role: 'admin', drive: 1 });
    await turnOn(on);
    await on.evaluate(() => { window.__fake.drive.state.away = true; });
    const n = (await list(on)).length;
    await tick(on);
    assert.equal((await list(on)).length, n);
  },
};

