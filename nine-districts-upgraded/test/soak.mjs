// Full-run soak: autopilot from the start line to the finish (ts=5 compensates
// for ~2fps SwiftShader in this sandbox; on a GPU ts=1 is used at 60fps).
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'test/shots'); mkdirSync(outDir, { recursive: true });
const exe = await chromium.executablePath();
const browser = await pw.launch({ executablePath: exe, env: { ...process.env, LD_LIBRARY_PATH: join(root, 'test/.libs/lib') }, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 832, height: 468 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await page.goto('file://' + join(root, 'nine-districts-upgraded.html') + '?autopilot=1&ts=5&q=low', { waitUntil: 'load', timeout: 60000 });
const t0 = Date.now();
let midShot = false, lastGate = -1;
while (Date.now() - t0 < 720000) {
  await sleep(6000);
  const st = await page.evaluate(() => ({ snap: window.__game.snapshot(), mode: window.__game.mode(), fps: window.__game.fps() })).catch(() => null);
  if (!st) break;
  console.log(`wall ${Math.round((Date.now() - t0) / 1000)}s`, JSON.stringify(st.snap), 'fps', st.fps);
  if (!midShot && st.snap.u > 0.55) { midShot = true; await page.screenshot({ path: join(outDir, 'soak-mid.png'), timeout: 90000 }); }
  if (st.mode === 'result') break;
  if (st.snap.failed) break;
}
await sleep(2000);
await page.screenshot({ path: join(outDir, 'soak-result.png'), timeout: 90000 });
console.log('final mode', await page.evaluate(() => window.__game.mode()), 'rank', await page.textContent('#rank').catch(() => '?'));
console.log('ERRORS:', errors.length ? errors.slice(0, 6) : 'none');
await browser.close();
