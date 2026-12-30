// HIGHWAY FLAT OUT — night highway speed game, single-file build.
// Rendering: CSM cascaded shadows, IBL from the live sky, raymarched clouds,
// depth-reprojection motion blur, colour grading, bloom, SSAO, DOF.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { bindThree, clamp, clamp01, lerp, smoothstep, deg } from './util.js';
import { CAR_TYPES, loadCarTemplate, decodeBase64, buildCarInstance, applySteering, applyWheelSpin, setFlame, setBrakeLight } from './cars.js';
import { Showroom } from './showroom.js';
import { SmokeSystem, SkidMarks } from './effects.js';
import { SkySystem, TIME_PRESETS, sunDirFor } from './sky.js';
import { Highway, ROAD_HALF, RAIL_OFF, LANE_W, LANES } from './track.js';
import { Weather, WEATHER } from './weather.js';
import { CarAudio } from './audio.js';
import { CarPhys, TrafficCar, CAR_CLASS, CLASSES } from './vehicle.js';

bindThree(THREE);
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------ graphics tiers
const TIERS = {
  LOW:    { label: 'LOW',    pr: 0.8,  shadow: 512,  bloom: 0.0, ssao: false, bokeh: false, blur: false, cascades: 3 },
  MEDIUM: { label: 'MEDIUM', pr: 1.0,  shadow: 1024, bloom: 0.45, ssao: false, bokeh: false, blur: true, cascades: 3 },
  HIGH:   { label: 'HIGH',   pr: 1.25, shadow: 2048, bloom: 0.7, ssao: false, bokeh: false, blur: true, cascades: 3 },
  ULTRA:  { label: 'ULTRA',  pr: 1.5,  shadow: 4096, bloom: 0.85, ssao: true, bokeh: true, blur: true, cascades: 3 },
};
const TIME_KEYS = Object.keys(TIME_PRESETS);
const WEATHER_KEYS = Object.keys(WEATHER);
const TIER_KEYS = Object.keys(TIERS);
const CAR_IDS = ['tidewater', 'tamarack', 'lumen', 'vesper', 'vane', 'aeris', 'noctis', 'sola', 'strata', 'forma', 'regalia'];

// ------------------------------------------------------------ renderer / scene
const canvas = document.createElement('canvas');
canvas.id = 'game';
document.body.prepend(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 4000);
const sky = new SkySystem();
scene.add(sky.mesh);
scene.fog = new THREE.FogExp2(0x1a2236, 0.0002);

// IBL: prefilter the live sky into an environment map (refreshed on time change)
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null, envDirty = true, envTimer = 0;
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(sky.mesh.geometry, sky.mesh.material));
function refreshEnv() {
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0, 1, 4000);
  scene.environment = envRT.texture;
  envDirty = false;
}

// hemisphere fill (sky/ground) that follows the time of day
const hemi = new THREE.HemisphereLight(0x6f86b4, 0x1a1410, 0.4);
scene.add(hemi);
let hemiBase = 0.4;

