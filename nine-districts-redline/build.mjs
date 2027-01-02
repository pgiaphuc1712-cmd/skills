// Build the single-file game: bundles src/main.js with three.js, inlines the
// CSS and the JS into one self-contained HTML (no network needed to run it).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const outFile = path.join(root, 'dist', 'nine-districts-redline.html');

const result = await build({
  entryPoints: [path.join(root, 'src', 'main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false,
  legalComments: 'none',
  loader: { '.glsl': 'text' },
  define: { 'process.env.NODE_ENV': '"production"' },
});

const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');

html = html.replace('/*__CSS__*/', () => css);
html = html.replace('/*__JS__*/', () => js);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);

const kb = (fs.statSync(outFile).size / 1024).toFixed(0);
console.log(`built ${path.relative(root, outFile)} — ${kb} KB (js ${(js.length / 1024).toFixed(0)} KB)`);
