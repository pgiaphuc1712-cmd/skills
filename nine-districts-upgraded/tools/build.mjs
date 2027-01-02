// Bundles the game (three.js + src) into ONE self-contained HTML file that
// works offline from file:// — replaces the module <script> tag in index.html.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({
  entryPoints: [join(root, 'src/game.js')],
  bundle: true, minify: true, format: 'iife', target: 'es2020',
  write: false, legalComments: 'none',
});
let code = result.outputFiles[0].text;
// never let an embedded "</script" terminate the inline script early
code = code.replaceAll('</script', '<\\/script');
let template = readFileSync(join(root, 'index.html'), 'utf8');
// drop the dev-only importmap from the standalone build
template = template.replace(/<script type="importmap">[\s\S]*?<\/script>\n/, '');
const tag = '<script type="module" src="./src/game.js"></script>';
if (!template.includes(tag)) { console.error('build: script tag not found in index.html'); process.exit(1); }
// NOTE: replacer function — a plain string would interpret $ patterns in the bundle
const html = template.replace(tag, () => `<script>\n${code}\n</script>`);
const out = join(root, 'nine-districts-upgraded.html');
writeFileSync(out, html);
console.log(`built ${out} (${(html.length / 1024 / 1024).toFixed(2)} MB)`);