// ---- world: displaced terrain, road, rails, lamps, neon signs ---------------
const hw = new Highway(11);
const TEX = window.TEX || {};
const texLoader = new THREE.TextureLoader();
function bakedTex(name, srgb) {
  const t = texLoader.load(TEX[name]);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const terrainGeo = hw.buildTerrain(9000, 260);
{
  // terrain has no UVs: project world XZ onto the grass tile (one tile per 18 m)
  const pos = terrainGeo.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / 18; uv[i * 2 + 1] = pos.getZ(i) / 18; }
  terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const terrain = new THREE.Mesh(terrainGeo,
  new THREE.MeshStandardMaterial({ vertexColors: true, map: bakedTex('grass_albedo', true), roughness: 0.95, metalness: 0 }));
terrain.receiveShadow = true;
scene.add(terrain);

const roadMat = new THREE.MeshPhysicalMaterial({
  map: bakedTex('asphalt_albedo', true), normalMap: bakedTex('asphalt_normal', false),
  normalScale: new THREE.Vector2(0.8, 0.8), roughnessMap: bakedTex('asphalt_rough', false),
  roughness: 0.82, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.08, envMapIntensity: 1.0,
});
const road = new THREE.Mesh(hw.buildRoad(), roadMat);
road.position.y = 0.22;   // lift above the flattened terrain (avoid z-fighting)
road.receiveShadow = true;
scene.add(road);

const rails = hw.buildRails();
rails.posts.receiveShadow = true;
scene.add(rails.posts, rails.rail);
const lamps = hw.buildLamps();
scene.add(lamps.pole, lamps.head, lamps.glow, lamps.cones, lamps.pools);
const signs = hw.buildSigns();
scene.add(signs);

// ---- sun / moon with cascaded shadow maps --------------------------------
let csm = null;
function buildCSM() {
  const cam = camera;
  csm = new CSM({
    fade: true, maxFar: 700, cascades: 3, mode: 'practical', shadowMapSize: 2048,
    lightDirection: sunDirFor(TIME_PRESETS.midnight).negate(),
    camera: cam, parent: scene, lightIntensity: 1.5, lightNear: 1, lightFar: 2400, lightMargin: 240,
  });
  // patch the world materials for cascaded shadows (car bodies only cast)
  for (const m of [terrain.material, roadMat, rails.rail.material, rails.posts.material]) csm.setupMaterial(m);
  for (const l of csm.lights) l.castShadow = true;
}
buildCSM();

// ---- post processing -------------------------------------------------------
const _rtSize = renderer.getDrawingBufferSize(new THREE.Vector2());
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(_rtSize.x, _rtSize.y, {
  type: THREE.HalfFloatType,
  depthTexture: new THREE.DepthTexture(_rtSize.x, _rtSize.y, THREE.UnsignedIntType),
}));
// EffectComposer's clone shares the depth Source between both buffers, which
// makes the grade pass a framebuffer feedback loop (world renders black).
// Give the second buffer its own depth texture.
function splitComposerDepth() {
  composer.renderTarget2.depthTexture = new THREE.DepthTexture(_rtSize.x, _rtSize.y, THREE.UnsignedIntType);
}
splitComposerDepth();
composer.addPass(new RenderPass(scene, camera));

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    uTime: { value: 0 }, uAmt: { value: 0 }, uRep: { value: new THREE.Matrix4() },
    uInvVP: { value: new THREE.Matrix4() }, uCarI: { value: new THREE.Matrix4() },
    uBox: { value: new THREE.Vector3(1.5, 1.0, 3.0) }, uCA: { value: 0 },
    uGrade: { value: new THREE.Vector3(0, 0, 0) }, uWet: { value: 0 }, uBoost: { value: 0 },
    uVig: { value: 0.55 }, uGrain: { value: 0.02 }, uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse, tDepth;
    uniform float uTime, uAmt, uCA, uWet, uBoost, uVig, uGrain;
    uniform mat4 uRep, uInvVP, uCarI;
    uniform vec3 uBox, uGrade;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 worldAt(vec2 uv, float d) {
      vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      return h.xyz / h.w;
    }
    bool isCar(vec3 w) {
      vec3 l = abs((uCarI * vec4(w, 1.0)).xyz - vec3(0.0, 0.8, 0.0));
      return all(lessThan(l, uBox));
    }
    void main() {
      vec2 uv = vUv;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      // per-object-style motion blur: reprojection of every pixel through last
      // frame's view-projection, car masked out so it stays sharp
      float d0 = texture2D(tDepth, uv).x;
      if (uAmt > 0.004 && d0 < 0.99995) {
        vec3 w0 = worldAt(uv, d0);
        if (!isCar(w0)) {
          vec4 pc = uRep * vec4(uv * 2.0 - 1.0, d0 * 2.0 - 1.0, 1.0);
          vec2 vel = (uv - (pc.xy / pc.w * 0.5 + 0.5)) * uAmt;
          float vl = length(vel);
          if (vl > 0.0006) {
            vel *= min(1.0, (0.030 + uBoost * 0.022) / vl);
            float j = hash(gl_FragCoord.xy + fract(uTime) * 13.7);
            vec3 acc = col; float n = 1.0;
            for (int i = 0; i < 10; i++) {
              vec2 su = uv + vel * ((float(i) + j) / 10.0 - 0.5);
              float sd = texture2D(tDepth, su).x;
              if (isCar(worldAt(su, sd))) continue;
              acc += texture2D(tDiffuse, su).rgb;
              n += 1.0;
            }
            col = acc / n;
          }
        }
      }
      // chromatic aberration (nitrous, impacts) — radial split from the centre
      vec2 c = uv - 0.5;
      if (uCA > 0.001) {
        col.r = texture2D(tDiffuse, uv + c * uCA).r;
        col.b = texture2D(tDiffuse, uv - c * uCA).b;
      }
      // colour grade: contrast + saturation, lift/gain tint, wet-road sheen
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.18 + uWet * 0.05);
      col = pow(max(col, 0.0), vec3(0.97));
      col += (1.0 - smoothstep(0.0, 0.4, luma)) * uGrade;      // shadow tint
      col *= 1.0 + smoothstep(0.55, 1.2, luma) * vec3(0.03, 0.0, -0.02);
      float vig = smoothstep(1.0, 0.35, distance(uv, vec2(0.5)) * 1.25);
      col *= mix(1.0 - uVig, 1.0, vig);
      col += (hash(uv * uRes + fract(uTime) * 9.0) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
const ssaoPass = new SSAOPass(scene, camera, innerWidth, innerHeight);
composer.addPass(ssaoPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 0.82);
composer.addPass(bloomPass);
const bokehPass = new BokehPass(scene, camera, { focus: 12, aperture: 0.00055, maxblur: 0.005 });
composer.addPass(bokehPass);
composer.addPass(new OutputPass());
const _vpMat = new THREE.Matrix4(), prevVP = new THREE.Matrix4();
let prevVPReady = false;

// ---- systems ---------------------------------------------------------------
const weather = new Weather(scene, null);
const audio = new CarAudio();
const smoke = new SmokeSystem(900);
const skids = new SkidMarks(500);
scene.add(smoke.points, skids.mesh);
const sparksGeo = new THREE.BufferGeometry();
weather.audio = audio;

// ------------------------------------------------------------ settings & state
const prefs = (() => { try { return JSON.parse(localStorage.getItem('hfo-prefs') || '{}'); } catch (e) { return {}; } })();
const S = {
  car: prefs.car && CAR_IDS.includes(prefs.car) ? prefs.car : 'vane',
  tier: prefs.tier && TIERS[prefs.tier] ? prefs.tier : 'MEDIUM',
  time: prefs.time && TIME_PRESETS[prefs.time] ? prefs.time : 'midnight',
  weather: prefs.weather && WEATHER[prefs.weather] ? prefs.weather : 'clear',
  drift: !!prefs.drift,
  cam: 'chase',
};
let state = 'menu';            // menu | play | paused | over
let templates = {};
let player = null;             // { phys, group, inst }
let traffic = [];
let camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camInit = false, camVelOff = 0;
let fovPunch = 0, shake = 0, flash = 0, caOn = 0, lastTime = performance.now();
let time = 0, accum = 0, paused = false, steerIn = 0, runStart = 0;
let bannerT = 0, bannerText = '';
let topRecord = +(localStorage.getItem('hfo-top') || 0);
let driftTotal = 0, multCur = 1, hitCool = 0;
const keys = {};
const padState = { throttle: 0, brake: 0, steer: 0, nitro: false, sb: false };
let lastRumble = 0;

// ------------------------------------------------------------ car building
function attachCar(id, tint, isPlayer) {
  const t = templates[id];
  const cfg = CAR_TYPES[id];
  const inst = buildCarInstance(t, tint, { spots: isPlayer });
  const group = new THREE.Group();
  const tilt = new THREE.Group();
  const orient = new THREE.Group();
  orient.rotation.y = cfg.orientY;
  orient.add(inst.group);
  tilt.add(orient);
  group.add(tilt);
  return { group, inst };
}

function spawnPlayer() {
  if (player) scene.remove(player.group);
  const { group, inst } = attachCar(S.car, CAR_TYPES[S.car].defaultTint, true);
  scene.add(group);
  const phys = new CarPhys(S.car, CAR_TYPES[S.car].kmh);
  phys.driftMode = S.drift;
  phys.onNitroStart = () => { audio.nitroStart(); fovPunch = Math.max(fovPunch, 0.5); caOn = 1; };
  player = { phys, group, inst };
  audio.setCharacter(CAR_TYPES[S.car].engine, 1 + CAR_IDS.indexOf(S.car), POWERTRAIN_OF(S.car));
  resetRace();
}
function POWERTRAIN_OF(id) { return ({ tidewater: 'turbo', vesper: 'turbo', noctis: 'turbo', strata: 'turbo', tamarack: 'super', regalia: 'super', lumen: 'ev' })[id] || 'na'; }

function spawnTraffic() {
  for (const t of traffic) scene.remove(t.group);
  traffic = [];
  const rnd = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let i = 0; i < 16; i++) {
    const id = CAR_IDS[i % CAR_IDS.length];
    const { group } = attachCar(id, CAR_TYPES[id].defaultTint, false);
    group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const lane = i % LANES;
    const car = new TrafficCar(hw, lane, 22 + rnd() * 14, (i + 1) * (hw.L / 17), id);
    car.group = group;
    scene.add(group);
    traffic.push(car);
  }
}

