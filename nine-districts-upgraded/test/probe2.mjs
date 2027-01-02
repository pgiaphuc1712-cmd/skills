import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exe = await chromium.executablePath();
const browser = await pw.launch({ executablePath: exe, env: { ...process.env, LD_LIBRARY_PATH: join(root, 'test/.libs/lib') }, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0,200)));
await page.goto('file://' + join(root, 'nine-districts-upgraded.html') + '?q=low', { waitUntil: 'load', timeout: 60000 });
await new Promise(r => setTimeout(r, 9000));
const info = await page.evaluate(() => {
  const g = window.__game, car = g.car(), cam = g.camera();
  const p = car.position.clone().project(cam);
  return { mode: g.mode(), carPos: car.position.toArray().map(v => +v.toFixed(1)), carVis: car.visible,
    camPos: cam.position.toArray().map(v => +v.toFixed(1)), ndc: p.toArray().map(v => +v.toFixed(2)),
    dist: cam.position.distanceTo(car.position) };
});
console.log(JSON.stringify(info, null, 1));
await page.screenshot({ path: join(root, 'test/shots/probe2.png'), timeout: 90000 });
await browser.close();
