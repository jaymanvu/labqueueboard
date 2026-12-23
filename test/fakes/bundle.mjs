// Bundles the stand-in for window.lab into one script for the page.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const bundleFake = (outfile) => build({
  entryPoints: [path.join(here, 'fakeLab.entry.js')], bundle: true, format: 'iife', outfile, logLevel: 'silent',
  alias: { 'node:fs/promises': path.join(here, 'memDrive.js'), 'node:path': path.join(here, 'miniPath.js') },
});
