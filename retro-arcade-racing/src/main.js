// SUNSET COAST GRAND PRIX — retro arcade racing in a single HTML file.
// Three.js (bundled by esbuild) + the player's full 11-car Car Design Studio
// collection (meshopt-compressed GLBs) embedded as base64 by build.py.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { bindThree, clamp, clamp01, lerp, smoothstep } from './util.js';
import { TrackWorld } from './track.js';
import { createSky } from './sky.js';
import {
  CAR_TYPES, tintsFor, loadCarTemplate, buildCarInstance, decodeBase64,
  setPopups, setLights, setBrakeLight, applySteering, applyWheelSpin, setFlame,
} from './cars.js';
import { SmokeSystem, SparkSystem, SkidMarks } from './effects.js';
import { RaceAudio } from './audio.js';
import { Showroom } from './showroom.js';

bindThree(THREE);
const $ = (id) => document.getElementById(id);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ordinal = (n) => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
function fmtTime(t) {
  if (!isFinite(t) || t == null) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xf3dcb4, 0.00042);
const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.3, 7000);
camera.position.set(0, 8, 0);

const sky = createSky(renderer);
scene.environment = sky.environment;
scene.add(sky.dome);
scene.add(sky.sun);
scene.add(sky.sun.target);
scene.add(sky.hemi);

const audio = new RaceAudio();
const smoke = new SmokeSystem(1100);
const sparks = new SparkSystem(320);
const skids = new SkidMarks(520);
scene.add(smoke.points, sparks.points, skids.mesh);

// ---------------------------------------------------------------- post FX
// The composer's buffers carry a DepthTexture so the grade pass can do real
// camera motion blur via depth reprojection (technique from the reference
// open-world driver). The grade pass runs FIRST after RenderPass: it reads the
// scene colour + depth from readBuffer and writes to the other buffer, so the
// depth texture is never sampled while its framebuffer is bound (no feedback
// loop), regardless of how later passes swap buffers.
const _rtSize = renderer.getDrawingBufferSize(new THREE.Vector2());
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(_rtSize.x, _rtSize.y, {
  type: THREE.HalfFloatType,
  depthTexture: new THREE.DepthTexture(_rtSize.x, _rtSize.y, THREE.UnsignedIntType),
}));
// EffectComposer clones its render target, and RenderTarget.clone() shares the
// depth texture's Source, so both ping-pong buffers would write to the SAME GL
// depth texture. The grade pass samples depth while writing the other buffer,
// which WebGL rejects as a feedback loop (the world renders black). Give the
// second buffer its own depth texture so the two never alias.
function splitComposerDepth() {
  const rt = composer.renderTarget2;
  rt.depthTexture = new THREE.DepthTexture(_rtSize.x, _rtSize.y, THREE.UnsignedIntType);
}
splitComposerDepth();
composer.addPass(new RenderPass(scene, camera));

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },          // smoothed speed 0..1 (CPU-side gate state)
    uBoost: { value: 0 },
    uHaze: { value: 0 },
    uExA: { value: new THREE.Vector2(-10, -10) },
    uExB: { value: new THREE.Vector2(-10, -10) },
    uAspect: { value: innerWidth / innerHeight },
    // motion blur: reprojection (prevVP · invVP, computed in JS float64),
    // inverse view-projection for world reconstruction, player-car OBB mask
    uAmt: { value: 0 },
    uRep: { value: new THREE.Matrix4() },
    uInvVP: { value: new THREE.Matrix4() },
    uCarI: { value: new THREE.Matrix4() },
    uBox: { value: new THREE.Vector3(1.5, 1.0, 3.0) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse, tDepth;
    uniform float uTime, uBoost, uHaze, uAspect, uAmt;
    uniform vec2 uExA, uExB;
    uniform mat4 uRep, uInvVP, uCarI;
    uniform vec3 uBox;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // world position from screen uv + depth (inverse view-projection)
    vec3 worldAt(vec2 uv, float d) {
      vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      return h.xyz / h.w;
    }
    // player-car oriented box test: the car must stay razor sharp
    bool isCar(vec3 w) {
      vec3 l = abs((uCarI * vec4(w, 1.0)).xyz - vec3(0.0, 0.8, 0.0));
      return all(lessThan(l, uBox));
    }
    void main() {
      vec2 uv = vUv;
      // ---- heat haze: two rising plumes anchored at the exhaust tips -------
      // Nitro only (uHaze ramps to 0 otherwise). Each plume is a narrow column
      // that widens and fades as it rises, scrolling upward — like real heat
      // shimmer off the pipes, never a full-screen smear over the car.
      if (uHaze > 0.001) {
        vec2 off = vec2(0.0);
        for (int i = 0; i < 2; i++) {
          vec2 ex = (i == 0) ? uExA : uExB;
          vec2 d = (uv - ex) * vec2(uAspect, 1.0);
          float h = d.y;
          float body = smoothstep(-0.015, 0.02, h) * smoothstep(0.30, 0.05, h);
          float width = 0.030 + h * 0.17;
          float sway = sin(h * 26.0 - uTime * 9.0 + float(i) * 2.1) * 0.012;
          float lat = smoothstep(width, width * 0.25, abs(d.x + sway));
          float m = body * lat * uHaze * max(1.0 - h * 2.1, 0.15);
          off += vec2(sin(uv.y * 320.0 - uTime * 34.0 + float(i) * 2.1),
                      cos(uv.x * 260.0 + uTime * 27.0)) * 0.006 * m;
        }
        uv += off;
      }
      vec3 col = texture2D(tDiffuse, uv).rgb;
      // ---- motion blur: TRUE camera velocity via depth reprojection --------
      // Learned from the reference open-world driver: reproject this pixel's
      // world position through LAST frame's view-projection to get its screen
      // velocity, then blur along it (jittered taps). Forward speed produces a
      // natural radial streak from the focus of expansion; cornering smears
      // sideways — physically right, not a fake zoom. The player car's OBB is
      // masked out (also per-tap) so it stays razor sharp. uAmt is gated by
      // speed on the CPU and compensated by frame time so perceived blur is
      // constant across frame rates.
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
            // faint chromatic streak along the velocity while boosting
            float ca = uBoost * 0.35;
            if (ca > 0.01) {
              col.r = mix(col.r, texture2D(tDiffuse, uv + vel * ca).r, 0.5);
              col.b = mix(col.b, texture2D(tDiffuse, uv - vel * ca).b, 0.5);
            }
          }
        }
      }
      // colour grade: punchy saturation, teal shadows, warm highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.32);
      col += (1.0 - smoothstep(0.0, 0.45, luma)) * vec3(0.0, 0.020, 0.048);
      col += smoothstep(0.55, 1.25, luma) * vec3(0.055, 0.020, -0.032);
      col *= vec3(1.035, 1.0, 0.97);
      float vig = smoothstep(0.98, 0.36, distance(uv, vec2(0.5)));
      col *= mix(0.80, 1.0, vig);
      col += (hash(uv * vec2(1234.5, 987.6) + fract(uTime) * 7.0) - 0.5) * 0.020;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
const ssaoPass = new SSAOPass(scene, camera, innerWidth, innerHeight);
composer.addPass(ssaoPass);
const bokehPass = new BokehPass(scene, camera, { focus: 12.0, aperture: 0.00085, maxblur: 0.0062 });
composer.addPass(bokehPass);
composer.addPass(new OutputPass());
const _vpMat = new THREE.Matrix4(), prevVP = new THREE.Matrix4();
let prevVPReady = false, lastBlurCam = -1;

// ---------------------------------------------------------------- quality
// Smoothness-first tiers: SSAO only on ULTRA, DOF only HIGH+, pixel ratio
// capped well below native retina. Click the quality badge to cycle manually.
const QUALITY = [
  { name: 'PERFORMANCE', pr: 1.0, shadow: 1024, ssao: false, bokeh: false, clouds: 6 },
  { name: 'BALANCED', pr: 1.25, shadow: 1024, ssao: false, bokeh: false, clouds: 9 },
  { name: 'HIGH', pr: 1.5, shadow: 2048, ssao: false, bokeh: true, clouds: 12 },
  { name: 'ULTRA', pr: 1.75, shadow: 2048, ssao: true, bokeh: true, clouds: 16 },
];
function guessTier() {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|software/i.test(r)) return 0;
    if (/mali|adreno [345]\d\d|intel.*(uhd|hd graphics)/i.test(r)) return 0;
  } catch (e) { /* ignore */ }
  return (innerWidth < 760 && matchMedia('(pointer: coarse)').matches) ? 0 : 1;
}
let qualityTier = 1, userTier = 1;
function applyQuality(tier) {
  qualityTier = tier;
  const q = QUALITY[tier];
  const pr = Math.min(devicePixelRatio || 1, q.pr);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  splitComposerDepth();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  if (sky.sun.shadow.mapSize.x !== q.shadow) {
    sky.sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (sky.sun.shadow.map) { sky.sun.shadow.map.dispose(); sky.sun.shadow.map = null; }
  }
  ssaoPass.enabled = q.ssao;
  bokehPass.enabled = q.bokeh;
  sky.setCloudSteps(q.clouds);
  $('qualityBadge').textContent = `QUALITY ${q.name}${tier === userTier ? '' : ' (AUTO)'} · ${Math.round(fpsEMA)} FPS`;
}

