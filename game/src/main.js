import * as THREE from 'three';
import { CARS, QUALITY, MODES, WINGMEN, TIMES, WEATHER } from './config.js';
import { makeHighway, makeCanyon, CANYON } from './world/track.js';
import { canyonHeight } from './world/terrain.js';
import { buildHighwayCity, buildCanyonDecor } from './world/build.js';
import { createMaterials } from './render/materials.js';
import { createSky } from './render/sky.js';
import { LightRig } from './render/lights.js';
import { PostFX } from './render/postfx.js';
import { Weather } from './render/weather.js';
import { SmokePool } from './render/smoke.js';
import { loadCar, dressCar, setPaint } from './vehicle/carmodel.js';
import { AudioEngine } from './audio/audio.js';
import { Traffic } from './ai/traffic.js';
import { Session } from './game/session.js';
import { Input } from './input.js';
import { initHud, showHud, updateHud, hudMessage, setHudHeader } from './ui/hud.js';
import { buildMenus, showScreen, PAINTS } from './ui/menus.js';
import { U } from './render/shared.js';
import { mps2mph, CLASS_TUNING } from './vehicle/physics.js';
import { clamp } from './util.js';

const $ = id => document.getElementById(id);
const SETTINGS_KEY = 'mc-settings-v1';
const DEFAULTS = { quality: 'high', auto: false, time: 'midnight', weather: 'clear', ao: true, dof: true, haze: true,
  motionBlur: 0.6, bloom: 1, traffic: 20, fps: false, mute: false, vol: { master: 0.8, engine: 0.9, tyre: 0.7, fx: 0.7, ambient: 0.5 } };
let settings = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')) };
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- renderer / scene
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 6000);
const input = new Input();
const audio = new AudioEngine();

let Q = QUALITY[settings.quality];
function applySize() {
  const pr = Math.min(window.devicePixelRatio, Q.pixelRatio);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  if (post) post.setSize(window.innerWidth, window.innerHeight, pr);
}
window.addEventListener('resize', applySize);

// ---------- shared resources (loaded once)
let mats = null, noiseTex = null, sky = null, light = null, post = null, weather = null, smoke = null;
const carCache = new Map();
let carInst = null;   // { id, data, root, wheels }
let world = null;     // { track, decor, traffic, city, mode }
let session = null, mode = 'free', wing = 'blocker', carIdx = 0, running = false, paused = false, paintHex = PAINTS[0];
let lastT = performance.now(), simTime = 0, minimapSamples = null;
const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 62, mode: 'chase', chaseIdx: 0 };