function resetRace() {
  const p = player.phys;
  const a = hw.at(40, {});
  const lat = (-LANES / 2 + 0.5 + 1) * LANE_W;   // lane 2 from the left
  p.x = a.x - Math.cos(a.hd) * lat; p.z = a.z + Math.sin(a.hd) * lat;
  p.h = a.hd; p.vx = 0; p.vy = 0; p.r = 0; p.y = a.y;
  p.nitroCharges = 3; p.nitroT = 0; p.sbLeft = 6; p.score = 0;
  p.driftScore = 0; p.topSpeed = 0; p.distance = 0;
  camInit = false; driftTotal = 0; runStart = time;
  smoke.points.visible = true;
}

// ------------------------------------------------------------ environment / weather / time
function applyTime(key) {
  S.time = key;
  sky.setTime(TIME_PRESETS[key]);
  csm.lightDirection.copy(sky.sunDir).negate();
  csm.update?.();
  const night = TIME_PRESETS[key].night;
  hemiBase = lerp(0.9, 0.22, night);
  hemi.intensity = hemiBase;
  hemi.color.setRGB(lerp(0.85, 0.42, night), lerp(0.9, 0.5, night), lerp(0.95, 0.8, night));
  for (const l of csm.lights) {
    l.intensity = lerp(3.0, 0.5, night);
    l.color.setRGB(lerp(1.0, 0.55, night), lerp(0.97, 0.66, night), lerp(0.88, 1.0, night));
  }
  envDirty = true;
  banner(TIME_PRESETS[key].label);
  savePrefs();
}

