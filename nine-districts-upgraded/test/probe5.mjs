import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exe = await chromium.executablePath();
const browser = await pw.launch({ executablePath: exe, env: { ...process.env, LD_LIBRARY_PATH: join(root, 'test/.libs/lib') }, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await page.goto('file://' + join(root, 'nine-districts-upgraded.html') + '?tour=1&autopilot=1&ts=4&q=medium', { waitUntil: 'load', timeout: 60000 });
// wait until boosting, then shoot
let shot = false;
for (let i = 0; i < 30 && !shot; i++) {
  await sleep(1500);
  const st = await page.evaluate(() => ({ b: window.__game.run().boosting, spd: Math.round(window.__game.run().speed * 3.6), u: +window.__game.run().nearestU.toFixed(2) }));
  console.log(i, JSON.stringify(st));
  if (st.b) { await page.screenshot({ path: join(root, 'test/shots/boost2.png'), timeout: 90000 }); shot = true; }
}
console.log('boost shot:', shot);
await browser.close();
