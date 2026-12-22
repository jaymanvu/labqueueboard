// Older apps on newer data: each released version's own page (built from git) opens a data folder written by the
// current code (a fixture in test/fixtures/compat) and is used as the lead, a technician and the TV. It must show
// its work without a single page error — PCs are updated at different times, so for a while old and new apps share
// one data folder. Run before a release that adds a new kind of document or value (README, "Data format"):
//
//   node test/compat/old-apps.mjs 1.5.0 v1.0.0=1.0.0 v1.2.0=1.2.0 v1.3.0=1.3.0 v1.4.0=1.4.0
//
// The first argument is the fixture to open (usually the version being released); each rev=label is a release to
// check. It needs git history (not a CI shallow clone), so it is run by hand, not by npm test.
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'package.json'));
const { chromium } = require('playwright');
const [fixture, ...revs] = process.argv.slice(2);
if (!fixture || !revs.length) { console.error('usage: old-apps.mjs <fixture version> <rev=label>...'); process.exit(2); }

// The current fake window.lab (it can load any fixture with ?fixture=); older pages use a subset of it.
const fake = path.join(root, 'test/out/fake-old-apps.js');
mkdirSync(path.dirname(fake), { recursive: true });
await build({ entryPoints: [path.join(root, 'test/fakes/fakeLab.entry.js')], bundle: true, format: 'iife', outfile: fake, logLevel: 'silent' });

const browser = await chromium.launch();
let failed = 0;
for (const spec of revs) {
  const [rev, label] = spec.split('=');
  const dir = path.join(root, '.compat-src', `app-${label}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execSync(`git archive ${rev} src template scripts package.json | tar -x -C "${dir}"`, { cwd: root, shell: '/bin/bash' });
  if (!existsSync(path.join(dir, 'node_modules'))) symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  execSync('node scripts/build.mjs', { cwd: dir, stdio: 'ignore' });
  const url = pathToFileURL(path.join(dir, 'dist/index.html')).href;
  const problems = [];
  for (const [role, vp] of [['admin', { width: 1440, height: 900 }], ['team', { width: 1024, height: 768 }], ['tv', { width: 1920, height: 1080 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript({ path: fake });
    await page.clock.install({ time: new Date('2026-12-10T10:00:00') });
    await page.goto(`${url}?role=${role}&fixture=${fixture}`);
    await page.waitForSelector('[data-ready]');
    try {
      if (role === 'admin') {
        await page.fill('input[name="pin"]', '1234'); await page.click('[data-pin-submit]');
        await page.waitForSelector('[data-tab]', { timeout: 10000 });
        for (const tab of ['tasklist', 'calendar', 'history', 'stats', 'board']) {
          if (await page.locator(`[data-tab="${tab}"]`).count()) { await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(250); }
        }
        // The Tag photos window (1.7 on), every tag in To check: newer kinds of tag must not break it.
        if (await page.locator('[data-me-menu]').count()) {
          await page.click('[data-me-menu]');
          if (await page.locator('[data-open-tag-photos]').count()) {
            await page.click('[data-open-tag-photos]');
            for (const list of ['added', 'check']) {
              await page.click(`[data-tag-list="${list}"]`);
              for (const r of await page.locator('[data-tag-row]').all()) { await r.click(); await page.waitForTimeout(50); }
            }
          }
          await page.keyboard.press('Escape');
        }
        // Open every card on the board.
        for (const id of await page.$$eval('[data-task]', (els) => els.map((e) => e.dataset.task))) {
          const b = page.locator(`[data-task="${id}"] [data-open-card], [data-task="${id}"] .card-open`).first();
          // Older layouts put the button elsewhere: a card that can't be clicked this way is skipped, not a failure.
          if (await b.count()) { try { await b.click({ timeout: 2000 }); await page.waitForTimeout(100); await page.keyboard.press('Escape'); } catch { /* not clickable here */ } }
        }
      } else if (role === 'team') {
        if (await page.locator('[data-who-switch]').count()) { await page.click('[data-who-switch]'); await page.click('[data-who="alex"]'); }
        if (await page.locator('[data-team-view="board"]').count()) { await page.click('[data-team-view="board"]'); await page.waitForTimeout(250); }
        if (await page.locator('[data-calendar-view]').count()) { await page.click('[data-calendar-view]'); await page.waitForTimeout(250); }
      } else {
        await page.waitForTimeout(500);
      }
      const words = await page.textContent('body');
      if (!/Atos Q/.test(words)) problems.push(`${role}: the board isn't showing`);
    } catch (e) { problems.push(`${role}: ${e.message.split('\n')[0]}`); }
    for (const e of errors) problems.push(`${role}: page error: ${e}`);
    await ctx.close();
  }
  rmSync(dir, { recursive: true, force: true });
  if (problems.length) { failed += 1; console.log(`not ok - ${label} on ${fixture} data`); for (const p of problems) console.log(`  ${p}`); } else console.log(`ok - ${label} on ${fixture} data`);
}
await browser.close();
if (failed) process.exitCode = 1;
