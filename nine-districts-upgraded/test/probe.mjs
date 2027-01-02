import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exe = await chromium.executablePath();
const browser = await pw.launch({ executablePath: exe, env: { ...process.env, LD_LIBRARY_PATH: join(root, 'test/.libs/lib') }, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', m => console.log('[console]', m.type(), m.text().slice(0,200)));
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0,300)));
const t0 = Date.now();
await page.goto('file://' + join(root, 'nine-districts-upgraded.html') + '?q=low', { waitUntil: 'load', timeout: 60000 });
console.log('loaded', Date.now() - t0);
for (let i = 0; i < 4; i++) {
  await new Promise(r => setTimeout(r, 4000));
  try { console.log('state', await page.evaluate(() => ({ g: !!window.__game, s: window.__game?.snapshot(), fps: window.__game?.fps() }))); }
  catch (e) { console.log('eval err', e.message.slice(0, 200)); }
}
await page.screenshot({ path: join(root, 'test/shots/probe.png'), timeout: 90000 }).then(() => console.log('shot ok')).catch(e => console.log('shot fail', e.message.slice(0,200)));
await browser.close();
