// The installer packs only electron/, src/node/ and dist/ (package.json "files"). A file the main process imports from anywhere
// else works here and in the desktop tests, but the installed app would not open (caught in 1.17.0 before it was published).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
test('everything the desktop app loads is in the installer', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const folders = pkg.build.files.filter((f) => f.endsWith('/**')).map((f) => f.slice(0, -2));
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*|require\(\s*)'(\.[^']+)'/g)) walk(path.posix.join(path.posix.dirname(file), m[1]));
  };
  walk('electron/main.mjs'); walk('electron/preload.cjs');
  assert.ok(seen.has('src/node/folderNames.js') && seen.size > 8);
  assert.deepEqual([...seen].filter((f) => !folders.some((d) => f.startsWith(d))), []);
});
