// Automated play-tester: boots the built game in headless Chromium (SwiftShader
// WebGL), drives it with an in-page autopilot / deterministic simulator,
// captures screenshots and writes a log.
//
//   node tools/autoplay.mjs --mode=shots --out=shots
//   node tools/autoplay.mjs --mode=playthrough --out=shots
//
// Env: NDR_TOOLS points at a node_modules folder holding puppeteer-core and
// @sparticuz/chromium (defaults to /tmp/gametools/node_modules).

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
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v === undefined ? true : v];
    }),
);

const mode = args.mode || 'shots';
const outDir = path.resolve(root, args.out || 'shots');
const width = Number(args.w || 1280);
const height = Number(args.h || 720);
const quality = args.quality || 'high';
const renderEvery = Number(args.renderEvery || 1);
const carKey = args.car || 'vesper';
const shot = (name) => path.join(outDir, `${name}.png`);

fs.mkdirSync(outDir, { recursive: true });

const log = [];
const errors = [];
function say(...a) {
  const line = a.join(' ');
  log.push(line);
  console.log(line);
}

// --------------------------------------------------------------------------
// In-page autopilot. Pure step function so the deterministic simulator can
// drive it without a render loop; a thin rAF driver reuses it for live tests.
// --------------------------------------------------------------------------
const AUTOPILOT = `
(() => {
  const g = window.__ndr.game;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  let t = 0;
  window.__auto = { on: true, crashes: 0, lastS: g.playerS, respawns: 0 };

  function planTarget(speed) {
    const s0 = g.playerS;
    const horizon = 40 + speed * 1.0;
    const smp = g.route.sampleAt(s0 + 12);
    const halfW = smp.halfWidth;
    const blocked = [];
    for (const ob of g.hazards.obstacles) {
      const ds = ob.s - s0;
      if (ds < 3 || ds > horizon) continue;
      const s2 = g.route.sampleAt(ob.s);
      const dx = ob.mesh.position.x - s2.p.x;
      const dz = ob.mesh.position.z - s2.p.z;
      const lat = dx * Math.cos(s2.heading) - dz * Math.sin(s2.heading);
      const pad = ob.radius + 3.2;
      blocked.push([lat - pad, lat + pad, 1 - ds / horizon]);
    }
    let best = 0;
    let bestScore = -1e9;
    const lim = halfW - 2.8;
    for (let lat = -lim; lat <= lim + 0.01; lat += 0.7) {
      let score = -Math.abs(lat) * 0.06;
      for (const b of blocked) {
        const c = (b[0] + b[1]) * 0.5;
        if (lat > b[0] && lat < b[1]) score -= 500 * (0.4 + b[2]);
        else score -= 2.0 * b[2] * Math.max(0, 1 - Math.abs(lat - c) / 12);
      }
      if (score > bestScore) { bestScore = score; best = lat; }
    }
    return best;
  }

  window.__autoStep = (dt) => {
    t += dt;
    if (!window.__auto.on || g.state !== 'racing') { window.__ndr.setInput(null); return; }
    const speed = Math.hypot(g.car.vel.x, g.car.vel.z);
    const target = planTarget(speed);
    const look = 14 + speed * 0.45;
    const smp = g.route.sampleAt(g.playerS + look);
    const aimX = smp.p.x + smp.right.x * target;
    const aimZ = smp.p.z + smp.right.z * target;
    const err = wrap(Math.atan2(aimX - g.car.pos.x, aimZ - g.car.pos.z) - g.car.yaw);
    const sNow = g.route.sampleAt(g.playerS);
    const lat = (g.car.pos.x - sNow.p.x) * sNow.right.x + (g.car.pos.z - sNow.p.z) * sNow.right.z;
    let steer = clamp(err * 2.6 - (lat - target) * 0.06 - g.car.slip * 0.85, -1, 1);

    const seals = g.hazards.seals;
    const next = seals.find((s) => !s.passed && s.s > g.playerS);
    const need = next ? next.threshold : 0;
    const distToSeal = next ? next.s - g.playerS : 9999;
    let drift = g.car.charge < Math.min(0.99, need + 0.28) && speed > 38 && Math.abs(steer) < 0.5;
    if (drift) {
      const clear = g.hazards.obstacles.every((ob) => Math.abs(ob.s - g.playerS) > 45);
      if (clear) steer = clamp(steer + Math.sin(t * 4.2) * 0.4, -1, 1);
    }
    if (distToSeal < 40) drift = false;
    let boost = false;
    if (g.playerS > g.route.rampS - 360 && g.car.charge > 0.05) boost = true;
    else if (Math.abs(err) < 0.06 && g.car.charge > Math.min(0.99, need + 0.5)) boost = true;

    window.__ndr.setInput({ throttle: 1, brake: 0, steer, drift, boost });
    window.__auto.crashes = g.crashes;
    window.__auto.respawns = g.respawns;
  };

  // deterministic simulator: advance the game without waiting on frames
  window.__sim = (seconds, dt = 1 / 120) => {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
      if (g.state !== 'racing' && g.state !== 'countdown') break;
      window.__autoStep(dt);
      if (window.__ndr.input) window.__ndr.input.update();
      g.update(dt);
    }
    const s = window.__ndr.state();
    return s;
  };

  // live driver (keeps the real render loop running)
  window.__autoStart = () => {
    let last = performance.now();
    const step = () => {
      requestAnimationFrame(step);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000) || 0.016;
      last = now;
      window.__autoStep(dt);
    };
    requestAnimationFrame(step);
  };
  return true;
})()
`;

