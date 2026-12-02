// Bundles src/main.js and inlines it into template/index.html -> dist/index.html (one file to publish).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2020',
  write: false,
  logLevel: 'warning',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = readFileSync(path.join(root, 'template/index.html'), 'utf8');
if (!template.includes('<!--BUNDLE-->')) throw new Error('template is missing <!--BUNDLE-->');
mkdirSync(path.join(root, 'dist'), { recursive: true });
const page = template.replace('<!--BUNDLE-->', () => `<script>${js}</script>`);
writeFileSync(path.join(root, 'dist/index.html'), page);
// The artifact host wraps the page in its own doctype/html/head/body skeleton, so the published copy
// is the head's content (minus charset/viewport, which the skeleton sets) followed by the body's.
const head = /<head>([\s\S]*?)<\/head>/.exec(page)[1]
  .replace(/<meta charset[^>]*>\s*/, '')
  .replace(/<meta name="viewport"[^>]*>\s*/, '');
const body = /<body>([\s\S]*)<\/body>/.exec(page)[1];
writeFileSync(path.join(root, 'dist/artifact.html'), `${head.trim()}\n${body.trim()}\n`);
console.log(`dist/index.html ${(js.length / 1024).toFixed(0)} KB of script`);