function applyTier(key) {
  S.tier = key;
  const t = TIERS[key];
  const pr = Math.min(devicePixelRatio || 1, t.pr);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  splitComposerDepth();
  resizeAll();
  for (const l of csm.lights) {
    l.shadow.mapSize.set(t.shadow, t.shadow);
    if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
  }
  bloomPass.strength = t.bloom;
  ssaoPass.enabled = t.ssao;
  bokehPass.enabled = t.bokeh;
  savePrefs();
}

function applyWeather(key) {
  S.weather = key;
  weather.setType(key);
  banner(WEATHER[key].label);
  savePrefs();
}

function savePrefs() {
  try { localStorage.setItem('hfo-prefs', JSON.stringify({ car: S.car, tier: S.tier, time: S.time, weather: S.weather, drift: S.drift })); } catch (e) { /* private mode */ }
}

function banner(text, t = 1.6) { bannerText = text; bannerT = t; }

// ------------------------------------------------------------ resize
function resizeAll() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  ssaoPass.setSize?.(w, h);
  bloomPass.setSize(w, h);
  bokehPass.setSize?.(w, h);
  gradePass.uniforms.uRes.value.set(w, h);
  showroom?.resize(w, h);
}
addEventListener('resize', resizeAll);

// ------------------------------------------------------------ input
addEventListener('keydown', (e) => {
  audio.init();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (state === 'menu') {
    if (e.code === 'Enter') startRun();
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyC') { S.cam = S.cam === 'chase' ? 'hood' : 'chase'; banner(S.cam === 'chase' ? 'CHASE CAM' : 'HOOD CAM', 1); }
  if (e.code === 'KeyQ' && player) { S.drift = !S.drift; player.phys.driftMode = S.drift; banner(S.drift ? 'DRIFT MODE ON' : 'DRIFT MODE OFF', 1.2); savePrefs(); }
  if (e.code === 'KeyT') applyTime(TIME_KEYS[(TIME_KEYS.indexOf(S.time) + 1) % TIME_KEYS.length]);
  if (e.code === 'KeyG') applyTier(TIER_KEYS[(TIER_KEYS.indexOf(S.tier) + 1) % TIER_KEYS.length]);
  if (e.code === 'KeyY') applyWeather(WEATHER_KEYS[(WEATHER_KEYS.indexOf(S.weather) + 1) % WEATHER_KEYS.length]);
  if (e.code === 'KeyM') audio.setMuted(!audio.muted);
  if (e.code === 'KeyR' && player) { resetRace(); banner('RESET', 0.8); }
  if (e.code === 'KeyE' && state === 'play') endRun();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function gatherInput(dt) {
  const gp = readGamepad();
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  const steerT = (right ? 1 : 0) - (left ? 1 : 0);
  // keyboard steering eases in and self-centres
  const rate = steerT === 0 ? 4.5 : 3.0;
  steerIn += clamp(steerT - steerIn, -rate * dt, rate * dt);
  const steer = gp && Math.abs(gp.steer) > 0.08 ? gp.steer : steerIn;
  return {
    throttle: Math.max(keys.ArrowUp || keys.KeyW ? 1 : 0, gp ? gp.throttle : 0),
    brake: Math.max(keys.ArrowDown || keys.KeyS ? 1 : 0, gp ? gp.brake : 0),
    steer,
    nitro: !!(keys.ShiftLeft || keys.ShiftRight || (gp && gp.nitro)),
    sb: !!(keys.Space || (gp && gp.sb)),
  };
}
function readGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[0];
  if (!gp) return null;
  const ax = gp.axes[0] || 0;
  return {
    steer: Math.abs(ax) < 0.12 ? 0 : ax,
    throttle: gp.buttons[7] ? gp.buttons[7].value : 0,
    brake: gp.buttons[6] ? gp.buttons[6].value : 0,
    nitro: !!(gp.buttons[0] && gp.buttons[0].pressed),
    sb: !!(gp.buttons[1] && gp.buttons[1].pressed),
  };
}

// ------------------------------------------------------------ run flow
function startRun() {
  audio.init();
  if (audio.ctx?.state === 'suspended') audio.ctx.resume();
  state = 'play';
  paused = false;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  resetRace();
  banner('GO!', 1.2);
  audio.beep(1175, 0.3, 0.24);
}
function togglePause() {
  if (state === 'play') { state = 'paused'; $('pause').classList.remove('hidden'); }
  else if (state === 'paused') { state = 'play'; $('pause').classList.add('hidden'); }
}
function toMenu() {
  state = 'menu';
  $('menu').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('over').classList.add('hidden');
  refreshMenuUI();
}
function endRun() {
  state = 'over';
  const p = player.phys;
  const top = Math.round(p.topSpeed * 3.6);
  if (top > topRecord) { topRecord = top; localStorage.setItem('hfo-top', String(top)); }
  $('overStats').textContent = `TOP ${Math.round(p.topSpeed * 2.23694)} MPH · ${(p.distance / 1000).toFixed(2)} KM · DRIFT ${Math.round(driftTotal)}`;
  $('over').classList.remove('hidden');
}

// ------------------------------------------------------------ physics step
const _f = [0, 0], _R = [0, 0];
function physicsStep(dt, input) {
  const p = player.phys;
  p.step(dt, input);
  p.move(dt);

  // road projection: lateral offset decides grip, rails and the rumble strip
  const pr = hw.project(p.x, p.z, p.sIdx ?? 0);
  p.s = pr.s; p.lat = pr.lat; p.sIdx = pr.idx;
  p.y = pr.y + 0.25;             // road ribbon sits at +0.25 (see road.position.y + vertex offset)
  p.offroad = Math.abs(p.lat) > ROAD_HALF;

  // guardrails: bounce back in, lose speed, thud
  const limit = RAIL_OFF - 0.55;
  if (Math.abs(p.lat) > limit) {
    const side = Math.sign(p.lat);
    const over = Math.abs(p.lat) - limit;
    // left normal (-cos h, sin h), side>0 means left
    p.x -= -Math.cos(pr.hd) * over * side;
    p.z -= Math.sin(pr.hd) * over * side;
    const impact = Math.abs(p.vx);
    p.vx = -side * Math.max(2.5, impact * 0.35);
    p.vy *= 0.975;
    if (hitCool <= 0 && impact > 2) {
      audio.thud(clamp01(impact / 22));
      shake = Math.max(shake, clamp01(impact / 25));
      fovPunch = Math.max(fovPunch, 0.2 * clamp01(impact / 15));
      hitCool = 0.25;
      explodeSparks(p.x, p.y + 0.5, p.z, side);
    }
  }
  hitCool -= dt;

  // traffic collisions (oriented box test in the traffic car's frame)
  let mult = 1;
  for (const t of traffic) {
    const dx = p.x - t.x, dz = p.z - t.z;
    const fx = Math.sin(t.h), fz = Math.cos(t.h), rx = Math.cos(t.h), rz = -Math.sin(t.h);
    const along = dx * fx + dz * fz, across = dx * rx + dz * rz;
    if (Math.abs(along) < 6 && Math.abs(across) < 4) {
      const proximity = 1 - clamp01((Math.hypot(along, across) - 2.4) / 4);
      mult = Math.max(mult, 1 + proximity * 2);
    }
    if (Math.abs(along) < 2.6 && Math.abs(across) < 1.25) {
      const rel = p.vy - t.v;
      if (hitCool <= 0) {
        audio.thud(clamp01(Math.abs(rel) / 25));
        shake = Math.max(shake, 0.6);
        fovPunch = Math.max(fovPunch, 0.35);
        hitCool = 0.35;
        explodeSparks(p.x, p.y + 0.6, p.z, across > 0 ? 1 : -1);
      }
      // push out along the across axis and shed speed
      const push = across > 0 ? 1.25 - across : -(1.25 + across);
      p.x += rx * push; p.z += rz * push;
      p.vy = Math.min(p.vy, t.v + 1) * 0.85;
      p.vx += Math.sign(across || 1) * 2.2;
    }
  }

  // score: drift bonus = speed × slip angle × proximity multiplier
  multCur = lerp(multCur, mult, 0.2);
  if (p.drifting && S.drift) {
    const add = p.kmh * deg(Math.abs(p.beta)) * multCur * dt * 0.02;
    p.driftScore += add; driftTotal += add;
  }
  // effects: tyre smoke + skid marks when sliding or spinning up
  if (p.drifting || (input.throttle > 0.8 && p.speedMS < 14)) {
    if (Math.random() < 0.5) {
      const rx2 = Math.cos(p.h), rz2 = -Math.sin(p.h);
      for (const side of [-1, 1]) {
        smoke.spawn(p.x + rx2 * 0.8 * side - Math.sin(p.h) * 1.5, p.y + 0.3, p.z + rz2 * 0.8 * side - Math.cos(p.h) * 1.5,
          0, 1.0, 0, 1.6, 2.6, 0);
      }
    }
    if (p.drifting) skids.place(p.x, p.y + 0.05, p.z, p.h, 1.1);
  }
  // traffic update (independent of player)
  for (const t of traffic) t.step(dt);
  if (p.speedMS > 0 && p.kmh > 1) {
    // engine gets a gearshift blip when the cosmetic gear changes
    if (p._gear !== undefined && p._gear !== p.gear) audio.shift();
    p._gear = p.gear;
  }
  // spark-free bounds: never let a car get stuck with huge speed on the rails
  p.vx = clamp(p.vx, -30, 30);
}

const sparkPts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
  color: 0xffb070, size: 0.18, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
}));
sparkPts.frustumCulled = false;
sparkPts.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
scene.add(sparkPts);
let sparks = [];
function explodeSparks(x, y, z, side) {
  for (let i = 0; i < 16; i++) {
    sparks.push({ x, y, z, vx: rnd2() * 8 - side * 3, vy: 2 + rnd2() * 6, vz: rnd2() * 8, life: 0.5 + rnd2() * 0.4 });
  }
}
const rnd2 = () => Math.random();
function updateSparks(dt) {
  sparks = sparks.filter((s) => (s.life -= dt) > 0);
  const arr = new Float32Array(sparks.length * 3);
  sparks.forEach((s, i) => {
    s.vy -= 16 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if (s.y < 0) { s.y = 0; s.vy *= -0.3; }
    arr[i * 3] = s.x; arr[i * 3 + 1] = s.y; arr[i * 3 + 2] = s.z;
  });
  sparkPts.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  sparkPts.visible = sparks.length > 0;
}

