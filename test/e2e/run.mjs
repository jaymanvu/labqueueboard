// End-to-end checks: dist/index.html in headless Chromium with a fake window.claude.
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'test/out');
mkdirSync(out, { recursive: true });
const fakePath = path.join(out, 'fake.js');
await build({ entryPoints: [path.join(root, 'test/fakes/fakeLab.entry.js')], bundle: true, format: 'iife', outfile: fakePath, logLevel: 'silent' });
const pageUrl = pathToFileURL(path.join(root, 'dist/index.html')).href;

const only = process.argv.slice(2);
const specs = ['tv', 'admin-board', 'admin-tabs', 'team', 'backup', 'minors', 'cards', 'setup', 'dnd', 'panel', 'calendar', 'jobs', 'features', 'search', 'links', 'notify', 'stats', 'review-n1', 'review-n2', 'review-n3', 'review-n4', 'redesign2', 'clarity-c1', 'clarity-c2', 'mrtags', 'tagphotos', 'compat', 'ux1', 'ux2', 'unassigned', 'setups', 'dialogs', 'zoom', 'phone', 'week', 'itemlinks', 'personal', 'updates', 'other'].filter((s) => !only.length || only.includes(s));
const browser = await chromium.launch();
let failed = 0;
for (const name of specs) {
  let mod;
  try { mod = await import(`./${name}.mjs`); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND' && !only.length) continue; throw e; }
  for (const [title, fn] of Object.entries(mod.tests)) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
    const errors = [];
    let lastPage = null;
    const open = async (params = {}, viewport) => {
      const page = await context.newPage();
      lastPage = page;
      if (viewport) await page.setViewportSize(viewport);
      page.on('pageerror', (e) => errors.push(e.message));
      if (process.env.LQB_LOG) page.on('console', (m) => { if (m.text().startsWith('FAKE')) console.log('   ', m.text()); });
      await page.addInitScript({ path: fakePath });
      await page.clock.install({ time: new Date('2026-12-02T10:42:00') });
      const { who, ...query } = params;
      await page.goto(`${pageUrl}?${new URLSearchParams(query)}`);
      await page.waitForSelector('[data-ready]');
      const role = query.role || 'admin';
      if (role === 'admin' && !query.noUnlock && query.pin !== 'none' && query.folder !== 'none' && query.role !== 'none') {
        await page.fill('input[name="pin"]', '1234');
        await page.click('[data-pin-submit]');
        await page.waitForSelector('[data-tab]');
      }
      if (role === 'team' && who !== '') {
        await page.click('[data-who-switch]');
        await page.click(`[data-who="${who || 'alex'}"]`);
        await page.waitForSelector('[data-my-tasks]'); // My tasks (the whole board is behind the My tasks / Whole board switch)
      }
      return page;
    };
    const shot = (page, file) => page.screenshot({ path: path.join(out, `${file}.png`), fullPage: true });
    try {
      await fn({ open, shot, assert });
      assert.deepEqual(errors, [], 'page errors');
      console.log(`ok - ${name}: ${title}`);
    } catch (e) {
      failed += 1;
      if (lastPage) await lastPage.screenshot({ path: path.join(out, `FAILED-${name}-${title.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.png`) }).catch(() => {});
      console.log(`not ok - ${name}: ${title}\n  ${String(e.message).split('\n').join('\n  ')}`);
    }
    await context.close();
  }
}
await browser.close();
console.log(failed ? `# fail ${failed}` : '# all e2e passed');
process.exit(failed ? 1 : 0);
