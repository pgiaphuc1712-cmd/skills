// Automated playtest: launches headless Chromium (SwiftShader WebGL2),
// drives the real game with the autopilot, screenshots key moments.
// Usage: node test/play.mjs [outDir]
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, process.argv[2] || 'test/shots');
mkdirSync(outDir, { recursive: true });
// ensure bundled linux libs for sparticuz chromium on Debian
const libs = join(root, 'test/.libs/lib');
if (!existsSync(join(libs, 'libnspr4.so'))) {
  execSync(`python3 -c "
import brotli, tarfile, io
raw=brotli.decompress(open('node_modules/@sparticuz/chromium/bin/al2023.tar.br','rb').read())
tarfile.open(fileobj=io.BytesIO(raw)).extractall('test/.libs')"`, { cwd: root });
}
const exe = await chromium.executablePath();
const browser = await pw.launch({
  executablePath: exe,
  env: { ...process.env, LD_LIBRARY_PATH: libs },
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const errors = [];
async function newPage(url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  return page;
}
const built = 'file://' + join(root, 'nine-districts-upgraded.html');
async function shot(page, name) {
  await page.screenshot({ path: join(outDir, name), timeout: 90000 });
  const st = await page.evaluate(() => window.__game ? window.__game.snapshot() : null).catch(() => null);
  console.log(name, JSON.stringify(st));
  return st;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 1) title screen
let page = await newPage(built);
await sleep(6000);
await shot(page, '01-title.png');
await page.close();

// 2) autopilot race: harbour start -> mid -> hopefully late
page = await newPage(built + '?autopilot=1&q=medium');
await sleep(8000);
await shot(page, '02-race-start.png');
await sleep(10000);
await shot(page, '03-race-mid.png');
// force progress snapshots quickly via teleport tour for district visuals
await page.close();

// 3) district tour shots (deterministic positions)
for (const d of [0, 4, 8]) {
  const p = await newPage(built + `?tour=${d}&autopilot=1&q=medium`);
  await sleep(7000);
  await shot(p, `tour-${d}.png`);
  await p.close();
}
// hood cam
{
  const p = await newPage(built + '?tour=3&autopilot=1&cam=2&q=medium');
  await sleep(7000);
  await shot(p, 'hood.png');
  await p.close();
}
console.log('CONSOLE ERRORS:', errors.length ? errors.slice(0, 12) : 'none');
await browser.close();