// ------------------------------------------------------------ camera
function updateCamera(dt, p) {
  const sp = clamp01(p.kmh / CAR_TYPES[S.car].kmh);
  const f = [Math.sin(p.h), Math.cos(p.h)];
  let wantOff = 0;
  if (p.speedMS > 5 && p.vy > 2) {
    // world velocity direction: vy*f + vx*R with f=(sin h, cos h), R=(cos h, -sin h)
    const wx = p.vy * f[0] + p.vx * Math.cos(p.h), wz = p.vy * f[1] - p.vx * Math.sin(p.h);
    let dYaw = Math.atan2(wx, wz) - p.h;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    wantOff = clamp(dYaw, -0.6, 0.6) * 0.42;
  }
  camVelOff += (wantOff - camVelOff) * (1 - Math.exp(-dt * (4 + sp * 4)));
  const yaw = p.h + camVelOff;
  let pos, look, fov;
  if (S.cam === 'chase') {
    const dist = 9.2 + sp * 2.4, hgt = 2.8 + sp * 0.3;
    const tx = p.x - Math.sin(yaw) * dist, tz = p.z - Math.cos(yaw) * dist;
    pos = new THREE.Vector3(tx, p.y + hgt, tz);
    look = new THREE.Vector3(p.x + Math.sin(p.h) * (9 + sp * 6), p.y + 1.0, p.z + Math.cos(p.h) * (9 + sp * 6));
    fov = 58 + sp * 22;
  } else {
    pos = new THREE.Vector3(p.x + Math.sin(p.h) * 0.5, p.y + 1.25, p.z + Math.cos(p.h) * 0.5);
    look = new THREE.Vector3(p.x + Math.sin(p.h) * 20, p.y + 1.0, p.z + Math.cos(p.h) * 20);
    fov = 72 + sp * 12;
  }
  if (!camInit) { camPos.copy(pos); camLook.copy(look); camInit = true; }
  const k = 1 - Math.exp(-dt * (S.cam === 'chase' ? 5.5 : 14));
  camPos.lerp(pos, k);
  camLook.lerp(look, 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos);
  // impact shake (trauma²) + road roughness shake when offroad
  const sh = (shake * shake + (p.offroad ? 0.02 : 0) + sp * 0.002) * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1);
  const t = time * 37;
  camera.position.x += Math.sin(t * 1.1) * sh * 0.4;
  camera.position.y += Math.sin(t * 1.7 + 2) * sh * 0.3;
  camera.up.set(0, 1, 0);
  camera.lookAt(camLook);
  camera.rotation.z += Math.sin(t * 0.93) * sh * 0.02;
  shake = Math.max(0, shake - dt * 2.6);
  // FOV: speed + nitrous widening + impact punch (decays)
  fovPunch *= Math.exp(-dt / 0.2);
  const nitroW = p.nitroT > 0 ? 8 : 0;
  camera.fov = lerp(camera.fov, fov + nitroW + fovPunch * 10, 1 - Math.exp(-dt * 6));
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------ HUD
const hud = {
  speed: $('speed'), gear: $('gear'), nitro: $('nitro'), sb: $('sbBar'), sbWrap: $('sbWrap'),
  drift: $('drift'), mult: $('mult'), top: $('top'), dist: $('dist'), wx: $('wx'), tm: $('tm'), tier: $('tierTag'), banner: $('banner'),
  rpm: $('rpmBar'), sbHint: $('sbHint'), nitroBottles: $('nitroBottles'),
};
function updateHUD(p) {
  hud.speed.textContent = String(Math.round(p.speedMS * 2.23694)).padStart(3, '0');
  hud.gear.textContent = p.speedMS < 1.5 ? 'N' : String(p.gear);
  hud.rpm.style.width = `${Math.round(p.rpm * 100)}%`;
  hud.nitroBottles.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const b = document.createElement('i');
    if (i < p.nitroCharges) b.className = 'on';
    hud.nitroBottles.appendChild(b);
  }
  hud.sb.style.width = `${Math.round((p.sbLeft / 6) * 100)}%`;
  hud.sbWrap.classList.toggle('active', p.sbActive);
  hud.drift.textContent = S.drift ? `DRIFT ${Math.round(driftTotal)}` : `TOP ${Math.round(topRecord)} KM/H`;
  hud.mult.textContent = S.drift && p.drifting ? `×${multCur.toFixed(1)}` : '';
  hud.top.textContent = `TOP ${Math.round(p.topSpeed * 2.23694)} MPH`;
  hud.dist.textContent = `${(p.distance / 1000).toFixed(2)} KM`;
  hud.wx.textContent = `${WEATHER[S.weather].label} · ${TIME_PRESETS[S.time].label}`;
  hud.tm.textContent = `${TIERS[S.tier].label}`;
  hud.tier.textContent = `${CAR_TYPES[S.car].name}  ·  ${CLASSES[CAR_CLASS[S.car]].label}`;
  hud.nitro.classList.toggle('active', p.nitroT > 0);
  hud.sbHint.classList.toggle('active', p.sbActive);
  if (bannerT > 0) { hud.banner.textContent = bannerText; hud.banner.classList.add('show'); }
  else hud.banner.classList.remove('show');
}