async function loadNoise() {
  const buf = await (await fetch('/textures/noise3d_128.r8')).arrayBuffer();
  const t = new THREE.Data3DTexture(new Uint8Array(buf), 128, 128, 128);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

async function init() {
  const bar = $('loadBar'), txt = $('loadText');
  const step = (p, s) => { bar.style.width = (p * 100) + '%'; txt.textContent = s; };
  applySize();
  step(0.05, 'Loading textures…');
  noiseTex = await loadNoise();
  mats = await createMaterials(renderer);
  step(0.3, 'Building sky & lights…');
  sky = createSky(noiseTex);
  scene.add(sky.mesh);
  light = new LightRig(scene, camera, Q);
  weather = new Weather(scene, camera);
  smoke = new SmokePool(scene, noiseTex);
  post = new PostFX(renderer, scene, camera, Q);
  step(0.5, 'Loading car archive…');
  await preloadCars((p, s) => step(0.5 + p * 0.35, s));
  step(0.9, 'Building highway…');
  await buildWorld(mode);
  step(1, 'Ready');
  setTimeout(() => { $('loading').classList.add('hidden'); showScreen('s-title'); }, 250);
  applyEnvironment();
  setupMenus();
  requestAnimationFrame(loop);
}

async function preloadCars(progress) {
  // Load only the currently selected car at startup; others load on demand in the garage.
  const spec = CARS[carIdx];
  progress(0.1, `Loading ${spec.name}…`);
  await ensureCar(spec);
  progress(1, `${spec.name} ready`);
}
async function ensureCar(spec) {
  if (carCache.has(spec.id)) return carCache.get(spec.id);
  const data = await loadCar(`/models/cars/${spec.id}.glb`);
  carCache.set(spec.id, data);
  return data;
}

// ---------- world build for a mode
function groundAtFor(trackKind) {
  return (x, z) => {
    if (trackKind === 'canyon') {
      const n = world.track.nearest(x, z);
      if (Math.abs(n.lat) < CANYON.halfWidth + 3) return world.track.pointAt(n.s).y;
      return canyonHeight(x, z);
    }
    return 0;
  };
}
async function buildWorld(m) {
  if (world) disposeWorld();
  const kind = m === 'duel' ? 'canyon' : 'highway';
  const track = kind === 'canyon' ? makeCanyon() : makeHighway();
  const w = { kind, track, decor: null, city: null, traffic: null, wet: 0 };
  w.groundAt = groundAtFor(kind);
  w.roadYAt = x => { const n = track.nearest(x, 0); return track.pointAt(n.s).y; };
  if (kind === 'canyon') {
    w.decor = buildCanyonDecor({ scene, mats, quality: Q, track });
    scene.add(w.decor.group);
  } else {
    w.city = buildHighwayCity({ scene, mats, quality: Q, track });
    scene.add(w.city.group);
    w.traffic = new Traffic(scene, track, Q.trafficMax ? Math.max(Q.trafficMax, settings.traffic) : settings.traffic);
    w.traffic.setActive(Math.min(settings.traffic, w.traffic.capacity));
  }
  // sampled ribbon for minimap
  const pts = [];
  const minmax = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < track.n; i += Math.max(1, Math.floor(track.n / 300))) {
    const p = track.pts[i]; pts.push([p.x, p.z]);
    minmax.minX = Math.min(minmax.minX, p.x); minmax.maxX = Math.max(minmax.maxX, p.x);
    minmax.minZ = Math.min(minmax.minZ, p.z); minmax.maxZ = Math.max(minmax.maxZ, p.z);
  }
  minimapSamples = { ...minmax, pts };
  // helper queries used by the session
  w.trafficNearby = (x, z, r) => (w.traffic ? w.traffic.nearbyWorld(x, z, r) : []);
  w.trafficNearest = (x, z) => (w.traffic ? w.traffic.cars.slice(0, w.traffic.active).reduce((d, c) => {
    const p = track.pointAt(c.s), rt = track.rightAt(c.s);
    return Math.min(d, Math.hypot(p.x + rt.x * c.lane - x, p.z + rt.z * c.lane - z));
  }, 99) : 99);
  w.trafficHit = (x, z, r) => w.trafficNearby(x, z, r).length > 0;
  w.trafficAhead = (x, z, range) => (w.traffic ? w.traffic.cars.slice(0, w.traffic.active).filter(c => {
    const n = track.nearest(x, z); let d = c.s - n.s; if (d < 0) d += track.length; return d < range && d > 0;
  }).map(c => ({ s: c.s, lane: c.lane, car: c })) : []);
  world = w;
  if (carInst) carInst.root.visible = true;
}
function disposeWorld() {
  if (!world) return;
  if (world.traffic) world.traffic.dispose();
  if (world.city) world.city.group.removeFromParent();
  if (world.decor) world.decor.group.removeFromParent();
  world = null;
}

// ---------- car instance
async function spawnCar(index) {
  const spec = CARS[index];
  const data = await ensureCar(spec);
  if (carInst) scene.remove(carInst.root);
  const root = data.root.clone(true);
  // Map original scene nodes to their clones so wheel pivots drive the visible copy, not the cached original.
  const map = new Map();
  const src = [], dst = [];
  data.root.traverse(o => src.push(o));
  root.traverse(o => dst.push(o));
  src.forEach((o, i) => map.set(o, dst[i]));
  const wheels = (data.wheels || []).map(w => ({ ...w, pivot: map.get(w.pivot) || w.pivot }));
  // dressCar mutates materials per instance: dress the copy only
  const copy = { ...data, root, wheels };
  dressCar(copy, { paint: paintHex, envMap: sky && sky.envMap ? sky.envMap : null });
  scene.add(root);
  carInst = { id: spec.id, spec, data: copy, root, wheels };
  return carInst;
}

// ---------- session start
function startSession(m) {
  mode = m;
  const spec = CARS[carIdx];
  paused = false; running = true;
  disposeSessionAndWorld();
  buildWorld(m).then(async () => {
    await spawnCar(carIdx);
    const W = world;
    W.V3 = THREE;
    session = new Session({ mode: m, spec, wingman: wing, world: W, sounds: audio, smoke, onEvent: onSessionEvent });
    // start point
    // Session already placed the car at the track start with the physics heading convention
    session.p.y = W.groundAt(session.p.x, session.p.z) + 0.05;
    setHudHeader({ modeLabel: MODES[m].label.toUpperCase(), weather: `${WEATHER[settings.weather].label} · ${TIMES[settings.time].label}`, car: spec.name, wing });
    showHud(true);
    document.querySelectorAll('#menu .screen').forEach(s => s.classList.remove('active'));
    $('menu').style.pointerEvents = 'none';
    hudMessage(m === 'duel' ? 'Heat 1: pursue the rival' : m === 'drift' ? 'Drift for score' : 'Highway run', '');
    audio.start();
    lastT = performance.now();
  });
}
function disposeSessionAndWorld() { session = null; }

