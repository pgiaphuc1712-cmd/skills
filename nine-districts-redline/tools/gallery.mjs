// Deterministic screenshot gallery: renders a fixed number of real frames per spot.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const toolsPath = process.env.NDR_TOOLS || '/tmp/gametools/node_modules';
const puppeteer = require(path.join(toolsPath, 'puppeteer-core'));
const chromium = (
  await import(pathToFileURL(path.join(toolsPath, '@sparticuz/chromium/build/index.js')).href)
).default;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'shots');
fs.mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--hide-scrollbars'],
  executablePath: await chromium.executablePath(),
  headless: 'shell',
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`file://${path.join(root, 'dist', 'nine-districts-redline.html')}?quality=high`, { waitUntil: 'load' });
await page.waitForFunction('window.__ndrBooted === true', { timeout: 120000 });

const shot = async (name, frames = 20) => {
  await page.evaluate(`window.__ndr.renderFrames(${frames})`);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log('shot', name);
};

await page.evaluate('window.__ndr.renderFrames(30)');
await shot('01-title', 6);
await page.evaluate('window.__ndr.openGarage()');
await shot('02-garage', 16);
await page.evaluate(`window.__ndr.startRun('vesper')`);
await page.evaluate('window.__ndr.renderFrames(20)');
await shot('03-countdown', 4);
await page.evaluate('window.__ndr.skipCountdown()');
const spots = [
  ['04-foundry', 300], ['05-bazaar', 1500], ['06-canal', 2650], ['07-skybridge', 3800],
  ['08-archive', 4900], ['09-quarry', 6250], ['10-cathedral', 7450], ['11-ring', 8850],
  ['12-spire', 10100],
];
for (const [name, s] of spots) {
  await page.evaluate(`window.__ndr.teleport(${s}, {speed: 62, charge: 0.55})`);
  await shot(name, 18);
}
// drift + boost + seal
await page.evaluate(`window.__ndr.teleport(3000, {speed: 66, charge: 0.2}); window.__ndr.setInput({throttle:1,brake:0,steer:0.8,drift:true,boost:false});`);
await shot('13-drift', 22);
await page.evaluate(`window.__ndr.setInput({throttle:1,brake:0,steer:0.1,drift:false,boost:true})`);
await shot('14-boost', 14);
const sealS = await page.evaluate('window.__ndr.game.hazards.seals[2].s');
await page.evaluate(`window.__ndr.teleport(${sealS - 110}, {speed: 74, charge: 0.95}); window.__ndr.setInput(null);`);
await shot('15-seal-approach', 18);
await page.evaluate(`window.__ndr.teleport(window.__ndr.route.rampS - 60, {speed: 85, charge: 1}); window.__ndr.setInput({throttle:1,brake:0,steer:0,drift:false,boost:true})`);
await shot('16-jump', 16);
await page.keyboard.press('Escape');
await shot('17-pause', 10);
await page.evaluate('window.__ndr.openTitle()');
await shot('18-title-back', 8);
console.log('errors', errs.length, errs.slice(0, 3));
fs.writeFileSync(path.join(outDir, 'log-gallery.txt'), `errors: ${errs.length}\n${errs.join('\n')}`);
await browser.close();
