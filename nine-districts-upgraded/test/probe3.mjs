import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'test/shots'); mkdirSync(outDir, { recursive: true });
const exe = await chromium.executablePath();
const browser = await pw.launch({ executablePath: exe, env: { ...process.env, LD_LIBRARY_PATH: join(root, 'test/.libs/lib') }, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const errors = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function mkpage(url, opts = {}) {
  const ctx = opts.mobile ? await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' }) : await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  return { page, ctx };
}
const built = 'file://' + join(root, 'nine-districts-upgraded.html');
// mobile
{
  const { page, ctx } = await mkpage(built + '?tour=2&autopilot=1&ts=3&q=low', { mobile: true });
  await sleep(12000);
  await page.screenshot({ path: join(outDir, 'mobile.png'), timeout: 90000 });
  console.log('mobile state', JSON.stringify(await page.evaluate(() => window.__game.snapshot())));
  await ctx.close();
}
// settings screen
{
  const { page, ctx } = await mkpage(built + '?q=low');
  await sleep(5000);
  await page.click('#btnSettings');
  await sleep(1200);
  await page.screenshot({ path: join(outDir, 'settings.png'), timeout: 90000 });
  await page.click('#btnSettingsBack');
  await sleep(800);
  console.log('back to title visible:', await page.isVisible('#titleScreen'));
  await ctx.close();
}
// drift hunting: autopilot through Foundry Row corners at timescale
{
  const { page, ctx } = await mkpage(built + '?tour=3&autopilot=1&ts=5&q=low');
  for (let i = 0; i < 3; i++) {
    await sleep(9000);
    const st = await page.evaluate(() => ({ snap: window.__game.snapshot(), drifting: window.__game.run().drifting, nitro: Math.round(window.__game.run().nitro) }));
    console.log('drift hunt', i, JSON.stringify(st));
    await page.screenshot({ path: join(outDir, `drift-${i}.png`), timeout: 90000 });
  }
  await ctx.close();
}
console.log('ERRORS:', errors.length ? errors.slice(0, 6) : 'none');
await browser.close();