// ---------------------------------------------------------------- game state
let mode = 'loading';           // loading | menu | countdown | race | paused | finished
let modeBeforePause = 'race';
let track = null;
let templates = {};
let cars = [];
let player = null;
let raceTime = 0;
let elapsed = 0;
let cdT = 0, cdLastNum = 99;
let goFlashUntil = 0, centerUntil = 0, padFlashUntil = 0;
const MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;
let shakeAmp = 0;
let fovPunch = 0;
let camMode = 0;
let menuOrbit = 0.6;
let camPosSm = new THREE.Vector3(0, 6, 12);
let camLookSm = new THREE.Vector3();
let camSnapped = false;
let fpsEMA = 60, frameEMAms = 16, qualityTimer = 0, hudTimer = 0, badgeTimer = 0;
let minimapMap = null, minimapBase = null;

const AI_DEFS = [
  { type: 'vesper', tint: 0xffffff, name: 'VOLTA', skill: 0.99, vmaxScale: 0.988, lane: -1.8, color: '#ff4040' },
  { type: 'vane', tint: 0xffffff, name: 'KAIRO', skill: 0.98, vmaxScale: 0.978, lane: 1.6, color: '#ffb133' },
  { type: 'noctis', tint: 0x9e1927, name: 'ONYX', skill: 0.97, vmaxScale: 0.968, lane: -2.4, color: '#c98aff' },
  { type: 'sola', tint: 0x2ee6a8, name: 'MARINA', skill: 0.96, vmaxScale: 0.958, lane: 2.2, color: '#2ee6a8' },
  { type: 'forma', tint: 0xda4519, name: 'FUEGO', skill: 0.95, vmaxScale: 0.948, lane: 0.4, color: '#ff7a29' },
];
const selected = { type: 'tidewater', tint: 0xffffff };
let lightsOn = false;

const TINTS = {};
for (const [id, cfg] of Object.entries(CAR_TYPES)) TINTS[id] = tintsFor(cfg);

// ---------------------------------------------------------------- difficulty
// Global rival intelligence. Each tier scales straight-line pace, cornering
// confidence, braking anticipation, boost aggression, steering gain and the
// chance of a small mistake. Per-driver personality (AI_DEFS.skill/vmaxScale)
// is layered on top so the grid still has a pecking order.
const DIFFICULTY = {
  cruise: { label: 'Cruise', desc: 'Relaxed Sunday drivers', speed: 0.80, skill: 0.86, rubber: 0.00060, boost: 0.30, mistake: 0.55, steer: 1.7, apex: 0.35 },
  racer:  { label: 'Racer', desc: 'Balanced club racers', speed: 0.90, skill: 0.93, rubber: 0.00042, boost: 0.60, mistake: 0.26, steer: 2.1, apex: 0.6 },
  pro:    { label: 'Pro', desc: 'Sharp, aggressive pace', speed: 0.975, skill: 0.985, rubber: 0.00028, boost: 0.85, mistake: 0.07, steer: 2.5, apex: 0.85 },
  legend: { label: 'Legend', desc: 'Ruthless qualifying pace', speed: 1.03, skill: 1.02, rubber: 0.00016, boost: 1.0, mistake: 0.0, steer: 2.9, apex: 1.0 },
};
let difficultyKey = 'racer';
let difficulty = DIFFICULTY.racer;
let prefsHadQuality = false;

function makeCar(def, isPlayer) {
  const cfg = CAR_TYPES[def.type];
  // real SpotLights only for the player (AI cars keep emissive + cones)
  const inst = buildCarInstance(templates[def.type], def.tint, { spots: isPlayer });
  const group = new THREE.Group();
  const tilt = new THREE.Group();
  const orient = new THREE.Group();
  orient.rotation.y = cfg.orientY;
  orient.add(inst.group);
  tilt.add(orient);
  group.add(tilt);
  // soft blob shadow to ground the car (measured footprint; length along +Z)
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry((cfg.wid || 2.1) + 0.8, (cfg.len || 4.7) + 0.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
  );
  blob.position.y = 0.15;
  blob.renderOrder = 1;
  group.add(blob);
  scene.add(group);
  return {
    def, isPlayer, cfg, inst, group, tilt, orient,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    yaw: 0, vf: 0, vl: 0, yawRate: 0,
    idxF: 0, prevIdxF: 0, unwrapped: 0, sMeters: 0, dLat: 0, progress: 0,
    tanX: 0, tanZ: 1, leftX: 1, leftZ: 0,
    steerAngleVis: 0, steerVisSm: 0,
    wheelAngle: { FL: 0, FR: 0, RL: 0, RR: 0 },
    boost: isPlayer ? 0.65 : 0.3, boosting: false, padCd: 0,
    input: { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false },
    lap: 1, lapStart: 0, lapTimes: [], bestLap: Infinity, finished: false, finishTime: 0,
    place: 6, slip: 0, driftScore: 0, driftChain: 0,
    smokeAcc: 0, skidAcc: 0, barrierCd: 0, wrongT: 0,
    pitchSm: 0, rollSm: 0, longAcc: 0,
    popupT: 1, popupTarget: 1,
    exhaustAcc: 0, thudCd: 0, rpmNormHud: 0.15, drifting: false,
    seed: Math.random() * 100, liftT: 0, gearIdx: 0, shiftT: 0,
  };
}

function resetCarState(car) {
  car.vel.set(0, 0, 0);
  car.vf = 0; car.vl = 0; car.yawRate = 0;
  car.boost = car.isPlayer ? 0.65 : 0.25 + Math.random() * 0.3;
  car.boosting = false; car.padCd = 0;
  car.lap = 1; car.lapStart = 0; car.lapTimes = []; car.bestLap = Infinity;
  car.finished = false; car.finishTime = 0;
  car.driftScore = 0; car.driftChain = 0;
  car.smokeAcc = 0; car.skidAcc = 0; car.barrierCd = 0; car.wrongT = 0;
  car.steerAngleVis = 0; car.steerVisSm = 0;
  car.wheelAngle = { FL: 0, FR: 0, RL: 0, RR: 0 };
  car.pitchSm = 0; car.rollSm = 0;
  car.popupT = car.popupTarget = 1;
  car.gearIdx = 0; car.shiftT = 0;
  car.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
}

function placeGrid() {
  const order = [...cars].sort((a, b) => (a.isPlayer ? 1 : -1) - (b.isPlayer ? 1 : -1));
  order.forEach((car, slot) => {
    const row = Math.floor(slot / 2);
    const s = -14 - row * 9.5;
    const d = (slot % 2 === 0 ? -2.6 : 2.6);
    const sm = track.sampleAt(s);
    car.pos.set(sm.x + sm.lx * d, 0, sm.z + sm.lz * d);
    car.yaw = Math.atan2(sm.tx, sm.tz);
    car.idxF = (((s / track.spacing) % track.N) + track.N) % track.N;
    car.prevIdxF = car.idxF;
    car.unwrapped = s / track.spacing;
    car.sMeters = (((s % track.length) + track.length) % track.length);
    car.dLat = d;
    car.progress = s;
    car.pos.y = track.surfaceY(car.pos.x, car.pos.z, car.sMeters, d);
  });
  for (const car of cars) updateCarTransform(car, 0);
}

function rebuildPlayer() {
  if (player) {
    scene.remove(player.group);
  }
  const def = { type: selected.type, tint: selected.tint, name: 'YOU', vmaxScale: 1, lane: 0, color: '#ffffff' };
  player = makeCar(def, true);
  audio.setCharacter(player.cfg.engine, player.cfg.id.length);
  cars = cars.filter((c) => !c.isPlayer);
  cars.push(player);
  resetCarState(player);
  setLights(player.inst, false);
  lightsOn = false;
  setPopups(player.inst, 1);
  if (track && cars.length) placeGrid();
  if (showroom) showroom.setCar(templates[selected.type], selected.tint);
}