// ------------------------------------------------------------ render
const _tmp = new THREE.Vector3();
function renderFrame(dt) {
  // weather → sky, fog, road wetness, audio
  const wx = weather.update(dt, camera.position, camera.fov, innerHeight);
  sky.update(dt, wx.cover, wx.storm);
  sky.uniforms.uFlash.value = wx.flash;
  scene.fog.density = wx.fog;
  const fc = sky.fogColor(new THREE.Color());
  scene.fog.color.copy(fc);
  roadMat.roughness = lerp(0.82, 0.18, wx.wet);
  roadMat.clearcoat = wx.wet * 0.7;
  roadMat.color.setRGB(lerp(1, 0.86, wx.snow), lerp(1, 0.9, wx.snow), lerp(1, 0.95, wx.snow));
  roadMat.envMapIntensity = lerp(0.9, 1.4, wx.wet);
  hemi.intensity = hemiBase * (1 + wx.flash * 0.6);
  if (envDirty || (envTimer += dt) > 6) { envTimer = 0; refreshEnv(); }

  // motion blur uniforms (reprojection of this frame's VP through last frame's)
  camera.updateMatrixWorld();
  _vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const t = TIERS[S.tier];
  const spNorm = player ? clamp01(player.phys.kmh / 230) : 0;
  const blurOn = state === 'play' && t.blur && spNorm > 0.25 && S.cam === 'chase' && dt > 0.001 && dt < 0.06;
  const gate = blurOn ? smoothstep(0.25, 0.8, spNorm) : 0;
  if (gate > 0.02 && prevVPReady && player) {
    gradePass.uniforms.uInvVP.value.copy(_vpMat).invert();
    gradePass.uniforms.uRep.value.multiplyMatrices(prevVP, gradePass.uniforms.uInvVP.value);
    gradePass.uniforms.uAmt.value = clamp(0.011 / dt, 0.2, 1) * 0.7 * gate;
    player.group.updateMatrixWorld(true);
    gradePass.uniforms.uCarI.value.copy(player.group.matrixWorld).invert();
    gradePass.uniforms.uBox.value.set((CAR_TYPES[S.car].wid || 2.1) * 0.5 + 0.2, 1.05, (CAR_TYPES[S.car].len || 4.7) * 0.5 + 0.15);
  } else gradePass.uniforms.uAmt.value = 0;
  prevVP.copy(_vpMat);
  prevVPReady = blurOn;
  gradePass.uniforms.tDepth.value = composer.readBuffer.depthTexture;
  gradePass.uniforms.uTime.value = time;
  gradePass.uniforms.uWet.value = wx.wet;
  gradePass.uniforms.uCA.value = caOn * 0.006 + (player?.phys.nitroT > 0 ? 0.004 : 0);
  caOn = Math.max(0, caOn - dt * 2.2);
  gradePass.uniforms.uBoost.value = player && player.phys.nitroT > 0 ? 1 : 0;
  // grade tint follows time of day (cool shadows at night, warm dusk)
  const night = TIME_PRESETS[S.time].night;
  gradePass.uniforms.uGrade.value.set(lerp(0.01, 0.0, night), lerp(0.012, 0.02, night), lerp(0.02, 0.05, night));
  gradePass.uniforms.uVig.value = lerp(0.35, 0.6, night);

  ssaoPass.enabled = t.ssao;
  csm.update();
  csm.updateFrustums();
  if (!csm.frustums.length) csm.updateFrustums();
  composer.render(dt);
}