const stateOf = () => `window.__ndr ? window.__ndr.state() : null`;

async function main() {
  const exePath = await chromium.executablePath();
  const browser = await puppeteer.launch({
    args: [
      ...chromium.args,
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage',
      '--force-device-scale-factor=1',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
    ],
    executablePath: exePath,
    headless: 'shell',
    defaultViewport: { width, height, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || m.type() === 'warning') {
      errors.push(`${m.type()}: ${t}`);
      if (/shader|GL_|THREE\.WebGL/i.test(t)) say('GPU', t.slice(0, 400));
    }
    if (args.verbose) say('PAGE', m.type(), t);
  });
  page.on('pageerror', (e) => {
    errors.push('pageerror: ' + e.message);
    say('PAGEERROR', e.message);
  });

  const url = `file://${path.join(root, 'dist', 'nine-districts-redline.html')}?quality=${quality}&renderEvery=${renderEvery}`;
  say('open', url);
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__ndrBooted === true || window.__ndrFatal === true', {
    timeout: 60000,
  });
  say('booted in', Date.now() - t0, 'ms');

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shotPaused = async (name) => {
    await page.evaluate(`window.__ndr.app.hold = true`);
    await wait(900);
    await page.screenshot({ path: shot(name) });
    await page.evaluate(`window.__ndr.app.hold = false`);
  };
  const st = async () => await page.evaluate(stateOf());

  if (mode === 'shots') {
    await wait(1600);
    await page.screenshot({ path: shot('01-title') });
    say('shot title');
    await page.keyboard.press('Enter');
    await wait(1000);
    await page.screenshot({ path: shot('02-garage') });
    await page.keyboard.press('Enter');
    await wait(1400);
    await page.screenshot({ path: shot('03-countdown') });
    await page.evaluate(`window.__ndr.skipCountdown()`);
    await page.evaluate(AUTOPILOT);
    await page.evaluate(`window.__autoStart()`);
    await wait(4000);
    await page.screenshot({ path: shot('04-foundry') });
    say('state', JSON.stringify(await st()));

    const spots = [
      ['05-bazaar', 1500],
      ['06-canal', 2600],
      ['07-skybridge', 3750],
      ['08-archive', 4900],
      ['09-quarry', 6250],
      ['10-cathedral', 7450],
      ['11-ring', 8800],
      ['12-spire', 10150],
    ];
    for (const [name, s] of spots) {
      await page.evaluate(`window.__ndr.teleport(${s}, {speed: 52, charge: 0.5})`);
      await wait(1500);
      await page.screenshot({ path: shot(name) });
      say('shot', name, JSON.stringify(await st()));
    }

    await page.evaluate(`window.__ndr.teleport(3000, {speed: 64, charge: 0.1})`);
    await page.evaluate(
      `window.__ndr.setInput({ throttle: 1, brake: 0, steer: 0.8, drift: true, boost: false })`,
    );
    await wait(2200);
    await page.screenshot({ path: shot('13-drift') });
    await page.evaluate(
      `window.__ndr.setInput({ throttle: 1, brake: 0, steer: 0.15, drift: false, boost: true })`,
    );
    await wait(900);
    await page.screenshot({ path: shot('14-boost') });

    const sealS = await page.evaluate(`window.__ndr.game.hazards.seals[1].s`);
    await page.evaluate(`window.__ndr.teleport(${sealS - 120}, {speed: 72, charge: 0.95})`);
    await wait(1200);
    await page.screenshot({ path: shot('15-seal-approach') });
    await page.evaluate(`window.__ndr.setInput({ throttle: 1, brake: 0, steer: 0, drift: false, boost: true })`);
    await wait(1200);
    await page.screenshot({ path: shot('16-seal-break') });
    say('state after seal', JSON.stringify(await st()));

    // pause + settings
    await page.keyboard.press('Escape');
    await wait(700);
    await page.screenshot({ path: shot('17-pause') });
    await page.keyboard.press('Escape');
    await wait(400);

    // finish line framing
    await page.evaluate(`window.__ndr.teleport(window.__ndr.route.finishS - 120, {speed: 70, charge: 0.8})`);
    await wait(1200);
    await page.screenshot({ path: shot('18-finale') });
  }

  if (mode === 'playthrough') {
    await page.evaluate(AUTOPILOT);
    // boot straight into a run, countdown skipped, then simulate
    await page.evaluate(`window.__ndr.startRun('${carKey}')`);
    await wait(300);
    await page.evaluate(`window.__ndr.skipCountdown()`);
    say('start', JSON.stringify(await st()));

    const marks = [
      ['04-foundry', 6],
      ['05-bazaar', 0],
      ['06-canal', 0],
      ['07-skybridge', 0],
      ['08-archive', 0],
      ['09-quarry', 0],
      ['10-cathedral', 0],
      ['11-ring', 0],
      ['12-spire', 0],
    ];
    let districtSeen = -1;
    let simTotal = 0;
    let shotIdx = 0;
    const chunk = 1.0;
    let guard = 0;
    while (guard++ < 420) {
      const s = await page.evaluate(`window.__sim(${chunk})`);
      simTotal += chunk;
      if (s.mode !== 'playing' || s.state === 'finished' || s.state === 'failed') {
        say('end', JSON.stringify(s), 'simTime', simTotal.toFixed(0));
        break;
      }
      if (s.districtIndex !== districtSeen || districtSeen < 0) {
        districtSeen = s.districtIndex;
        const name = marks[Math.min(marks.length - 1, districtSeen)];
        if (name) await shotPaused(`${name[0]}-${Math.round(s.s)}`);
        say('district', districtSeen, s.district, 's=' + Math.round(s.s), 'timer=' + s.timer.toFixed(0), 'seals=' + s.seals, 'crashes=' + s.crashes, 'respawns=' + ((await page.evaluate('window.__auto.respawns')) || 0));
      }
      if (Math.round(simTotal) % 15 === 0) {
        say(`t=${simTotal.toFixed(0)} s=${Math.round(s.s)} ${s.district} km/h=${Math.round(s.speed)} charge=${s.charge.toFixed(2)} seals=${s.seals} timer=${s.timer.toFixed(0)} crashes=${s.crashes} resp=${s.respawns}`);
      }
      shotIdx++;
    }
    const final = await st();
    say('FINAL', JSON.stringify(final));
    await shotPaused('19-results');
  }

  say('errors:', errors.length);
  for (const e of errors.slice(0, 20)) say(' -', e.slice(0, 300));
  fs.writeFileSync(path.join(outDir, `log-${mode}.txt`), log.join('\n'));
  await browser.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