// ---------------------------------------------------------------- physics
function stepCar(car, dt) {
  const cfg = car.cfg, inp = car.input;
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  let vf = car.vel.x * sy + car.vel.z * cy;
  let vl = car.vel.x * cy - car.vel.z * sy;
  const offroad = Math.abs(car.dLat) > 6.7;
  car.boosting = !!(inp.boost && car.boost > 0.001 && vf > 2 && inp.throttle > 0);
  const vmax = cfg.vmax * (car.boosting ? 1.16 : 1) * (car.def.vmaxScale || 1) * (car.isPlayer ? 1 : difficulty.speed);
  let acc = 0;
  if (inp.throttle > 0) {
    acc += cfg.accel * inp.throttle * (1 - vf / Math.max(vmax, 1));
    if (car.boosting) acc += 5.0 * (1 - vf / (vmax * 1.06));
  }
  if (inp.brake > 0) {
    if (vf > 0.4) acc -= 15 * inp.brake;
    else acc -= 6.5 * inp.brake * Math.max(0, 1 - Math.abs(vf) / 11);
  }
  acc -= vf * Math.abs(vf) * 0.0016 + vf * 0.06;
  if (inp.handbrake) acc -= vf * 1.05;
  if (offroad) acc -= vf * 1.35;
  // arcade gearbox: brief upshift torque cut (with an audible intake blip)
  let gIdx = 0;
  const gearRatios = [0.16, 0.30, 0.45, 0.60, 0.75, 0.99];
  while (gIdx < 5 && vf > cfg.vmax * gearRatios[gIdx]) gIdx++;
  if (gIdx > car.gearIdx && vf > 0) {
    car.shiftT = 0.10;
    if (car.isPlayer) audio.shift();
  }
  car.gearIdx = gIdx;
  if (car.shiftT > 0) { car.shiftT -= dt; acc *= 0.22; }
  // light engine braking on lift-off + countersteer assist when the tail steps out
  if (car.isPlayer && inp.throttle < 0.05 && vf > 1) acc -= 0.45;
  const prevVf = vf;
  vf += acc * dt;
  car.longAcc = lerp(car.longAcc, (vf - prevVf) / Math.max(dt, 1e-4), 0.2);

  // bicycle steering with grip-limited yaw
  const steerMax = 0.56 / (1 + Math.abs(vf) * 0.055);
  const steerAngle = inp.steer * steerMax;
  let yawRate = (vf / cfg.wheelbase) * Math.tan(steerAngle);
  const grip = inp.handbrake ? 1.5 : (offroad ? 4.2 : 8.0);
  const slip0 = Math.atan2(Math.abs(vl), Math.abs(vf) + 0.001);
  yawRate *= inp.handbrake ? 1.45 : (0.78 + 0.4 * clamp01(grip / 8)) * clamp01(1.25 - slip0 * 0.55);
  const yawCap = inp.handbrake ? 2.35 : 1.55;
  yawRate = clamp(yawRate, -yawCap, yawCap);
  if (car.isPlayer && !inp.handbrake && Math.abs(vf) > 8) {
    // subtle countersteer assist: yaw the nose back toward the velocity vector
    // during a slide, fading out as the player's own steering input grows
    const beta = Math.atan2(vl, Math.abs(vf) + 0.001);
    yawRate += clamp(beta * 0.22, -0.10, 0.10) * (1 - 0.55 * Math.abs(inp.steer));
  }
  car.yaw += yawRate * dt;
  car.yawRate = yawRate;
  car.steerAngleVis = steerAngle;

  vl *= Math.exp(-grip * dt);
  const s2 = Math.sin(car.yaw), c2 = Math.cos(car.yaw);
  car.vel.x = s2 * vf + c2 * vl;
  car.vel.z = c2 * vf - s2 * vl;
  car.vf = vf; car.vl = vl;
  car.pos.x += car.vel.x * dt;
  car.pos.z += car.vel.z * dt;

  // track-relative state
  const prevProgress = car.progress;
  const near = track.nearestTo(car.pos.x, car.pos.z, car.idxF);
  const N = track.N;
  let dIdx = near.idxF - car.prevIdxF;
  if (dIdx > N / 2) dIdx -= N;
  if (dIdx < -N / 2) dIdx += N;
  car.unwrapped += dIdx;
  car.prevIdxF = ((near.idxF % N) + N) % N;
  car.idxF = car.prevIdxF;
  car.sMeters = (((car.unwrapped * track.spacing) % track.length) + track.length) % track.length;
  car.dLat = near.d;
  car.tanX = near.tx; car.tanZ = near.tz; car.leftX = near.lx; car.leftZ = near.lz;
  car.progress = car.unwrapped * track.spacing;
  car.pos.y = track.surfaceY(car.pos.x, car.pos.z, car.sMeters, car.dLat) + 0.02;

  // barrier (soft arcade wall at the shoulder)
  const DMAX = 9.8;
  if (Math.abs(car.dLat) > DMAX) {
    const sgn = Math.sign(car.dLat);
    const excess = Math.abs(car.dLat) - DMAX;
    car.pos.x -= car.leftX * sgn * excess;
    car.pos.z -= car.leftZ * sgn * excess;
    const vlNow = car.vel.x * car.leftX + car.vel.z * car.leftZ;
    if (vlNow * sgn > 0) {
      car.vel.x -= car.leftX * vlNow;
      car.vel.z -= car.leftZ * vlNow;
    }
    car.vel.multiplyScalar(0.72);
    car.vf *= 0.72; car.vl *= 0.5;
    car.dLat = sgn * DMAX;
    if (car.barrierCd <= 0) {
      car.barrierCd = 0.7;
      sparks.burst(car.pos.x, car.pos.y + 0.5, car.pos.z, 16, 6);
      if (car.isPlayer) {
        shakeAmp = Math.min(1, shakeAmp + 0.45);
        fovPunch = Math.min(7, fovPunch + 2.0);
        audio.thud(clamp01(Math.abs(vf) / 55 + 0.25));
      }
    }
  }
  if (car.barrierCd > 0) car.barrierCd -= dt;

  // boost pads
  if (car.padCd > 0) car.padCd -= dt;
  for (const pad of track.boostPads) {
    let ds = car.sMeters - pad.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (Math.abs(ds) < 3.0 && Math.abs(car.dLat - pad.d) < 2.3 && car.padCd <= 0) {
      car.boost = 1;
      car.padCd = 2.5;
      pad.pulse = 1;
      if (car.isPlayer) { audio.boostWhoosh(); padFlashUntil = elapsed + 0.9; fovPunch = Math.min(9, fovPunch + 4.5); }
    }
  }
  if (car.boosting) car.boost = Math.max(0, car.boost - dt * 0.32);

  // drift state + scoring
  const speed = Math.hypot(car.vel.x, car.vel.z);
  car.slip = Math.atan2(Math.abs(vl), Math.abs(vf) + 0.001);
  const drifting = speed > 9 && car.slip > 0.21;
  car.drifting = drifting;
  if (car.isPlayer) {
    if (drifting) {
      car.driftChain += dt;
      car.driftScore += car.slip * speed * dt * 14 * (1 + Math.floor(car.driftChain) * 0.3);
    } else {
      car.driftChain = 0;
    }
  }

  // wrong-way detection
  const tanSpeed = car.vel.x * car.tanX + car.vel.z * car.tanZ;
  if (mode === 'race' && vf > 3 && tanSpeed < -2) car.wrongT += dt;
  else car.wrongT = Math.max(0, car.wrongT - dt * 2);

  // lap crossings
  const lapIdx = Math.floor(car.progress / track.length);
  const prevLapIdx = Math.floor(prevProgress / track.length);
  if (lapIdx > prevLapIdx && lapIdx >= 1 && !car.finished) {
    const lt = raceTime - car.lapStart;
    car.lapTimes.push(lt);
    if (lt > 4) car.bestLap = Math.min(car.bestLap, lt);
    car.lapStart = raceTime;
    car.lap = clamp(lapIdx + 1, 1, 3);
    if (car.isPlayer && (mode === 'race')) {
      showCenter(`LAP ${clamp(lapIdx + 1, 1, 3)}`, lapIdx + 1 >= 3 ? 'FINAL LAP!' : fmtTime(lt), 1.7);
      audio.beep(880, 0.12, 0.18);
    }
    if (car.lapTimes.length >= 3) {
      car.finished = true;
      car.finishTime = raceTime;
      if (car.isPlayer) finishRace();
    }
  }

  // wheels
  const w = (vf / cfg.wheelR) * dt;
  car.wheelAngle.FL += w; car.wheelAngle.FR += w;
  car.wheelAngle.RL += w; car.wheelAngle.RR += w;
}