// ------------------------------------------------------------ frame
function frame(now) {
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (state === 'menu') {
    showroom?.update(rawDt);
    if (showroom) showroom.render(renderer);
    requestAnimationFrame(frame);
    return;
  }
  time += rawDt;
  if (state === 'play' && player) {
    const p = player.phys;
    const input = gatherInput(rawDt);
    const ts = input.sb && p.sbLeft > 0 ? 0.4 : 1;
    // physics at fixed 120 Hz; the world (and time) slows to 0.4 with speedbreaker
    accum += rawDt * ts;
    let n = 0;
    while (accum >= 1 / 120 && n < 12) {
      physicsStep(1 / 120, input);
      accum -= 1 / 120; n++;
    }
    if (n >= 12) accum = 0;
    p.score = p.driftScore;
    player.group.position.set(p.x, p.y, p.z);
    player.group.rotation.y = p.h;
    applySteering(player.inst, p.steerAng);
    const spin = p.distance / 0.34;
    applyWheelSpin(player.inst, [spin, spin, spin, spin]);
    setFlame(player.inst, input.throttle, p.nitroT > 0, time);
    setBrakeLight?.(player.inst, input.brake > 0);
    updateCamera(rawDt, p);
    audio.update({
      rpm: p.rpm, speed: clamp01(p.speedMS / p.topMS), slip: clamp01(Math.abs(p.beta) * 3),
      throttle: input.throttle, active: true, offroad: p.offroad,
      boost: p.powertrain === 'turbo' ? input.throttle * clamp01(p.speedMS / p.topMS) : (p.powertrain === 'super' ? input.throttle * 0.8 : 0),
      nitro: p.nitroT > 0, timeScale: ts, rain: weather.cur.rain,
    });
    if (input.throttle < 0.2 && p.powertrain === 'turbo' && p._wasThrottle > 0.6) audio.blowOff();
    p._wasThrottle = input.throttle;
    // traffic
    for (const tc of traffic) {
      tc.group.position.set(tc.x, tc.y, tc.z);
      tc.group.rotation.y = tc.h;
    }
    // smoke and sparks
    smoke.update(rawDt, innerHeight);
    updateSparks(rawDt);
    if (p.kmh > 240 && Math.random() < 0.02) banner('TOP SPEED', 0.9);
    updateHUD(p);
  } else if (state === 'paused') {
    // keep the frame alive
  } else if (state === 'over') {
    updateSparks(rawDt);
  }
  bannerT = Math.max(0, bannerT - rawDt);
  renderFrame(rawDt);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ menu / garage
let showroom = null;
function refreshMenuUI() {
  const id = S.car, c = CAR_TYPES[id];
  $('carName').textContent = c.name;
  $('carTag').textContent = c.tag;
  $('carClass').textContent = `${CLASSES[CAR_CLASS[id]].label} · ${CLASSES[CAR_CLASS[id]].note}`;
  $('carStats').textContent = `VMAX ${Math.round(c.kmh * 0.621)} MPH · ENGINE ${c.engine} · ${POWERTRAIN_OF(id).toUpperCase()}`;
  document.querySelectorAll('[data-group]').forEach((el) => {
    const g = el.dataset.group, v = el.dataset.value;
    const cur = g === 'time' ? S.time : g === 'weather' ? S.weather : g === 'tier' ? S.tier : null;
    el.classList.toggle('sel', cur === v);
  });
  $('driftToggle').classList.toggle('sel', S.drift);
  $('record').textContent = topRecord ? `TOP RECORD ${Math.round(topRecord * 0.621)} MPH` : 'NO RECORD YET';
}
function cycleCar(d) {
  const i = CAR_IDS.indexOf(S.car);
  S.car = CAR_IDS[(i + d + CAR_IDS.length) % CAR_IDS.length];
  if (templates[S.car]) showroom?.setCar(templates[S.car], CAR_TYPES[S.car].defaultTint);
  savePrefs();
  refreshMenuUI();
}

// ------------------------------------------------------------ boot
async function boot() {
  const cars = window.CAR_MODELS || {};
  $('loadMsg').textContent = 'Loading the collection…';
  for (const id of CAR_IDS) {
    templates[id] = await loadCarTemplate(decodeBase64(cars[id]), CAR_TYPES[id]);
    // car bodies receive environment light and cast shadows into the CSM maps
    templates[id].root.traverse((o) => { if (o.isMesh) { o.castShadow = !o.material.transparent; } });
  }
  $('loadMsg').textContent = '';
  showroom = new Showroom(renderer);
  showroom.attach(renderer.domElement, () => state === 'menu');
  showroom.setCar(templates[S.car], CAR_TYPES[S.car].defaultTint);
  spawnTraffic();
  spawnPlayer();
  applyTier(S.tier);
  applyTime(S.time);
  applyWeather(S.weather);
  resizeAll();
  refreshMenuUI();
  bindMenu();
  requestAnimationFrame(frame);
}

function bindMenu() {
  $('startBtn').addEventListener('click', () => startRun());
  $('garageLeft').addEventListener('click', () => cycleCar(-1));
  $('garageRight').addEventListener('click', () => cycleCar(1));
  $('driftToggle').addEventListener('click', () => { S.drift = !S.drift; if (player) player.phys.driftMode = S.drift; savePrefs(); refreshMenuUI(); });
  document.querySelectorAll('[data-group]').forEach((el) => el.addEventListener('click', () => {
    const g = el.dataset.group, v = el.dataset.value;
    if (g === 'time') applyTime(v);
    if (g === 'weather') applyWeather(v);
    if (g === 'tier') applyTier(v);
    refreshMenuUI();
  }));
  $('resumeBtn').addEventListener('click', togglePause);
  $('menuBtn').addEventListener('click', toMenu);
  $('againBtn').addEventListener('click', () => { $('over').classList.add('hidden'); startRun(); });
  $('overMenu').addEventListener('click', toMenu);
}

boot();
