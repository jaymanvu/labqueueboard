// Bundles src/main.js into template/index.html -> dist/index.html, the page the Electron window loads.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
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
rmSync(path.join(root, 'dist/artifact.html'), { force: true });
// Fonts are bundled so the app works with no internet.
const fontsDir = path.join(root, 'dist/fonts');
mkdirSync(fontsDir, { recursive: true });
for (const [pkg, file] of [
  ['inter', 'inter-latin-400-normal.woff2'], ['inter', 'inter-latin-500-normal.woff2'], ['inter', 'inter-latin-600-normal.woff2'],
  ['inter', 'inter-latin-700-normal.woff2'], ['space-grotesk', 'space-grotesk-latin-600-normal.woff2'], ['space-grotesk', 'space-grotesk-latin-700-normal.woff2'],
]) copyFileSync(path.join(root, 'node_modules/@fontsource', pkg, 'files', file), path.join(fontsDir, file));
console.log(`dist/index.html ${(js.length / 1024).toFixed(0)} KB of script`);