function aiThink(car, dt) {
  const inp = car.input;
  const vf = car.vf;
  const D = difficulty;
  // rubber-band: catch-up when behind, ease off when ahead (weaker at high tiers
  // so a fast rival can build a genuine gap instead of always hovering).
  const gap = player.progress - car.progress;
  const rubber = 1 + clamp(gap * D.rubber, gap > 0 ? -0.04 : -0.10, 0.10);

  // Anticipatory braking: scan ahead across the braking distance and find the
  // tightest corner we must be slow enough for *now* to still make it. This is
  // the key "intelligence" upgrade — rivals brake before the Faro hairpin
  // instead of reacting late and running wide.
  const brakeDist = (vf * vf) / (2 * 13) + 10;
  let cornerV = track.sampleAt(car.sMeters + 6 + vf * 0.5).speed;
  for (let d = 8; d < brakeDist; d += 6) {
    const sp = track.sampleAt(car.sMeters + d).speed;
    const reachable = Math.sqrt(sp * sp + 2 * 13 * d); // speed we can scrub from
    if (reachable < cornerV) cornerV = reachable;
  }
  let targetSpeed = Math.max(8, cornerV * car.def.skill * D.skill * rubber);

  // Racing line: aim at the apex (inside of the upcoming corner), blended with
  // the driver's assigned lane so the grid keeps its spread.
  const a = track.sampleAt(car.sMeters + 4);
  const b = track.sampleAt(car.sMeters + 24);
  const turn = a.tx * b.tz - a.tz * b.tx; // <0 = left turn, inside = +d
  const apexLane = -Math.sign(turn) * 2.3 * D.apex;
  let lane = lerp(apexLane, car.def.lane, 0.35);

  // traffic ahead — match speed and pick an overtaking side
  for (const o of cars) {
    if (o === car) continue;
    let ds = o.sMeters - car.sMeters;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (ds > 0 && ds < 16 && Math.abs(o.dLat - car.dLat) < 2.0) {
      targetSpeed = Math.min(targetSpeed, Math.max(8, o.vf * 0.99));
      const side = o.dLat > 0 ? o.dLat - 3.4 : o.dLat + 3.4;
      lane = clamp(side, -4.3, 4.3);
      if (ds < 7) targetSpeed = Math.min(targetSpeed, Math.max(7, o.vf * 0.9));
    }
  }
  lane = clamp(lane, -4.4, 4.4);

  const ahead = track.sampleAt(car.sMeters + 7 + vf * 0.5);
  const txp = ahead.x + ahead.lx * lane, tzp = ahead.z + ahead.lz * lane;
  const desiredYaw = Math.atan2(txp - car.pos.x, tzp - car.pos.z);
  const angDiff = wrapAngle(desiredYaw - car.yaw);

  // small mistakes at low tiers: steering wobble + occasional throttle lift
  let wobble = 0;
  if (D.mistake > 0) {
    wobble = Math.sin(elapsed * 1.7 + car.seed) * D.mistake * 0.22;
    if (car.liftT <= 0 && Math.random() < D.mistake * 0.006) car.liftT = 0.35 + Math.random() * 0.3;
  }
  if (car.liftT > 0) car.liftT -= dt;

  inp.steer = clamp(angDiff * D.steer + wobble, -1, 1);
  inp.throttle = (vf < targetSpeed && car.liftT <= 0) ? 1 : 0;
  inp.brake = vf > targetSpeed + 2 ? clamp((vf - targetSpeed) / 7, 0, 1) : 0;
  inp.handbrake = cornerV < 16 && vf > 19 && Math.abs(angDiff) > 0.45 && car.def.skill * D.skill > 0.985;
  // boost on straights only, gated by aggression; save a little for corner exit
  inp.boost = !!(car.boost > (0.55 - D.boost * 0.3) && vf > targetSpeed - 3 && cornerV > 42 && D.boost > 0.2);
}

function carCarCollisions() {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 11.5 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), overlap = 3.4 - d;
      if (overlap <= 0) continue;
      const nx = dx / d, nz = dz / d;
      a.pos.x -= nx * overlap * 0.5; a.pos.z -= nz * overlap * 0.5;
      b.pos.x += nx * overlap * 0.5; b.pos.z += nz * overlap * 0.5;
      const rvx = b.vel.x - a.vel.x, rvz = b.vel.z - a.vel.z;
      const rel = rvx * nx + rvz * nz;
      if (rel < 0) {
        const imp = -rel * 0.55;
        a.vel.x -= nx * imp; a.vel.z -= nz * imp;
        b.vel.x += nx * imp; b.vel.z += nz * imp;
        if ((a.isPlayer || b.isPlayer) && rel < -3 && a.thudCd <= 0) {
          a.thudCd = 0.8; b.thudCd = 0.8;
          shakeAmp = Math.min(1, shakeAmp + clamp01(-rel / 20) * 0.5);
          fovPunch = Math.min(8, fovPunch + 2.2);
          audio.thud(clamp01(-rel / 22));
          sparks.burst((a.pos.x + b.pos.x) / 2, a.pos.y + 0.5, (a.pos.z + b.pos.z) / 2, 12, 5);
        }
      }
    }
  }
  for (const c of cars) if (c.thudCd > 0) c.thudCd -= 1 / 60;
}

function updatePositions() {
  const sorted = [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((c, i) => { c.place = i + 1; });
}

// ---------------------------------------------------------------- transforms / visuals
function updateCarTransform(car, dt) {
  car.group.position.copy(car.pos);
  car.group.rotation.y = car.yaw;
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  const hF = track.surfaceY(car.pos.x + sy * 1.4, car.pos.z + cy * 1.4, car.sMeters + 1.4, car.dLat);
  const hB = track.surfaceY(car.pos.x - sy * 1.4, car.pos.z - cy * 1.4, car.sMeters - 1.4, car.dLat);
  const hL = track.surfaceY(car.pos.x + cy * 0.95, car.pos.z - sy * 0.95, car.sMeters, car.dLat + 0.95);
  const hR = track.surfaceY(car.pos.x - cy * 0.95, car.pos.z + sy * 0.95, car.sMeters, car.dLat - 0.95);
  let targetPitch = -Math.atan2(hF - hB, 2.8) * 0.85 - clamp(car.longAcc * 0.005, -0.045, 0.06);
  let targetRoll = Math.atan2(hL - hR, 1.9) * 0.85 + clamp(car.yawRate * car.vf * 0.0042, -0.085, 0.085);
  if (dt > 0) {
    const k = 1 - Math.exp(-dt * 7);
    car.pitchSm += (targetPitch - car.pitchSm) * k;
    car.rollSm += (targetRoll - car.rollSm) * k;
    car.steerVisSm += (car.steerAngleVis - car.steerVisSm) * (1 - Math.exp(-dt * 13));
    // popups animate toward target (Lumen)
    if (Math.abs(car.popupT - car.popupTarget) > 0.001) {
      const dir = Math.sign(car.popupTarget - car.popupT);
      car.popupT = clamp(car.popupT + dir * dt / 0.85, 0, 1);
      setPopups(car.inst, car.popupT);
    }
  } else {
    car.pitchSm = targetPitch; car.rollSm = targetRoll; car.steerVisSm = car.steerAngleVis;
  }
  car.tilt.rotation.set(car.pitchSm, 0, car.rollSm);
  applySteering(car.inst, car.steerVisSm);
  applyWheelSpin(car.inst, car.wheelAngle);
  car.group.updateMatrixWorld(true);
}

function spawnCarEffects(car, dt) {
  if (mode !== 'race' && mode !== 'finished' && mode !== 'countdown') return;
  const cfg = car.cfg, inp = car.input;
  const speed = Math.hypot(car.vel.x, car.vel.z);
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  // tyre smoke when drifting
  if (car.drifting && speed > 8) {
    car.smokeAcc += dt * 30;
    while (car.smokeAcc > 1) {
      car.smokeAcc -= 1;
      const side = Math.random() < 0.5 ? -0.82 : 0.82;
      const wx = car.pos.x - sy * cfg.wheelbase * 0.42 + cy * side;
      const wz = car.pos.z - cy * cfg.wheelbase * 0.42 - sy * side;
      smoke.spawn(wx, car.pos.y + 0.28, wz,
        -car.vel.x * 0.12 + (Math.random() - 0.5) * 1.4, 0.7 + Math.random() * 0.8,
        -car.vel.z * 0.12 + (Math.random() - 0.5) * 1.4,
        0.9 + Math.random() * 0.8, 0.8 + Math.random() * 0.7, 1);
    }
  }
  // exhaust vapour
  if (inp.throttle > 0.05 && mode !== 'countdown') {
    car.exhaustAcc += dt * (5 + car.rpmNormHud * 20);
    while (car.exhaustAcc > 1) {
      car.exhaustAcc -= 1;
      const ep = cfg.exhaust[Math.random() < 0.5 ? 0 : 1];
      const v = new THREE.Vector3(ep[0], ep[1], ep[2]).applyMatrix4(car.inst.group.matrixWorld);
      const d = new THREE.Vector3(...cfg.exhaustDir).transformDirection(car.inst.group.matrixWorld);
      smoke.spawn(v.x, v.y, v.z,
        car.vel.x * 0.85 - d.x * 4 + (Math.random() - 0.5), 0.9,
        car.vel.z * 0.85 - d.z * 4 + (Math.random() - 0.5),
        0.5 + Math.random() * 0.4, 0.32, 0);
    }
  }
  // dust off-road
  if (Math.abs(car.dLat) > 6.7 && speed > 6) {
    car.smokeAcc += dt * 14;
    while (car.smokeAcc > 1) {
      car.smokeAcc -= 1;
      const side = Math.random() < 0.5 ? -0.82 : 0.82;
      smoke.spawn(car.pos.x + cy * side, car.pos.y + 0.3, car.pos.z - sy * side,
        -car.vel.x * 0.2, 0.6, -car.vel.z * 0.2, 1.1, 1.1, 2);
    }
  }
  // skid marks (player + nearest rivals only, keeps pool useful)
  if (car.drifting && Math.abs(car.dLat) < 6.7 && speed > 7) {
    car.skidAcc += speed * dt;
    while (car.skidAcc > 1.35) {
      car.skidAcc -= 1.35;
      for (const side of [-0.82, 0.82]) {
        const wx = car.pos.x - sy * cfg.wheelbase * 0.42 + cy * side;
        const wz = car.pos.z - cy * cfg.wheelbase * 0.42 - sy * side;
        const wy = track.surfaceY(wx, wz, car.sMeters - cfg.wheelbase * 0.42, car.dLat + side) + 0.17;
        skids.place(wx, wy, wz, car.yaw, 1.5);
      }
    }
  }
  setFlame(car.inst, inp.throttle, car.boosting, elapsed + (car.isPlayer ? 0 : car.pos.x));
  setBrakeLight(car.inst, inp.brake > 0.05 || inp.handbrake);
}

// ---------------------------------------------------------------- input
const keys = {};
let touchFlags = {};
let steerSm = 0;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyM') { audio.setMuted(!audio.muted); }
  if (e.code === 'KeyC' && (mode === 'race' || mode === 'countdown')) { camMode = (camMode + 1) % 3; }
  if (e.code === 'KeyH' && mode === 'menu') {
    const on = showroom?.toggleLights();
    $('toolLights').setAttribute('aria-pressed', String(!!on));
  } else if (e.code === 'KeyH' && (mode === 'race' || mode === 'countdown')) toggleLights();
  if (mode === 'menu' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    stepCarSelection(e.code === 'ArrowLeft' ? -1 : 1);
  }
  if (e.code === 'Escape' && !$('controlsOverlay').classList.contains('hidden')) {
    $('controlsOverlay').classList.add('hidden');
  } else if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyR' && (mode === 'race' || mode === 'finished' || mode === 'paused')) {
    $('pauseOverlay').classList.add('hidden');
    startRace();
  }
  if (e.code === 'Enter' && mode === 'menu' && !$('startBtn').disabled) $('startBtn').click();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