function onSessionEvent(e) {
  switch (e.type) {
    case 'nitro': hudMessage('NITROUS', 'good'); break;
    case 'pass': hudMessage('PASS', 'good'); break;
    case 'nearmiss': hudMessage('NEAR MISS', 'good'); break;
    case 'crash': hudMessage('IMPACT', 'bad'); break;
    case 'rail': hudMessage('GUARDRAIL BROKEN', 'bad'); break;
    case 'heat2': hudMessage('HEAT 2 · LEAD IT', 'good'); break;
    case 'bank': hudMessage(`+${e.amount} DRIFT`, 'good'); break;
    case 'wing': hudMessage(`${WINGMEN[e.kind].label.toUpperCase()} ENGAGED`, 'good'); break;
    case 'ram': hudMessage('RAMMED', 'good'); break;
    case 'end': endRun(); break;
  }
}

function endRun() {
  if (!session || !session.result) return;
  running = false;
  const r = session.result;
  showHud(false);
  setTimeout(() => {
    menus.setResults({ ...r, mode, drift: session.drift.total, time: session.t });
    document.querySelectorAll('#menu .screen').forEach(s => s.classList.remove('active'));
    $('menu').style.pointerEvents = 'auto';
    showScreen('s-results');
  }, 800);
}

function pause(on) {
  if (!running) return;
  paused = on;
  if (on) { $('menu').style.pointerEvents = 'auto'; showHud(false); showScreen('s-pause'); }
  else { $('menu').style.pointerEvents = 'none'; showHud(true); document.querySelectorAll('#menu .screen').forEach(s => s.classList.remove('active')); }
}

// ---------- environment (time of day / weather / quality)
function applyEnvironment() {
  if (!light) return;
  light.setTimeOfDay(settings.time);
  weather.set(settings.weather);
  Q = QUALITY[settings.quality];
  light.quality = Q;
  if (post && post.setQuality) post.setQuality(Q);
  applySize();
  const t = TIMES[settings.time];
  if (sky && sky.mat) {
    sky.mat.uniforms.uCity.value = 0.5 + t.neon * 0.5;
    sky.mat.uniforms.uStars.value = t.elev < -6 ? 1 : 0.2;
  }
  U.uNeon.value = t.neon; U.uStreet.value = t.street;
  U.uWindowLevel.value = t.elev < 0 ? 0.55 : 0.1;
  U.uWet.value = WEATHER[settings.weather].wet;
  U.uSnow.value = WEATHER[settings.weather].snow;
  Object.entries(settings.vol).forEach(([k, v]) => audio.setVolume(k, v));
  audio.setMuted(settings.mute);
}

// ---------- menus wiring
let menus = null;
function setupMenus() {
  menus = buildMenus({
    onMode: m => { mode = m; },
    onWing: w => { wing = w; },
    onCar: async i => { carIdx = i; updateGarage(); await spawnCar(i); },
    onGarage: async () => { await spawnCar(carIdx); updateGarage(); showScreen('s-garage'); },
    onPaint: p => { paintHex = p; if (carInst) { setPaint(carInst.data, p); } },
    onRim: v => { /* wheel finish toggled through dressCar on next spawn */ settings.rim = v; },
    onShowLight: v => { /* showroom presets change ambient only */ },
    onCamPreset: v => { cam.mode = 'garage'; cam.garagePreset = v; },
    onStart: () => startSession(mode),
    onResume: () => pause(false),
    onRestart: () => startSession(mode),
    onQuit: () => { running = false; showHud(false); $('menu').style.pointerEvents = 'auto'; showScreen('s-garage'); },
    onTitle: () => { running = false; showHud(false); $('menu').style.pointerEvents = 'auto'; showScreen('s-title'); },
    onOptionsFromPause: () => { },
    onOption: (k, v) => {
      if (k === 'reset') { settings = { ...DEFAULTS }; }
      else if (k.startsWith('vol_')) { settings.vol[k.slice(4)] = v; }
      else if (k === 'mute') settings.mute = v;
      else if (k === 'motionBlur' || k === 'bloom' || k === 'traffic') settings[k] = +v;
      else settings[k] = v;
      if (k === 'traffic' && world && world.traffic) world.traffic.setActive(settings.traffic);
      if (k === 'quality' || k === 'time' || k === 'weather' || k === 'reset') { if (k === 'quality') Q = QUALITY[v]; applyEnvironment(); }
      saveSettings();
    },
  });
  menus.setOptions(settings);
  menus.setCar(carIdx);
  menus.setMode(mode);
  menus.setWing(wing);
  initHud();
  // quality/option select defaults
  $('optQuality').value = settings.quality; $('optTime').value = settings.time; $('optWeather').value = settings.weather;
}
function updateGarage() {
  const spec = CARS[carIdx];
  $('gClass').textContent = CLASS_TUNING[spec.cls].label + ' CLASS';
  $('gName').textContent = spec.name;
  $('gBlurb').textContent = spec.blurb;
  const e = spec.engine;
  const spec2 = [['Mass', spec.mass + ' kg'], ['Engine', e.type === 'ev' ? 'Electric' : `${e.cyl}-cyl ${e.type.toUpperCase()}`], ['Peak torque', e.peakTorque + ' Nm'], ['Redline', e.redline + ' rpm'], ['Wheelbase', spec.wheelbase.toFixed(2) + ' m'], ['Drive', 'RWD']];
  $('gSpecs').innerHTML = spec2.map(([k, v]) => `<div class="spec"><span>${k}</span><b>${v}</b></div>`).join('');
}

