// End-to-end flow test with REAL keyboard input in headless Chromium:
// title -> click Start -> countdown -> drive with WASD/Space -> pause/resume ->
// autopilot finale -> results screen -> restart.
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
const snap = () => page.evaluate(() => window.__game.snapshot());
async function waitMode(want, timeoutMs = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const m = await page.evaluate(() => window.__game.mode()).catch(() => '');
    if (m === want) return true;
    await sleep(500);
  }
  return false;
}
await page.goto('file://' + join(root, 'nine-districts-upgraded.html') + '?q=low', { waitUntil: 'load', timeout: 60000 });
await sleep(4000);
console.log('title mode:', await page.evaluate(() => window.__game.mode()));
await page.click('#btnStart');
console.log('after Start click, race within 90s:', await waitMode('race', 90000));
await page.keyboard.down('w');
await sleep(7000);
let s = await snap(); console.log('after W 7s:', JSON.stringify(s));
await page.keyboard.down('a'); await page.keyboard.down(' ');
await sleep(2500);
const drift = await page.evaluate(() => ({ drifting: window.__game.run().drifting, nitro: Math.round(window.__game.run().nitro) }));
console.log('drift check:', JSON.stringify(drift));
await page.keyboard.up('a'); await page.keyboard.up(' ');
await page.screenshot({ path: join(outDir, 'flow-driving.png'), timeout: 90000 });
await page.keyboard.up('w');
await page.keyboard.press('Escape');
await sleep(1500);
console.log('paused mode:', await page.evaluate(() => window.__game.mode()));
await page.screenshot({ path: join(outDir, 'flow-pause.png'), timeout: 90000 });
await page.keyboard.press('Escape');
await sleep(1200);
console.log('resumed mode:', await page.evaluate(() => window.__game.mode()));
// finale: teleport near the end, autopilot home
await page.evaluate(() => { window.__game.setAutopilot(true); window.__game.teleportToU(0.975, 0.6); });
console.log('result within 150s:', await waitMode('result', 150000));
await sleep(1500);
s = await snap(); console.log('final:', JSON.stringify(s));
await page.screenshot({ path: join(outDir, 'flow-result.png'), timeout: 90000 });
const rank = await page.textContent('#rank');
console.log('rank shown:', rank);
await page.click('#btnAgain', { timeout: 20000 }).catch(async (e) => { console.log('btnAgain click failed, using API:', e.message.slice(0,80)); await page.evaluate(() => window.__game.restartRace()); });
await sleep(3000);
console.log('after DRIVE AGAIN mode:', await page.evaluate(() => window.__game.mode()));
console.log('CONSOLE ERRORS:', errors.length ? errors.slice(0, 8) : 'none');
await browser.close();