if ('ontouchstart' in window || matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
for (const btn of document.querySelectorAll('.tbtn')) {
  const act = btn.dataset.act;
  const on = (e) => { e.preventDefault(); touchFlags[act] = true; };
  const off = (e) => { e.preventDefault(); touchFlags[act] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
}

let lastRumble = -1;
function gatherPlayerInput(dt) {
  const inp = player.input;
  let steerT = 0, throttle = 0, brake = 0, hb = false, boost = false;
  if (keys.KeyW || keys.ArrowUp || touchFlags.gas) throttle = 1;
  if (keys.KeyS || keys.ArrowDown || touchFlags.brake) brake = 1;
  if (keys.KeyA || keys.ArrowLeft || touchFlags.left) steerT += 1;
  if (keys.KeyD || keys.ArrowRight || touchFlags.right) steerT -= 1;
  if (keys.Space || touchFlags.drift) hb = true;
  if (keys.ShiftLeft || keys.ShiftRight || touchFlags.boost) boost = true;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue;
    const ax = gp.axes[0] || 0;
    if (Math.abs(ax) > 0.12) steerT = -ax;
    if (gp.buttons[7]) throttle = Math.max(throttle, gp.buttons[7].value);
    if (gp.buttons[6]) brake = Math.max(brake, gp.buttons[6].value);
    if (gp.buttons[0]) hb = true;
    if (gp.buttons[2] || gp.buttons[5]) boost = true;
    // dual-rumble for impacts, off-road rumble strips and nitro
    if (mode === 'race' && gp.vibrationActuator && elapsed - lastRumble > 0.11) {
      const rumble = Math.max(
        shakeAmp * shakeAmp,
        Math.abs(player.dLat) > 6.7 && Math.abs(player.vf) > 5 ? 0.24 : 0,
        player.boosting ? 0.14 : 0
      );
      if (rumble > 0.11) {
        lastRumble = elapsed;
        const m = clamp(rumble, 0, 1);
        gp.vibrationActuator.playEffect('dual-rumble', {
          duration: m > 0.35 ? 220 : 120,
          strongMagnitude: m, weakMagnitude: m * 0.65,
        }).catch(() => {});
      }
    }
    break;
  }
  steerSm += (steerT - steerSm) * Math.min(1, dt * 9);
  inp.steer = clamp(steerSm, -1, 1);
  inp.throttle = throttle;
  inp.brake = brake;
  inp.handbrake = hb;
  inp.boost = boost;
}

function toggleLights() {
  lightsOn = !lightsOn;
  if (!player) return;
  if (player.cfg.id === 'lumen') {
    player.popupTarget = lightsOn ? 1 : 0;
  } else {
    setLights(player.inst, lightsOn);
  }
}

function togglePause() {
  if (mode === 'race' || mode === 'countdown' || mode === 'finished') {
    modeBeforePause = mode;
    mode = 'paused';
    $('pauseOverlay').classList.remove('hidden');
    audio.update(0.1, 0, 0, 0, false);
  } else if (mode === 'paused') {
    mode = modeBeforePause;
    $('pauseOverlay').classList.add('hidden');
  }
}

// ---------------------------------------------------------------- race flow
function showCenter(big, sub, dur, isGo = false) {
  const el = $('centerMsg');
  $('centerBig').textContent = big;
  $('centerBig').className = isGo ? 'go' : '';
  $('centerSub').textContent = sub || '';
  el.classList.remove('hidden');
  centerUntil = elapsed + dur;
}

function resetRace() {
  for (const car of cars) resetCarState(car);
  placeGrid();
  raceTime = 0;
  camSnapped = false;
  $('wrongWay').classList.add('hidden');
  $('driftScore').textContent = '';
}

function startRace() {
  audio.init();
  if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
  $('menu').classList.add('hidden');
  $('resultsOverlay').classList.add('hidden');
  $('hud').classList.remove('hidden');
  resetRace();
  mode = 'countdown';
  cdT = 3.4;
  cdLastNum = 99;
  $('centerMsg').classList.remove('hidden');
  $('centerBig').className = '';
}

function finishRace() {
  updatePositions();
  mode = 'finished';
  const place = player.place;
  $('resultsTitle').innerHTML = place === 1 ? '🏆 <span class="sun">YOU WIN!</span>'
    : place <= 3 ? `🏁 <span class="sun">PODIUM — P${place}</span>`
    : `🏁 <span class="sun">FINISHED P${place}</span>`;
  const sorted = [...cars].sort((a, b) => a.place - b.place);
  $('resultsBody').innerHTML = sorted.map((c) => {
    const time = c.finished ? fmtTime(c.finishTime)
      : `+${(((player.progress - c.progress) / Math.max(16, c.vf)).toFixed(1))}s`;
    return `<tr class="${c.isPlayer ? 'me' : ''}"><td class="posn">${c.place}</td>
      <td><span class="dot" style="background:${c.def.color || '#fff'}"></span>${c.def.name}</td>
      <td>${c.cfg.name}</td><td>${time}</td></tr>`;
  }).join('');
  const laps = player.lapTimes.map((t, i) => `Lap ${i + 1}: ${fmtTime(t)}`).join(' · ');
  $('lapList').innerHTML = laps +
    (player.driftScore > 0 ? `<br>💨 Drift score: <b>${Math.round(player.driftScore).toLocaleString()}</b>` : '') +
    (isFinite(player.bestLap) ? `<br>Best lap: <b style="color:var(--blue)">${fmtTime(player.bestLap)}</b>` : '') +
    `<br>Rivals: <b>${difficulty.label}</b> · ${difficulty.desc}`;
  $('resultsOverlay').classList.remove('hidden');
  if (place <= 2) audio.fanfare();
}

function toMenu() {
  $('resultsOverlay').classList.add('hidden');
  $('pauseOverlay').classList.add('hidden');
  $('controlsOverlay').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
  resetRace();
  mode = 'menu';
  setLights(player.inst, false);
  lightsOn = false;
  showroom?.setCar(templates[selected.type], selected.tint);
}

// ---------------------------------------------------------------- HUD
function buildMinimapBase() {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (let i = 0; i < track.N; i += 8) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const pad = 30;
  const sc = 316 / Math.max(maxX - minX, maxZ - minZ);
  minimapMap = (x, z) => [10 + (x - minX) * sc, 10 + (z - minZ) * sc];
  minimapBase = document.createElement('canvas');
  minimapBase.width = minimapBase.height = 336;
  const ctx = minimapBase.getContext('2d');
  const drawPath = (width, style) => {
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.beginPath();
    for (let i = 0; i <= track.N; i += 8) {
      const j = i % track.N;
      const [x, y] = minimapMap(track.px[j], track.pz[j]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
  };
  drawPath(13, 'rgba(255,255,255,0.9)');
  drawPath(6, '#3a4666');
  const [sx, sy] = minimapMap(track.px[0], track.pz[0]);
  ctx.fillStyle = '#ffd23c';
  ctx.fillRect(sx - 5, sy - 1, 10, 3);
}

const _mmCtx = $('minimap').getContext('2d');
function drawMinimap() {
  if (!minimapBase) return;
  const ctx = _mmCtx;
  ctx.clearRect(0, 0, 336, 336);
  ctx.drawImage(minimapBase, 0, 0);
  for (const c of cars) {
    const [x, y] = minimapMap(c.pos.x, c.pos.z);
    ctx.beginPath();
    ctx.arc(x, y, c.isPlayer ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = c.def.color || '#fff';
    ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = c.isPlayer ? '#ffd23c' : 'rgba(255,255,255,0.85)';
    ctx.stroke();
  }
}

let hudCache = {};
function setText(id, v) {
  if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; }
}

function updateHUD(dt) {
  // speed / gear / rpm from arcade gearbox bands
  const vf = player.vf;
  const ratios = [0.16, 0.30, 0.45, 0.60, 0.75, 0.99];
  let gearIdx = 0;
  while (gearIdx < 5 && Math.abs(vf) > player.cfg.vmax * ratios[gearIdx]) gearIdx++;
  const lo = gearIdx === 0 ? 0 : player.cfg.vmax * ratios[gearIdx - 1];
  const hi = player.cfg.vmax * ratios[gearIdx];
  let rpm = clamp((Math.abs(vf) - lo) / Math.max(hi - lo, 0.1), 0, 1) * 0.72 + 0.28;
  let gearLabel = String(gearIdx + 1);
  if (vf < -0.5) { gearLabel = 'R'; rpm = 0.45; }
  else if (Math.abs(vf) < 0.6) {
    gearLabel = 'N';
    rpm = mode === 'countdown' ? 0.3 + player.input.throttle * 0.55 : 0.16 + player.input.throttle * 0.4;
  }
  player.rpmNormHud = rpm;
  setText('speedNum', String(Math.round(Math.abs(vf) * 3.6)));
  setText('gearLabel', gearLabel);
  $('rpmFill').style.transform = `scaleX(${rpm.toFixed(3)})`;
  $('boostFill').style.transform = `scaleX(${player.boost.toFixed(3)})`;
  $('boostLabel').className = player.boosting ? 'hot' : '';
  $('boostLabel').textContent = player.boosting ? '⚡ BOOSTING!' : '⚡ BOOST — SHIFT';

  const lap = clamp(Math.floor(player.progress / track.length) + 1, 1, 3);
  setText('lapInfo', `LAP ${lap}/3`);
  setText('raceClock', fmtTime(raceTime));
  $('posBig').innerHTML = `${player.place}<small>${ordinal(player.place)}</small>`;
  const bt = isFinite(player.bestLap) ? `BEST ${fmtTime(player.bestLap)}` : 'BEST —';
  setText('bestTime', bt);

  const dScore = Math.round(player.driftScore);
  setText('driftScore', dScore > 0 ? `💨 DRIFT SCORE ${dScore.toLocaleString()}` : '');
  const dp = $('driftPopup');
  if (player.driftChain > 0.5 && mode === 'race') {
    dp.textContent = `DRIFT ×${1 + Math.floor(player.driftChain)}`;
    dp.style.opacity = '1';
  } else {
    dp.style.opacity = '0';
  }
  $('wrongWay').classList.toggle('hidden', !(player.wrongT > 0.8));
  $('padFlash').style.opacity = padFlashUntil > elapsed ? '1' : '0';
  drawMinimap();
}

// ---------------------------------------------------------------- camera
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
let camVelOff = 0;
function updateCamera(dt) {
  const p = player.pos;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  const speedNorm = clamp01(Math.abs(player.vf) / player.cfg.vmax);
  // additive FOV punch on hits / boost pads — decays quickly (game feel ref)
  fovPunch *= Math.exp(-dt / 0.2);
  let targetFov = 66 + speedNorm * 6 + (player.boosting ? 7 : 0) + fovPunch;

  if (mode === 'menu') {
    menuOrbit += dt * 0.16;
    const r = 8.6;
    camera.position.set(p.x + Math.sin(menuOrbit) * r, p.y + 2.0 + Math.sin(elapsed * 0.25) * 0.5, p.z + Math.cos(menuOrbit) * r);
    camera.lookAt(p.x, p.y + 0.75, p.z);
  } else if (camMode === 1) {
    // hood cam
    camera.position.set(p.x + cy * 0.33 + sy * 0.1, p.y + 1.04, p.z - sy * 0.33 + cy * 0.1);
    _v1.set(p.x + sy * 14, p.y + 0.85, p.z + cy * 14);
    camera.lookAt(_v1);
  } else if (camMode === 2) {
    // cinematic far chase
    _v1.set(p.x - sy * 17, p.y + 5.5, p.z - cy * 17);
    _v1.y = Math.max(_v1.y, track.groundY(_v1.x, _v1.z) + 1.6);
    if (!camSnapped) { camPosSm.copy(_v1); camSnapped = true; }
    camPosSm.lerp(_v1, 1 - Math.exp(-dt * 2.4));
    camera.position.copy(camPosSm);
    _v2.set(p.x, p.y + 0.9, p.z);
    camLookSm.lerp(_v2, 1 - Math.exp(-dt * 5));
    camera.lookAt(camLookSm);
  } else {
    // chase cam: camera yaw blends smoothly toward the velocity vector during
    // slides (open-world driver ref) so drifts read clearly without hugging the
    // car's tail, while the look target leads along the player's heading.
    const speed = Math.hypot(player.vel.x, player.vel.z);
    let wantOff = 0;
    if (speed > 5 && player.vf > 2) {
      let dYaw = Math.atan2(player.vel.x, player.vel.z) - player.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      wantOff = clamp(dYaw, -0.65, 0.65) * 0.48;
    }
    camVelOff += (wantOff - camVelOff) * (1 - Math.exp(-dt * (4.2 + speedNorm * 5)));
    const camYaw = player.yaw + camVelOff;
    const csy = Math.sin(camYaw), ccy = Math.cos(camYaw);
    const dist = 8.4 + speedNorm * 2.6;
    const hgt = 2.45 + speedNorm * 0.4;
    _v1.set(p.x - csy * dist, p.y + hgt, p.z - ccy * dist);
    _v1.y = Math.max(_v1.y, track.groundY(_v1.x, _v1.z) + 1.15);
    if (!camSnapped) { camPosSm.copy(_v1); camSnapped = true; }
    camPosSm.lerp(_v1, 1 - Math.exp(-dt * 5.2));
    camera.position.copy(camPosSm);
    const lead = 7 + speedNorm * 4;
    _v2.set(p.x + sy * lead, p.y + 1.0 - speedNorm * 0.2, p.z + cy * lead);
    camLookSm.lerp(_v2, 1 - Math.exp(-dt * 7));
    camera.lookAt(camLookSm);
  }

  // trauma² shake: gentle at a tap, decisive on a big hit, plus speed rumble
  const roadSh = clamp01((speedNorm - 0.4) / 0.6) * 0.05;
  if (shakeAmp > 0.003 || roadSh > 0) {
    const t = elapsed * 39;
    const sh = (shakeAmp * shakeAmp + roadSh) * MOTION;
    camera.position.x += Math.sin(t * 1.13) * sh * 0.16;
    camera.position.y += Math.sin(t * 1.71 + 2) * sh * 0.11;
    camera.rotation.z += Math.sin(t * 0.93) * sh * 0.018;
    shakeAmp *= Math.exp(-dt * 5.0);
  }
  // off-road rumble
  if ((mode === 'race' || mode === 'finished') && Math.abs(player.dLat) > 6.7 && Math.abs(player.vf) > 4) {
    camera.position.y += Math.sin(elapsed * 47) * 0.045;
  }

  const fovNow = camera.fov + (targetFov - camera.fov) * Math.min(1, dt * 4);
  if (Math.abs(fovNow - camera.fov) > 0.05) {
    camera.fov = fovNow;
    camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- garage wiring
const CAR_ORDER = Object.keys(CAR_TYPES);
let showroom = null;

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = f > 0 ? 255 : 0, p = Math.abs(f);
  r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
  return `rgb(${r},${g},${b})`;
}

function savePrefs() {
  try {
    localStorage.setItem('scgp-prefs', JSON.stringify({
      car: selected.type, tint: TINTS[selected.type].findIndex((t) => t.v === selected.tint),
      diff: difficultyKey, quality: userTier,
    }));
  } catch (e) { /* private mode */ }
}
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('scgp-prefs') || '{}');
    if (p.car && CAR_TYPES[p.car]) selected.type = p.car;
    if (p.diff && DIFFICULTY[p.diff]) { difficultyKey = p.diff; difficulty = DIFFICULTY[p.diff]; }
    if (Number.isInteger(p.quality) && p.quality >= 0 && p.quality < QUALITY.length) { userTier = p.quality; prefsHadQuality = true; }
    if (Number.isInteger(p.tint) && p.tint >= 0 && p.tint < TINTS[selected.type].length) selected.tint = TINTS[selected.type][p.tint].v;
    else selected.tint = TINTS[selected.type][0].v;
  } catch (e) { selected.tint = TINTS[selected.type][0].v; }
}

function updateCarInfo() {
  const cfg = CAR_TYPES[selected.type];
  const idx = CAR_ORDER.indexOf(selected.type);
  $('carName').textContent = `${cfg.icon} ${cfg.name}`;
  $('carTag').textContent = cfg.tag;
  $('carCount').textContent = `${String(idx + 1).padStart(2, '0')} / ${CAR_ORDER.length}`;
  const zeroTo100 = (27.8 / cfg.accel * 1.35).toFixed(1);
  $('specRow').innerHTML =
    `<span>VMAX <b>${cfg.kmh}</b></span><span>0–100 <b>${zeroTo100}s</b></span>` +
    `<span><b>${cfg.len.toFixed(2)}</b>m</span><span><b>${cfg.engine}</b></span>`;
  document.querySelectorAll('.carDot').forEach((d, i) => d.classList.toggle('sel', i === idx));
  const hasPopups = templates[selected.type] && Object.keys(templates[selected.type].rigInfo.popups).length > 0;
  $('toolPopups').hidden = !hasPopups;
}

function selectCar(id, keepTint) {
  selected.type = id;
  if (!keepTint) selected.tint = TINTS[id][0].v;
  updateCarInfo();
  buildSwatches();
  rebuildPlayer();
  savePrefs();
}
function stepCarSelection(dir) {
  const idx = (CAR_ORDER.indexOf(selected.type) + dir + CAR_ORDER.length) % CAR_ORDER.length;
  selectCar(CAR_ORDER[idx]);
}

function buildGarage() {
  const dots = $('carDots');
  dots.innerHTML = '';
  CAR_ORDER.forEach((id, i) => {
    const d = document.createElement('button');
    d.className = 'carDot';
    d.title = CAR_TYPES[id].name;
    d.addEventListener('click', () => selectCar(id));
    dots.appendChild(d);
  });
  $('carPrev').addEventListener('click', () => stepCarSelection(-1));
  $('carNext').addEventListener('click', () => stepCarSelection(1));

  // camera presets
  document.querySelectorAll('#camPresets .preset').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#camPresets .preset').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      showroom?.preset(b.dataset.cam);
    });
  });
  // difficulty presets
  document.querySelectorAll('#diffPresets .preset').forEach((b) => {
    b.classList.toggle('sel', b.dataset.diff === difficultyKey);
    b.addEventListener('click', () => {
      difficultyKey = b.dataset.diff;
      difficulty = DIFFICULTY[difficultyKey];
      document.querySelectorAll('#diffPresets .preset').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      $('diffDesc').textContent = difficulty.desc;
      savePrefs();
    });
  });
  $('diffDesc').textContent = difficulty.desc;

  // showroom tools
  $('toolSpin').addEventListener('click', () => {
    const on = showroom?.toggleSpin();
    $('toolSpin').setAttribute('aria-pressed', String(!!on));
  });
  $('toolLights').addEventListener('click', () => {
    const on = showroom?.toggleLights();
    $('toolLights').setAttribute('aria-pressed', String(!!on));
  });
  $('toolPopups').addEventListener('click', () => {
    const on = showroom?.togglePopups();
    $('toolPopups').setAttribute('aria-pressed', String(!!on));
  });
  $('toolReset').addEventListener('click', () => {
    showroom?.resetView();
    document.querySelectorAll('#camPresets .preset').forEach((x) => x.classList.toggle('sel', x.dataset.cam === 'front'));
  });

  // controls sheet
  $('controlsBtn').addEventListener('click', () => $('controlsOverlay').classList.remove('hidden'));
  $('controlsClose').addEventListener('click', () => $('controlsOverlay').classList.add('hidden'));

  $('qualityBadge').addEventListener('click', () => {
    userTier = (userTier + 1) % QUALITY.length;
    applyQuality(userTier);
    savePrefs();
  });
}
function buildSwatches() {
  const wrap = $('swatches');
  wrap.innerHTML = '';
  const curIdx = TINTS[selected.type].findIndex((t) => t.v === selected.tint);
  TINTS[selected.type].forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'sw' + (i === (curIdx < 0 ? 0 : curIdx) ? ' sel' : '');
    // glossy studio chip: highlight + three-stop paint gradient
    b.style.setProperty('--a', shade(t.css, 0.45));
    b.style.setProperty('--b', t.css);
    b.style.setProperty('--c', shade(t.css, -0.35));
    b.title = t.label;
    b.addEventListener('click', () => {
      wrap.querySelectorAll('.sw').forEach((s) => s.classList.remove('sel'));
      b.classList.add('sel');
      selected.tint = t.v;
      $('paintName').textContent = t.label;
      rebuildPlayer();
      savePrefs();
    });
    wrap.appendChild(b);
  });
  $('paintName').textContent = TINTS[selected.type][curIdx < 0 ? 0 : curIdx].label;
}
$('startBtn').addEventListener('click', () => {
  audio.init();
  startRace();
});
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => { $('pauseOverlay').classList.add('hidden'); startRace(); });
$('againBtn').addEventListener('click', startRace);
$('toMenuBtn').addEventListener('click', toMenu);