// ---------- frame loop
const _v = new THREE.Vector3(), _look = new THREE.Vector3();
let fpsAcc = 0, fpsN = 0, fpsLast = performance.now(), smoothFov = 62, nitroFx = 0, lastMph = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dtReal = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  input.poll();
  simTime += dtReal;
  U.uTime.value = simTime;
  if (input.tap('Escape') || input.tap('KeyP')) {
    if (running) pause(!paused);
    else if (document.querySelector('#s-garage.active')) { showScreen('s-cars'); }
  }
  if (input.tap('KeyC') && running) cam.mode = cam.mode === 'chase' ? 'hood' : cam.mode === 'hood' ? 'chase' : 'chase';
  if (input.tap('KeyQ') && running && session && session.wing.ready && !paused) session.activateWing();

  try {
    if (running && !paused && session) stepSession(dtReal);
    else if (carInst && cam.mode === 'garage') garageCamera(dtReal, now);
  } catch (err) {
    // Surface the error instead of freezing silently: stop the run and show the message on screen.
    console.error(err);
    running = false; showHud(false);
    $('menu').style.pointerEvents = 'auto';
    showScreen('s-title');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;top:14%;left:50%;transform:translateX(-50%);z-index:70;white-space:pre-wrap;max-width:80vw;pointer-events:auto;background:rgba(40,8,12,.92);border:1px solid #ff4a4a;color:#ffd0d0;padding:14px 18px;border-radius:12px;font:600 14px ui-monospace,Menlo,Consolas,monospace;';
    box.textContent = 'Run stopped by an error:\n' + (err && err.message ? err.message : String(err));
    document.body.appendChild(box);
  }
  post && post.update({ speedFactor: session ? clamp((session.p.vx || 0) / 60, 0, 1) : 0, fogCol: new THREE.Color(0x101828), fogDensity: WEATHER[settings.weather].fog, day: light ? light.day ?? 0 : 0, grade: { lift: [0.02, 0.02, 0.05], gain: [1.02, 1.0, 1.05], sat: 1.08, contrast: 1.06, vignette: 0.35, exposure: 1.0 }, time: simTime, heat: 0, aperture: 0.6, focus: 12, nitro: nitroFx });
  if (light) light.update();
  if (weather) weather.update(dtReal, camera.position, _v.set(0, 0, 0), simTime, Q);
  if (sky && sky.mat) sky.mat.uniforms.uCamPos.value.copy(camera.position);
  post ? post.render() : renderer.render(scene, camera);

  // FPS overlay
  fpsAcc += dtReal; fpsN++;
  if (fpsAcc > 0.5) {
    if (settings.fps) { $('fps').classList.remove('hidden'); $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps · ${renderer.info.render.calls} draw · ${renderer.info.memory.textures} tex`; }
    else $('fps').classList.add('hidden');
    fpsAcc = 0; fpsN = 0;
  }
}

function stepSession(dt) {
  // fixed-step physics for stability
  const sub = Math.ceil(dt / (1 / 120));
  const h = dt / sub;
  const sInput = input.axes();
  const ts = sInput.speedbreaker ? 0.4 : 1;
  let snap = null;
  for (let i = 0; i < sub; i++) {
    const dtS = h * ts;
    snap = session.update(dtS, { ...sInput, tapWing: false }, ts);
  }
  if (!snap) return;
  // mirror physics to the car model
  const p = session.p;
  if (carInst) {
    const g = world.groundAt(p.x, p.z);
    carInst.root.position.set(p.x, (p.y ?? g) - 0.02, p.z);
    carInst.root.rotation.set(0, Math.PI / 2 - p.psi, 0, 'YXZ');   // physics forward=(cos psi, sin psi) -> three rotation.y
    // wheel spin and steer
    const spin = (p.vx || 0) / (carInst.spec.wheelR || 0.34);
    for (const w of carInst.wheels) {
      if (!w.pivot) continue;
      w.pivot.rotation.x += spin * dt * (w.spinSign || 1);
    }
    const steerAngle = (p.steerAngle ?? 0);
    carInst.wheels.forEach(w => { if (w.name && /F[LR]/i.test(w.name) && w.pivot) w.pivot.rotation.y = steerAngle; });
  }
  // chase camera
  const mph = snap.mph;
  const behind = carInst ? 8.5 + clamp(mph / 40, 0, 2.5) : 8.5;
  const cx = Math.cos(p.psi), cz = Math.sin(p.psi);   // physics forward
  const targetX = p.x - cx * behind, targetZ = p.z - cz * behind;
  const targetY = (p.y ?? 0) + 3.2 + clamp(mph / 120, 0, 1) * 0.6;
  if (cam.mode === 'hood') {
    camera.position.set(p.x + cx * 0.4, (p.y ?? 0) + 1.25, p.z + cz * 0.4);
    _look.set(p.x + cx * 30, (p.y ?? 0) + 1.1, p.z + cz * 30);
  } else {
    camera.position.lerp(_v.set(targetX, targetY, targetZ), 1 - Math.exp(-dtFrame(dt) * 10));
    _look.set(p.x + cx * 12, (p.y ?? 0) + 1.2, p.z + cz * 12);
  }
  camera.lookAt(_look);
  const wantFov = 62 + (session.p.nitroOn ? 12 : 0) + clamp((mph - 60) / 120, 0, 1) * 8;
  smoothFov += (wantFov - smoothFov) * Math.min(1, dt * 4);
  camera.fov = smoothFov; camera.updateProjectionMatrix();
  nitroFx += ((session.p.nitroOn ? 1 : 0) - nitroFx) * Math.min(1, dt * 6);
  // traffic
  if (world.traffic) world.traffic.update(dt, 0, _v.set(p.x, 0, p.z));
  // audio
  const wx = WEATHER[settings.weather];
  audio.updateEngine({ type: carInst.spec.engine.type, rpm: p.rpm, cyl: carInst.spec.engine.cyl || 6, throttle: sInput.throttle, boost: p.boost, nitro: sInput.nitro && p.nitroLeft > 0, speed: p.vx, slip: Math.abs(p.slipAngle), rain: wx.rain, wet: wx.wet }, dt);
  // HUD
  updateHud(snap, { spec: carInst.spec, mode, weather: settings.weather }, minimapSamples);
  if (session.p.nitroOn === undefined) session.p.nitroOn = false;
  if (!session.p.nitroOn && session.p.nitroLeft > 0 && sInput.nitro) session.p.nitroOn = true;
  if (!sInput.nitro) session.p.nitroOn = false;
  // telemetry sanity: never let speed go NaN
  if (!Number.isFinite(p.vx)) { p.vx = 0; p.vy = 0; }
  lastMph = mph;
  if (world.traffic) { /* ambient traffic already advanced */ }
}
function dtFrame(dt) { return dt; }

function garageCamera(dt, now) {
  const spec = CARS[carIdx];
  const t = now / 1000;
  const preset = cam.garagePreset || 'orbit';
  const r = spec.wheelbase * 2.4 + 2.2;
  const a = preset === 'spin' ? t * 0.35 : preset === 'front' ? Math.PI * 0.5 : preset === 'side' ? 0 : Math.sin(t * 0.2) * 0.5 + 0.4;
  if (carInst) {
    carInst.root.position.set(0, 0, 0); carInst.root.rotation.set(0, preset === 'spin' ? t * 0.35 : 0, 0);
  }
  camera.position.set(Math.cos(a) * r, 1.4 + (preset === 'orbit' ? Math.sin(t * 0.15) * 0.3 : 0.2), Math.sin(a) * r);
  camera.lookAt(0, 0.6, 0);
  camera.fov = 40; camera.updateProjectionMatrix();
}

// ---------- start
window.addEventListener('pointerdown', () => { audio.start(); }, { once: false });
init().catch(err => {
  console.error(err);
  $('loadText').textContent = 'Failed to start: ' + err.message;
});