// ---------------------------------------------------------------- init
function setLoad(frac, msg) {
  $('loadBarFill').style.width = `${Math.round(frac * 100)}%`;
  if (msg) $('loadMsg').textContent = msg;
}

async function init() {
  track = new TrackWorld();
  await track.build((f, m) => setLoad(0.04 + f * 0.34, m));
  scene.add(track.group);
  const ids = Object.keys(CAR_TYPES);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    setLoad(0.40 + (i / ids.length) * 0.52, `Loading ${CAR_TYPES[id].name} (${i + 1}/${ids.length}) from your Drive collection…`);
    await nextFrame();
    templates[id] = await loadCarTemplate(decodeBase64(window.CAR_MODELS[id]), CAR_TYPES[id]);
  }
  setLoad(0.94, 'Lining up the grid…');
  await nextFrame();
  for (const def of AI_DEFS) cars.push(makeCar(def, false));
  loadPrefs();
  showroom = new Showroom(renderer);
  showroom.attach(renderer.domElement, () => mode === 'menu');
  buildGarage();
  selectCar(selected.type, true);
  placeGrid();
  buildMinimapBase();
  setPopups(player.inst, 1);
  setLoad(1, 'Ready!');
  await nextFrame();
  $('loading').classList.add('hidden');
  $('menu').classList.remove('hidden');
  const sb = $('startBtn');
  sb.disabled = false;
  sb.textContent = 'START RACE →';
  mode = 'menu';
  if (!prefsHadQuality) userTier = guessTier();
  applyQuality(userTier);
  onResize();
  requestAnimationFrame(mainLoop);
}

function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  gradePass.uniforms.uAspect.value = innerWidth / innerHeight;
  showroom?.resize(innerWidth, innerHeight);
}
addEventListener('resize', onResize);

// ---------------------------------------------------------------- main loop
const FIXED = 1 / 120;
let accumulator = 0;
let lastTs = 0;
const _dbSize = new THREE.Vector3();

function mainLoop(ts) {
  requestAnimationFrame(mainLoop);
  if (!lastTs) lastTs = ts;
  let dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;
  if (dt <= 0) dt = 0.0001;
  elapsed += dt;
  fpsEMA = lerp(fpsEMA, 1 / dt, 0.04);
  frameEMAms = lerp(frameEMAms, dt * 1000, 0.04);

  // adaptive quality
  qualityTimer += dt;
  badgeTimer += dt;
  if (qualityTimer > 2.5) {
    qualityTimer = 0;
    if (frameEMAms > 21 && qualityTier > 0) applyQuality(qualityTier - 1);
    else if (frameEMAms < 11.5 && qualityTier < userTier) applyQuality(qualityTier + 1);
  }
  if (badgeTimer > 2) {
    badgeTimer = 0;
    $('qualityBadge').textContent = `QUALITY ${QUALITY[qualityTier].name}${qualityTier !== userTier ? ' (AUTO)' : ''} · ${Math.round(fpsEMA)} FPS`;
  }

  // garage: render the studio turntable instead of the world (cheap + clean)
  if (mode === 'menu') {
    if (showroom) { showroom.update(dt); showroom.render(renderer); }
    return;
  }

  if (mode === 'countdown') {
    cdT -= dt;
    const num = Math.max(1, Math.ceil(cdT - 0.4));
    $('centerBig').textContent = cdT > 0.4 ? String(Math.min(3, num)) : 'GO!';
    $('centerBig').className = cdT <= 0.4 ? 'go' : '';
    $('centerSub').textContent = cdT > 0.4 ? 'GET READY…' : '';
    if (num !== cdLastNum && cdT > 0.4) { cdLastNum = num; audio.beep(659, 0.16, 0.22); }
    if (cdT <= 0) {
      mode = 'race';
      raceTime = 0;
      for (const c of cars) c.lapStart = 0;
      audio.beep(1175, 0.34, 0.26);
      goFlashUntil = elapsed + 0.85;
    }
    gatherPlayerInput(dt);
    // rev the engine
    audio.update(0.3 + player.input.throttle * 0.55, 0, 0, player.input.throttle, true);
  } else if (mode === 'race' || mode === 'finished') {
    raceTime += dt;
    gatherPlayerInput(dt);
    for (const c of cars) if (!c.isPlayer) aiThink(c, dt);
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED && steps < 14) {
      for (const c of cars) stepCar(c, FIXED);
      accumulator -= FIXED;
      steps++;
    }
    if (steps >= 14) accumulator = 0;
    carCarCollisions();
    updatePositions();
    audio.update(player.rpmNormHud || 0.15, clamp01(Math.abs(player.vf) / player.cfg.vmax), clamp01(player.slip - 0.12) * (Math.abs(player.vf) > 8 ? 1 : 0), player.input.throttle, true, Math.abs(player.dLat) > 6.7);
  }

  // transforms + effects
  for (const car of cars) {
    updateCarTransform(car, mode === 'paused' ? 0 : dt);
    if (mode !== 'paused') spawnCarEffects(car, dt);
    setFlame(car.inst, car.input.throttle, car.boosting && mode === 'race', elapsed + car.pos.x * 0.13);
  }
  sparks.update(dt);
  for (const pad of track.boostPads) {
    pad.pulse = Math.max(0, (pad.pulse || 0) - dt * 2.2);
    const s = 1 + pad.pulse * 0.35;
    pad.mesh.scale.set(1, 1, s);
  }

  // countdown -> race GO! flash handling
  if (mode === 'race' && elapsed < goFlashUntil) {
    $('centerMsg').classList.remove('hidden');
    $('centerBig').textContent = 'GO!';
    $('centerBig').className = 'go';
    $('centerSub').textContent = '';
  } else if (mode === 'race' && elapsed >= centerUntil && (player.lapTimes.length === 0 || elapsed > centerUntil + 0.01)) {
    if ($('centerMsg').classList.contains('hidden') === false && mode === 'race' && cdT <= 0) {
      // only auto-hide non-countdown messages after their timeout
      if (elapsed >= centerUntil) $('centerMsg').classList.add('hidden');
    }
  }

  updateCamera(mode === 'paused' ? 0 : dt);
  sky.update(dt, camera.position, player ? player.pos : camera.position);
  if (track) track.update(elapsed, camera);
  smoke.update(dt, renderer.getDrawingBufferSize(_dbSize).y * 0.5);

  // post uniforms
  const gu = gradePass.uniforms;
  gu.uTime.value = elapsed;
  const spNorm = player ? clamp01(Math.abs(player.vf) / player.cfg.vmax) : 0;
  gu.uSpeed.value += ((mode === 'race' || mode === 'finished' ? spNorm : 0) - gu.uSpeed.value) * Math.min(1, dt * 5);
  gu.uBoost.value += ((player && player.boosting ? 1 : 0) - gu.uBoost.value) * Math.min(1, dt * 7);
  if (player) {
    _v3.set(player.pos.x - Math.sin(player.yaw) * 3.4, player.pos.y + 0.25, player.pos.z - Math.cos(player.yaw) * 3.4).project(camera);
    // heat haze only while nitro is firing — never during normal driving
    const hazeTarget = (mode === 'race' || mode === 'finished') && _v3.z < 1 && player.boosting ? 0.85 : 0;
    gu.uHaze.value += (hazeTarget - gu.uHaze.value) * Math.min(1, dt * (player.boosting ? 6 : 3));
    // project the two exhaust tips to screen space for the plume anchors
    player.group.updateMatrixWorld(true);
    const exs = player.cfg.exhaust;
    _v1.set(exs[0][0], exs[0][1], exs[0][2]).applyMatrix4(player.inst.group.matrixWorld).project(camera);
    gu.uExA.value.set(_v1.z < 1 ? _v1.x * 0.5 + 0.5 : -10, _v1.z < 1 ? _v1.y * 0.5 + 0.5 : -10);
    _v1.set(exs[1][0], exs[1][1], exs[1][2]).applyMatrix4(player.inst.group.matrixWorld).project(camera);
    gu.uExB.value.set(_v1.z < 1 ? _v1.x * 0.5 + 0.5 : -10, _v1.z < 1 ? _v1.y * 0.5 + 0.5 : -10);
  }
  if (bokehPass.enabled && player) {
    bokehPass.uniforms['focus'].value = camera.position.distanceTo(player.pos);
    bokehPass.uniforms['aperture'].value = 0.00055 + spNorm * 0.0005 + gu.uBoost.value * 0.0007;
  }

  // True camera motion blur: build this frame's view-projection, compute the
  // reprojection matrix against last frame in JS float64, then let the shader
  // reconstruct world positions from depth and smear along screen velocity.
  camera.updateMatrixWorld();
  _vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  if (camMode !== lastBlurCam) { prevVPReady = false; lastBlurCam = camMode; }
  const blurOn = (mode === 'race' || mode === 'finished') && camMode !== 1 && !!player && dt > 0.001 && dt < 0.06;
  const blurGate = blurOn ? smoothstep(0.30, 0.95, spNorm) * (1 + gu.uBoost.value * 0.3) : 0;
  if (blurGate > 0.02 && prevVPReady) {
    gu.uInvVP.value.copy(_vpMat).invert();
    gu.uRep.value.multiplyMatrices(prevVP, gu.uInvVP.value);
    // frame-rate compensation: same perceived smear at 30 / 60 / 120 FPS
    gu.uAmt.value = clamp(0.011 / dt, 0.2, 1) * 0.65 * blurGate;
    player.group.updateMatrixWorld(true);
    gu.uCarI.value.copy(player.group.matrixWorld).invert();
    gu.uBox.value.set((player.cfg.wid || 2.1) * 0.5 + 0.18, 1.05, (player.cfg.len || 4.7) * 0.5 + 0.12);
  } else {
    gu.uAmt.value = 0;
  }
  prevVP.copy(_vpMat);
  prevVPReady = blurOn;
  // depth belongs to the buffer the RenderPass just filled (readBuffer)
  gu.tDepth.value = composer.readBuffer.depthTexture;

  if (mode === 'race' || mode === 'countdown' || mode === 'finished') {
    hudTimer += dt;
    if (hudTimer > 0.08) { hudTimer = 0; updateHUD(dt); }
  }

  composer.render();
}

init().catch((err) => {
  console.error(err);
  $('loadMsg').textContent = '⚠ Failed to load: ' + err.message;
});
