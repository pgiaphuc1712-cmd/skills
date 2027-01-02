import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWorld, createRun, resetRun, stepRun, autopilotInput, resetToRoad, sampleAt, trafficPos, DISTRICTS, CARS, clamp, lerp, wrapAngle } from './sim.js';
import { buildPlayerCar, buildTrafficCar, ParticlePool } from './vehicles.js';
import { AudioEngine } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------- settings ----------------
const settings = { quality: 'high', music: 0.6, sfx: 0.8, shake: true, muted: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('nineDistrictsSettings') || '{}')); } catch (e) { /* private mode */ }
function saveSettings() { try { localStorage.setItem('nineDistrictsSettings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }
if (params.get('q')) settings.quality = params.get('q');

// ---------------- world data ----------------
const world = buildWorld(20270102);
let selectedCarIdx = 0, selectedColorIdx = 0;
let run = createRun(world, CARS[0]);

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.className = 'gl';
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xeeb287, 170, 1550);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(-820, 8, 700);

function makeCanvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// sky dome + environment reflections from a painted dawn equirect
const skyUniforms = {
  uTop: { value: new THREE.Color(0x1f4470) },
  uHorizon: { value: new THREE.Color(0xffb877) },
  uSunDir: { value: V3(0.72, 0.10, 0.42).normalize() },
  uSunColor: { value: new THREE.Color(0xffb45e) },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform vec3 uTop, uHorizon, uSunDir, uSunColor; varying vec3 vDir;
    void main(){
      float h = clamp(vDir.y, -0.08, 1.0);
      vec3 col = mix(uHorizon, uTop, smoothstep(0.02, 0.38, max(h,0.0)));
      float s = max(dot(normalize(vDir), uSunDir), 0.0);
      col += uSunColor * (pow(s, 90.0)*1.15 + pow(s, 8.0)*0.30 + pow(s, 2.0)*0.10);
      col = mix(col, uHorizon*0.82, smoothstep(0.0,-0.08,vDir.y));
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), skyMat);
skyDome.frustumCulled = false; skyDome.renderOrder = -10;
scene.add(skyDome);

{
  const envTex = makeCanvas(1024, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#35598c'); grad.addColorStop(0.42, '#9db8cc');
    grad.addColorStop(0.52, '#ffc98a'); grad.addColorStop(0.58, '#8a6a4e'); grad.addColorStop(1, '#3d4a3a');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const sun = g.createRadialGradient(w * 0.68, h * 0.5, 4, w * 0.68, h * 0.5, 180);
    sun.addColorStop(0, 'rgba(255,220,160,1)'); sun.addColorStop(1, 'rgba(255,180,90,0)');
    g.fillStyle = sun; g.fillRect(0, 0, w, h);
  });
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(envTex).texture;
}

// lights
const hemi = new THREE.HemisphereLight(0xffd9b0, 0x44513f, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb168, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -150; sun.shadow.camera.right = 150;
sun.shadow.camera.top = 150; sun.shadow.camera.bottom = -150;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 700;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
scene.add(sun); scene.add(sun.target);
const sunDir = V3(0.72, 0.22, 0.42).normalize();

// ---------------- ground / road ----------------
{
  const groundTex = makeCanvas(512, 512, (g, w, h) => {
    g.fillStyle = '#6a7852'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const shades = ['#6f7d58', '#68754f', '#77855c', '#626f4b', '#7d8459'];
      g.fillStyle = shades[(Math.random() * shades.length) | 0];
      g.fillRect(Math.random() * w, Math.random() * h, 2.5, 2.5);
    }
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(170, 170);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2400, 48),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0, envMapIntensity: 0.15 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(-20, -0.05, -90);
  ground.receiveShadow = true;
  scene.add(ground);
}

function ribbonGeometry(halfWidth, y, vScale) {
  const pts = world.samples;
  const n = pts.length;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), idx = [];
  for (let i = 0; i < n; i++) {
    const s = pts[i];
    const rx = s.tz, rz = -s.tx;
    pos.set([s.x - rx * halfWidth, y, s.z - rz * halfWidth], i * 6);
    pos.set([s.x + rx * halfWidth, y, s.z + rz * halfWidth], i * 6 + 3);
    uv.set([0, s.s / vScale], i * 4);
    uv.set([1, s.s / vScale], i * 4 + 2);
    if (i < n - 1) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
{
  const asphaltTex = makeCanvas(256, 256, (g, w, h) => {
    g.fillStyle = '#474d54'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3800; i++) {
      g.fillStyle = Math.random() < 0.5 ? '#51575f' : '#3f454d';
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    g.fillStyle = '#e8e4d8'; g.fillRect(7, 0, 5, h); g.fillRect(w - 12, 0, 5, h); // edges
    g.fillStyle = '#e9b84e'; g.fillRect(w / 2 - 3, 18, 6, 84);                     // centre dash
  });
  asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping;
  const sidewalk = new THREE.Mesh(ribbonGeometry(10.4, 0.03, 20),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a0, roughness: 0.95, envMapIntensity: 0.2, side: THREE.DoubleSide }));
  sidewalk.receiveShadow = true; scene.add(sidewalk);
  const road = new THREE.Mesh(ribbonGeometry(7.8, 0.08, 13),
    new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.3, side: THREE.DoubleSide }));
  road.receiveShadow = true; scene.add(road);
  // chevrons guide line
  const chevTex = makeCanvas(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = '#ffb85e'; g.lineWidth = 17; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(22, 34); g.lineTo(64, 78); g.lineTo(106, 34); g.stroke();
  });
  chevTex.colorSpace = THREE.SRGBColorSpace;
  const chevGeo = new THREE.PlaneGeometry(4.6, 4.6);
  chevGeo.rotateX(-Math.PI / 2);
  const chevMat = new THREE.MeshBasicMaterial({ map: chevTex, transparent: true, opacity: 0.5, depthWrite: false });
  const chevCount = Math.floor(world.trackLength / 55);
  const chev = new THREE.InstancedMesh(chevGeo, chevMat, chevCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < chevCount; i++) {
    const u = (i + 0.5) / chevCount;
    const p = sampleAt(world.samples, u);
    dummy.position.set(p.x, 0.14, p.z);
    dummy.rotation.set(0, Math.atan2(p.tx, p.tz) + Math.PI, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    chev.setMatrixAt(i, dummy.matrix);
  }
  scene.add(chev);
}

// ---------------- buildings / trees / lamps ----------------
function facadeTextures(seed) {
  const rand = (() => { let a = seed * 9301 + 49297; return () => { a = (a * 9301 + 49297) % 233280; return a / 233280; }; })();
  const diff = document.createElement('canvas'); diff.width = 128; diff.height = 256;
  const emis = document.createElement('canvas'); emis.width = 128; emis.height = 256;
  const dg = diff.getContext('2d'), eg = emis.getContext('2d');
  dg.fillStyle = '#ccd0d4'; dg.fillRect(0, 0, 128, 256);
  eg.fillStyle = '#000'; eg.fillRect(0, 0, 128, 256);
  const cols = 4, rows = 9;
  for (let ix = 0; ix < cols; ix++) for (let iy = 0; iy < rows; iy++) {
    const x = 10 + ix * 30, y = 12 + iy * 27;
    const lit = rand() < 0.32;
    dg.fillStyle = lit ? '#a9bfd2' : '#7d8fa3';
    dg.fillRect(x, y, 19, 16);
    dg.fillStyle = 'rgba(255,255,255,0.18)'; dg.fillRect(x, y, 19, 3);
    if (lit) {
      eg.fillStyle = rand() < 0.75 ? '#77592c' : '#8a6a34';
      eg.fillRect(x, y, 19, 16);
    }
  }
  dg.fillStyle = 'rgba(0,0,0,0.28)'; dg.fillRect(0, 240, 128, 16);
  dg.fillStyle = 'rgba(0,0,0,0.10)';
  for (let iy = 0; iy < rows; iy++) dg.fillRect(0, 12 + iy * 27 + 19, 128, 3);
  const t1 = new THREE.CanvasTexture(diff); t1.colorSpace = THREE.SRGBColorSpace;
  const t2 = new THREE.CanvasTexture(emis); t2.colorSpace = THREE.SRGBColorSpace;
  return { diff: t1, emis: t2 };
}
{
  const dummy = new THREE.Object3D();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  const roofGeo = new THREE.BoxGeometry(1.04, 1, 1.04); roofGeo.translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.2 });
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, world.buildings.length);
  const texByDistrict = DISTRICTS.map((d, i) => facadeTextures(77 + i * 131));
  const byDistrict = DISTRICTS.map(() => []);
  world.buildings.forEach((b, i) => byDistrict[b.district].push({ b, i }));
  const col = new THREE.Color();
  byDistrict.forEach((list, di) => {
    if (!list.length) return;
    const { diff, emis } = texByDistrict[di];
    const mat = new THREE.MeshStandardMaterial({
      map: diff, emissiveMap: emis, emissive: 0xffc27a, emissiveIntensity: 1.15,
      roughness: 0.82, metalness: 0.05, envMapIntensity: 0.25,
    });
    const mesh = new THREE.InstancedMesh(boxGeo, mat, list.length);
    list.forEach(({ b, i }, k) => {
      dummy.position.set(b.x, 0, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      mesh.setColorAt(k, col.set(b.color).lerp(new THREE.Color(0xffffff), 0.10));
      // roof slab
      dummy.position.set(b.x, b.h - 0.32, b.z);
      dummy.scale.set(b.w, 0.34, b.d);
      dummy.updateMatrix();
      roofs.setMatrixAt(i, dummy.matrix);
      roofs.setColorAt(i, col.set(b.roof));
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  });
  roofs.receiveShadow = true;
  scene.add(roofs);
}
{
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  // round trees
  const roundTrees = world.trees.filter(t => !t.palm);
  const palms = world.trees.filter(t => t.palm);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.4, 6); trunkGeo.translate(0, 1.2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e5138, roughness: 1 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, world.trees.length);
  const folGeo = new THREE.IcosahedronGeometry(1.9, 1); folGeo.scale(1, 0.82, 1);
  const folMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true, envMapIntensity: 0.2 });
  const fol = new THREE.InstancedMesh(folGeo, folMat, Math.max(1, roundTrees.length));
  const fol2 = new THREE.InstancedMesh(folGeo, folMat, Math.max(1, roundTrees.length));
  const palmTopGeo = (() => {
    const parts = [];
    for (let i = 0; i < 7; i++) {
      const cone = new THREE.ConeGeometry(0.30, 2.8, 5);
      cone.translate(0, 1.4, 0); cone.rotateZ(1.08); cone.rotateY((i / 7) * Math.PI * 2);
      parts.push(cone.toNonIndexed());
    }
    const merged = mergeGeometries(parts);
    merged.scale(1, 0.82, 1);
    return merged;
  })();
  const palmTops = new THREE.InstancedMesh(palmTopGeo, folMat.clone(), Math.max(1, palms.length));
  let ti = 0;
  world.trees.forEach((t) => {
    dummy.position.set(t.x, 0, t.z);
    dummy.rotation.set(t.palm ? (Math.sin(t.x) * 0.09) : 0, t.x * 0.7, t.palm ? 0.09 : 0);
    dummy.scale.set(t.s, t.s * (0.9 + (t.z % 5) * 0.04), t.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(ti++, dummy.matrix);
  });
  roundTrees.forEach((t, i) => {
    dummy.position.set(t.x, 3.1 * t.s, t.z);
    dummy.rotation.set(0, t.z * 0.9, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    fol.setMatrixAt(i, dummy.matrix);
    col.setHSL(0.26 + ((t.x * 13) % 7) * 0.008, 0.38, 0.3 + ((t.z % 9) * 0.012));
    fol.setColorAt(i, col);
    dummy.position.set(t.x + 1.05 * t.s, 2.5 * t.s, t.z + 0.55 * t.s);
    dummy.rotation.set(0.3, t.x * 1.7, 0.2);
    dummy.scale.setScalar(t.s * 0.62);
    dummy.updateMatrix();
    fol2.setMatrixAt(i, dummy.matrix);
    fol2.setColorAt(i, col);
  });
  palms.forEach((t, i) => {
    dummy.position.set(t.x + 0.25 * t.s, 2.85 * t.s, t.z + 0.15);
    dummy.rotation.set(0.18, t.z, 0.12);
    dummy.scale.set(t.s, t.s, t.s);
    dummy.updateMatrix();
    palmTops.setMatrixAt(i, dummy.matrix);
    col.setHSL(0.3, 0.42, 0.34);
    palmTops.setColorAt(i, col);
  });
  fol.castShadow = true; palmTops.castShadow = true;
  scene.add(trunks, fol, fol2, palmTops);

  // lamps
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 5.6, 7); poleGeo.translate(0, 2.8, 0);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.6, metalness: 0.6 });
  const poles = new THREE.InstancedMesh(poleGeo, lampMat, world.lamps.length);
  const headGeo = new THREE.SphereGeometry(0.24, 10, 8);
  const headMat = new THREE.MeshStandardMaterial({ color: 0x554422, emissive: 0xffd9a0, emissiveIntensity: 2.6 });
  const heads = new THREE.InstancedMesh(headGeo, headMat, world.lamps.length);
  world.lamps.forEach((l, i) => {
    dummy.position.set(l.x, 0, l.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    const near = sampleAt(world.samples, clamp((i / world.lamps.length), 0, 1));
    dummy.position.set(l.x - near.tz * l.side * 0.9, 5.6, l.z + near.tx * l.side * 0.9);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);
  });
  scene.add(poles, heads);

  // foundry chimneys + gallery sculptures
  const chimGeo = new THREE.CylinderGeometry(1.05, 1.5, 1, 12); chimGeo.translate(0, 0.5, 0);
  const chimMat = new THREE.MeshStandardMaterial({ color: 0x9a5b47, roughness: 0.9 });
  const chimneys = world.dressing.filter(d => d.kind === 'chimney');
  const chim = new THREE.InstancedMesh(chimGeo, chimMat, Math.max(1, chimneys.length));
  chimneys.forEach((d, i) => {
    dummy.position.set(d.x, 0, d.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, d.h, 1); dummy.updateMatrix();
    chim.setMatrixAt(i, dummy.matrix);
  });
  chim.castShadow = true; scene.add(chim);
  const sculpts = world.dressing.filter(d => d.kind === 'sculpture');
  const knot = new THREE.TorusKnotGeometry(1.5, 0.42, 64, 10);
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.28, metalness: 0.95, envMapIntensity: 1.3 });
  const plinthGeo = new THREE.CylinderGeometry(1.7, 2, 1, 10); plinthGeo.translate(0, 0.5, 0);
  const plinths = new THREE.InstancedMesh(plinthGeo, lampMat, Math.max(1, sculpts.length));
  const knots = new THREE.InstancedMesh(knot, goldMat, Math.max(1, sculpts.length));
  sculpts.forEach((d, i) => {
    dummy.position.set(d.x, 0, d.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
    plinths.setMatrixAt(i, dummy.matrix);
    dummy.position.set(d.x, 2.5, d.z); dummy.rotation.set(0.4, i * 1.3, 0.2); dummy.scale.setScalar(0.62 + (d.h % 3) * 0.08); dummy.updateMatrix();
    knots.setMatrixAt(i, dummy.matrix);
  });
  knots.castShadow = true; scene.add(plinths, knots);

  // mountains ring + clouds + harbour water
  const mtnGeo = new THREE.ConeGeometry(1, 1, 7); mtnGeo.translate(0, 0.5, 0);
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x8ea6c2, roughness: 1, flatShading: true, envMapIntensity: 0.15, fog: false });
  const mtns = new THREE.InstancedMesh(mtnGeo, mtnMat, 18);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + Math.sin(i * 7.3) * 0.12;
    const r = 1250 + ((i * 137) % 400);
    dummy.position.set(-20 + Math.cos(a) * r, -20, -90 + Math.sin(a) * r);
    dummy.rotation.set(0, i * 1.7, 0);
    dummy.scale.set(320 + (i * 53) % 200, 62 + (i * 71) % 85, 320 + (i * 29) % 180);
    dummy.updateMatrix();
    mtns.setMatrixAt(i, dummy.matrix);
  }
  scene.add(mtns);
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(1500, 520),
    new THREE.MeshStandardMaterial({ color: 0x2f6d8a, roughness: 0.16, metalness: 0.1, envMapIntensity: 1.4 }));
  ocean.rotation.x = -Math.PI / 2; ocean.position.set(-600, -0.6, 980);
  scene.add(ocean);
}
const clouds = [];
{
  const cloudTex = makeCanvas(256, 128, (g, w, h) => {
    for (const [cx, cy, r] of [[70, 72, 52], [128, 58, 64], [186, 74, 48], [110, 80, 58]]) {
      const grad = g.createRadialGradient(cx, cy, 2, cx, cy, r);
      grad.addColorStop(0, 'rgba(255,246,230,0.85)');
      grad.addColorStop(1, 'rgba(255,246,230,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    }
  });
  for (let i = 0; i < 12; i++) {
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
    const sc = 200 + (i * 67) % 220;
    spr.scale.set(sc, sc * 0.34, 1);
    spr.position.set(-1300 + i * 230 + (i % 3) * 90, 160 + (i * 37) % 95, -950 + (i * 211) % 1750);
    spr.userData.speed = 1.1 + (i % 4) * 0.45;
    clouds.push(spr); scene.add(spr);
  }
}

// ---------------- signs, gates, studio ----------------
function textSprite(text, { size = 54, color = '#f5d08a', pad = 26, weight = 900, bg = 'rgba(10,14,20,0.72)' } = {}) {
  const c = document.createElement('canvas');
  const g0 = c.getContext('2d');
  g0.font = `${weight} ${size}px system-ui, sans-serif`;
  const tw = Math.ceil(g0.measureText(text).width);
  c.width = tw + pad * 2; c.height = size + pad * 1.7;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(2, 2, c.width - 4, c.height - 4, 18); g.fill();
  g.strokeStyle = 'rgba(245,208,138,0.8)'; g.lineWidth = 3; g.stroke();
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 3);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  const H = 3.1;
  spr.scale.set(H * c.width / c.height, H, 1);
  return spr;
}

const gateVisuals = [];
{
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.55, metalness: 0.45 });
  const goldTrim = new THREE.MeshStandardMaterial({ color: 0x8a6a34, roughness: 0.35, metalness: 0.85, envMapIntensity: 1.1 });
  function makeArch(x, z, yaw, label, accent, big = false) {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z); grp.rotation.y = yaw;
    const H = big ? 10.5 : 7.6, W = big ? 10.5 : 8.6;
    for (const sx of [-1, 1]) {
      const pil = new THREE.Mesh(new RoundedBoxGeometry(0.95, H, 0.95, 2, 0.08), pillarMat);
      pil.position.set(sx * W, H / 2, 0); pil.castShadow = true; grp.add(pil);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.4, 1.25), goldTrim);
      cap.position.set(sx * W, H + 0.15, 0); grp.add(cap);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.5), goldTrim);
      foot.position.set(sx * W, 0.25, 0); grp.add(foot);
    }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(W * 2 + 1.6, 0.85, 0.9, 2, 0.08), pillarMat);
    beam.position.set(0, H + 0.35, 0); beam.castShadow = true; grp.add(beam);
    const stripMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: 1.1 });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(W * 2, 0.22, 0.24), stripMat);
    strip.position.set(0, H - 0.18, 0.48); grp.add(strip);
    const sign = textSprite(label, { size: big ? 62 : 52 });
    sign.position.set(0, H + 2.1, 0); grp.add(sign);
    // ground ring
    const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.5, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.9, 7.7, 40), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.16; grp.add(ring);
    scene.add(grp);
    return { grp, stripMat, ringMat, ring };
  }
  world.gates.forEach((g, i) => {
    const yaw = Math.atan2(g.tx, g.tz);
    const accent = g.finale ? 0xf5c65e : new THREE.Color(DISTRICTS[g.district].palette[1]).getHex();
    const v = makeArch(g.x, g.z, yaw, g.finale ? '★ STUDIO ★' : `DISTRICT ${g.district + 1}`, accent, g.finale);
    // beacon pillar of light for the next gate
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.15, 58, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: g.finale ? 0xf5c65e : 0x7ee6d8, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(g.x, 29, g.z);
    beacon.visible = false;
    scene.add(beacon);
    gateVisuals.push({ ...v, beacon, finale: g.finale });
  });
  // start arch + studio building
  const sp = sampleAt(world.samples, 0.001);
  makeArch(sp.x, sp.z, Math.atan2(sp.tx, sp.tz), 'NINE DISTRICTS', 0x39c2b0, false);
  const ep = sampleAt(world.samples, 1);
  const studio = new THREE.Group();
  const yawE = Math.atan2(ep.tx, ep.tz);
  studio.position.set(ep.x + ep.tx * 44, 0, ep.z + ep.tz * 44);
  studio.rotation.y = yawE + Math.PI;
  const sBody = new THREE.Mesh(new RoundedBoxGeometry(52, 17, 20, 3, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x39404c, roughness: 0.5, metalness: 0.4, envMapIntensity: 0.7 }));
  sBody.position.y = 8.5; sBody.castShadow = true; studio.add(sBody);
  const sGlass = new THREE.Mesh(new THREE.BoxGeometry(44, 10, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x1a2c3e, emissive: 0xffc98a, emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.7, envMapIntensity: 1.4 }));
  sGlass.position.set(0, 8, 10.2); studio.add(sGlass);
  const sTrim = new THREE.Mesh(new THREE.BoxGeometry(53, 0.7, 21),
    new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.3, metalness: 0.9, envMapIntensity: 1.2 }));
  sTrim.position.y = 17.3; studio.add(sTrim);
  const sSign = textSprite('CAR DESIGN STUDIO', { size: 56 });
  sSign.position.set(0, 21, 8); sSign.scale.multiplyScalar(2.1); studio.add(sSign);
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 9, 10), pillarMat);
    col.position.set(i * 9, 4.5, 12.5); col.castShadow = true; studio.add(col);
  }
  scene.add(studio);
}

// shards (instanced, bobbing)
const shardMesh = new THREE.InstancedMesh(
  new THREE.OctahedronGeometry(0.62),
  new THREE.MeshStandardMaterial({ color: 0x0b3542, emissive: 0x54e0ff, emissiveIntensity: 1.7, roughness: 0.2, metalness: 0.2 }),
  world.shards.length);
shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(shardMesh);

// ---------------- player + traffic ----------------
let playerCar = null, playerParts = {};
function rebuildPlayerCar() {
  if (playerCar) { scene.remove(playerCar); }
  const spec = CARS[selectedCarIdx];
  playerCar = buildPlayerCar(spec, new THREE.Color(spec.colors[selectedColorIdx]).getHex());
  playerParts = playerCar.userData;
  scene.add(playerCar);
  syncPlayerCar(0);
}
const trafficCars = world.traffic.map((tr) => {
  const m = buildTrafficCar(new THREE.Color(tr.color).getHex());
  scene.add(m);
  return m;
});

// particles
const smoke = new ParticlePool(420, { color: 0xd8cfc2, additive: false, opacity: 0.55 });
const sparks = new ParticlePool(320, { color: 0xffb85e, additive: true, opacity: 0.95 });
const magic = new ParticlePool(240, { color: 0x7ee6ff, additive: true, opacity: 0.95 });
scene.add(smoke.points, sparks.points, magic.points);

// ---------------- post-processing ----------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.65, 0.78);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let useBloom = true;

function applyQuality() {
  const q = settings.quality;
  const dpr = Math.min(devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1);
  renderer.setPixelRatio(dpr);
  composer.setPixelRatio?.(dpr);
  useBloom = q !== 'low';
  bloom.enabled = useBloom;
  bloom.strength = q === 'high' ? 0.55 : 0.35;
  const shadowRes = q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== shadowRes) {
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  onResize();
}
function onResize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
addEventListener('resize', onResize);

// ---------------- audio ----------------
const audio = new AudioEngine();

// ---------------- input ----------------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, drift: false, boost: false };
let autopilot = params.get('autopilot') === '1';
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Escape' || e.key.toLowerCase() === 'p') togglePause();
  if (e.key.toLowerCase() === 'c') cycleCamera();
  if (e.key.toLowerCase() === 'm') toggleMute();
  if (e.key.toLowerCase() === 'r' && mode === 'race') { resetToRoad(run); toast('BACK ON THE ROAD', 900); }
  if (e.key === 'Enter') {
    if (mode === 'title') startRace();
    else if (mode === 'result') restartRace();
    else if (mode === 'paused') togglePause(false);
  }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

function bindTouch(id, prop) {
  const el = $(id);
  const on = (e) => { e.preventDefault(); touch[prop] = true; el.classList.add('held'); };
  const off = (e) => { e.preventDefault(); touch[prop] = false; el.classList.remove('held'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
}
bindTouch('tLeft', 'left'); bindTouch('tRight', 'right'); bindTouch('tGas', 'gas');
bindTouch('tBrake', 'brake'); bindTouch('tDrift', 'drift'); bindTouch('tBoost', 'boost');
if (matchMedia('(pointer: coarse)').matches) $('touch').classList.add('on');

function readInput() {
  if (autopilot && mode === 'race') return autopilotInput(run);
  const throttle = (keys['w'] || keys['arrowup'] || touch.gas) ? 1 : (keys['s'] || keys['arrowdown'] || touch.brake) ? -1 : 0;
  let steer = 0;
  if (keys['a'] || keys['arrowleft'] || touch.left) steer -= 1;
  if (keys['d'] || keys['arrowright'] || touch.right) steer += 1;
  return {
    throttle, steer,
    handbrake: !!(keys[' '] || touch.drift),
    boost: !!(keys['shift'] || touch.boost),
  };
}

// ---------------- game state ----------------
let mode = 'title'; // title | countdown | race | paused | result
let countdownT = 0, countdownStep = -1, resultTimer = 0, finishCoast = 0;
let camMode = 0; const CAM_NAMES = ['CHASE', 'CHASE CLOSE', 'HOOD'];
const camPos = V3(0, 6, -14), camLook = V3(0, 1, 0);
let shakeAmt = 0, fovKick = 0, lastDistrictShown = -1, bannerTimer = 0, toastTimer = null;
let wheelSpin = 0, fpsAcc = 0, fpsN = 0, fpsVal = 0;

function toast(msg, ms = 1400) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function showBanner(main, sub) {
  $('bannerMain').textContent = main; $('bannerSub').textContent = sub;
  $('banner').classList.add('show');
  bannerTimer = 2.6;
}
function fmtTime(s) {
  s = Math.max(0, s);
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${m}:${String(ss).padStart(2, '0')}`;
}
function fmtTimeTenth(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${m}:${String(ss).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;
}

function syncPlayerCar(dt) {
  if (!playerCar) return;
  const body = playerCar;
  body.position.set(run.x, 0.02, run.z);
  body.rotation.set(0, run.heading, 0);
  // body roll/pitch: apply on inner visual via rotation order tweak
  const roll = clamp(-(run.steerVis || 0) * clamp(run.speed / 40, 0, 1) * 0.045, -0.06, 0.06);
  const pitch = clamp((keys['w'] ? -0.012 : keys['s'] ? 0.02 : 0) * clamp(run.speed / 30, 0, 1), -0.03, 0.035);
  body.rotation.z = roll; body.rotation.x = pitch;
  wheelSpin += (run.vf * dt) / 0.34;
  if (playerParts.wheels) for (const w of playerParts.wheels) w.rotation.x = wheelSpin;
  if (playerParts.frontPivots) for (const p of playerParts.frontPivots) p.rotation.y = -(run.steerVis || 0) * 0.42;
  if (playerParts.flame) {
    playerParts.flame.visible = !!run.boosting;
    if (run.boosting) playerParts.flame.scale.set(1, 0.8 + Math.random() * 0.7, 1);
  }
}

function buildCarCards() {
  const wrap = $('carCards'); wrap.innerHTML = '';
  CARS.forEach((spec, i) => {
    const card = document.createElement('button');
    card.className = 'carcard' + (i === selectedCarIdx ? ' sel' : '');
    const statBar = (label, v) => `<div class="stat"><span style="flex:0 0 52px">${label}</span><span class="bar"><i style="width:${Math.round(clamp(v, 0, 1) * 100)}%"></i></span></div>`;
    card.innerHTML = `<h3>${spec.name}</h3><p>${spec.blurb}</p>` +
      statBar('SPEED', (spec.top - 50) / 22) + statBar('ACCEL', (spec.accel - 17) / 11) + statBar('GRIP', (spec.grip - 6) / 4);
    card.addEventListener('click', () => {
      selectedCarIdx = i; selectedColorIdx = Math.min(selectedColorIdx, spec.colors.length - 1);
      run = createRun(world, spec);
      rebuildPlayerCar(); buildCarCards(); buildSwatches();
      audio.init(); audio.tone(660, 0.12, 'triangle', 0.08);
    });
    wrap.appendChild(card);
  });
}
function buildSwatches() {
  const wrap = $('swatches');
  wrap.querySelectorAll('.sw').forEach(el => el.remove());
  CARS[selectedCarIdx].colors.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'sw' + (i === selectedColorIdx ? ' sel' : '');
    b.style.background = c; b.title = c;
    b.addEventListener('click', () => {
      selectedColorIdx = i;
      if (playerParts.paint) playerParts.paint.color.set(c);
      if (playerParts.glow) playerParts.glow.material.color.set(c);
      buildSwatches();
    });
    wrap.appendChild(b);
  });
}

function showScreen(name) {
  for (const id of ['titleScreen', 'pauseScreen', 'settingsScreen', 'resultScreen']) {
    $(id).classList.toggle('hidden', id !== name);
  }
  const hudOn = (mode === 'race' || mode === 'countdown' || mode === 'paused');
  $('hud').classList.toggle('hidden', !hudOn);
  $('topButtons').classList.toggle('hidden', !(hudOn || mode === 'result'));
}
let settingsFrom = 'title';
function openSettings(from) {
  settingsFrom = from;
  showScreen('settingsScreen');
}
function closeSettings() {
  applySettingsLive();
  if (settingsFrom === 'pause') { showScreen('pauseScreen'); }
  else { mode = 'title'; showScreen('titleScreen'); }
}
function applySettingsLive() {
  audio.setVolumes(settings.music, settings.sfx, settings.muted);
  applyQuality();
  $('setQuality').value = settings.quality;
  $('setMusic').value = Math.round(settings.music * 100);
  $('setSfx').value = Math.round(settings.sfx * 100);
  $('setShake').checked = settings.shake;
  $('btnMute').textContent = settings.muted ? '✕' : '♪';
  saveSettings();
}
$('setQuality').addEventListener('change', (e) => { settings.quality = e.target.value; applySettingsLive(); });
$('setMusic').addEventListener('input', (e) => { settings.music = e.target.value / 100; applySettingsLive(); });
$('setSfx').addEventListener('input', (e) => { settings.sfx = e.target.value / 100; applySettingsLive(); });
$('setShake').addEventListener('change', (e) => { settings.shake = e.target.checked; saveSettings(); });
$('btnSettings').addEventListener('click', () => { audio.init(); openSettings('title'); });
$('btnSettingsBack').addEventListener('click', closeSettings);
$('btnSettingsP').addEventListener('click', () => openSettings('pause'));

function togglePause(force) {
  if (mode === 'race' || mode === 'countdown') {
    if (force === false) return;
    mode = 'paused';
    $('pauseTimer').textContent = fmtTime(run.timer);
    $('pauseDistrict').textContent = `${run.district + 1} — ${DISTRICTS[run.district].name.toUpperCase()}`;
    $('pauseScore').textContent = Math.round(run.score).toLocaleString();
    showScreen('pauseScreen');
    $('banner').classList.remove('show'); bannerTimer = 0;
    audio.engineOff();
  } else if (mode === 'paused') {
    mode = 'race';
    showScreen(null);
  }
}
function toggleMute() {
  settings.muted = !settings.muted;
  audio.init(); applySettingsLive();
}
function cycleCamera() {
  camMode = (camMode + 1) % 3;
  toast(`CAMERA: ${CAM_NAMES[camMode]}`, 900);
}
$('btnPause').addEventListener('click', () => togglePause());
$('btnMute').addEventListener('click', toggleMute);
$('btnCam').addEventListener('click', cycleCamera);
$('btnResume').addEventListener('click', () => togglePause());
$('btnRestartP').addEventListener('click', restartRace);
$('btnQuitP').addEventListener('click', () => toTitle());
$('btnAgain').addEventListener('click', restartRace);
$('btnTitleR').addEventListener('click', toTitle);
$('btnStart').addEventListener('click', startRace);

function startRace() {
  audio.init();
  run = createRun(world, CARS[selectedCarIdx]);
  lastDistrictShown = -1;
  mode = 'countdown'; countdownT = 0; countdownStep = -1;
  showScreen(null);
  syncPlayerCar(0);
  const sp = sampleAt(world.samples, 0.001);
  camPos.set(run.x - sp.tx * 13, 5.2, run.z - sp.tz * 13);
  camLook.set(run.x, 1.2, run.z);
}
function restartRace() { startRace(); }
function toTitle() {
  mode = 'title';
  run = createRun(world, CARS[selectedCarIdx]);
  lastDistrictShown = -1;
  audio.engineOff();
  showScreen('titleScreen');
  buildCarCards(); buildSwatches();
}

function rankFor(timeSec, score) {
  if (timeSec <= 148 && score >= 11000) return 'S';
  if (timeSec <= 185) return 'A';
  if (timeSec <= 230) return 'B';
  return 'C';
}
function showResult(won) {
  mode = 'result';
  $('resultTitle').textContent = won ? 'SUNRISE REACHED ☀' : 'OUT OF TIME';
  $('rank').textContent = won ? rankFor(run.time, run.score) : '—';
  $('rank').style.color = won ? '' : '#8899aa';
  $('rTime').textContent = won ? fmtTimeTenth(run.time) : fmtTimeTenth(run.time) + ' (timeout)';
  $('rScore').textContent = Math.round(run.score).toLocaleString();
  $('rTop').textContent = `${Math.round(run.topSpeed * 3.6)} km/h`;
  $('rNear').textContent = run.nearMisses;
  $('rShards').textContent = `${run.shardsGot} / ${world.shards.length}`;
  $('rDistrict').textContent = `${run.district + 1} — ${DISTRICTS[run.district].name}`;
  $('resultHint').textContent = won ? 'PRESS ENTER TO DRIVE AGAIN' : 'PRESS ENTER TO RETRY';
  showScreen('resultScreen');
  if (won) audio.fanfare(); else audio.fail();
}

// ---------------- events from sim ----------------
function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'gate') {
      const d = DISTRICTS[e.district];
      showBanner(`DISTRICT ${e.district + 1}`, d.name.toUpperCase());
      toast('+28s — GATE CLEARED', 1300);
      audio.gate();
      burstSparks(run.x, 3, run.z, 0x7ee6d8, 26, 7);
    } else if (e.type === 'shard') {
      audio.shard(run.combo);
      burstSparks(e.x, 1.3, e.z, 0x7ee6ff, 10, 4);
    } else if (e.type === 'nearMiss') {
      toast(`NEAR MISS! +${e.points}`, 1100);
      audio.nearMiss();
    } else if (e.type === 'collision') {
      audio.collision(e.strength);
      shakeAmt = Math.max(shakeAmt, e.strength * (settings.shake ? 0.5 : 0.12));
      burstSparks(run.x, 1, run.z, 0xffb85e, 12, 5);
    } else if (e.type === 'driftStart') {
      audio.driftStart();
    } else if (e.type === 'finish') {
      audio.finaleGate();
      finishCoast = 1;
      burstSparks(run.x, 3, run.z, 0xf5c65e, 34, 9);
      burstSparks(run.x, 3, run.z, 0x7ee6ff, 24, 7);
      toast('STUDIO REACHED!', 2200);
    } else if (e.type === 'timeout') {
      audio.engineOff();
      setTimeout(() => { if (mode === 'race') showResult(false); }, 900);
    }
  }
}
function burstSparks(x, y, z, color, n, power) {
  const pool = color === 0x7ee6ff ? magic : sparks;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, up = Math.random() * 0.9 + 0.2;
    pool.spawn(x, y, z, Math.cos(a) * power * Math.random(), up * power * 0.8, Math.sin(a) * power * Math.random(),
      0.5 + Math.random() * 0.6, 1.8 + Math.random() * 2.0, 0.85, 1.8, 1.4, -1.2);
  }
}

// ---------------- minimap ----------------
const mapCtx = $('minimap').getContext('2d');
const mapBounds = (() => {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const s of world.samples) { a = Math.min(a, s.x); b = Math.max(b, s.x); c = Math.min(c, s.z); d = Math.max(d, s.z); }
  return { minX: a, maxX: b, minZ: c, maxZ: d };
})();
function mapXY(x, z) {
  const pad = 8, W = 168, H = 140;
  const sx = (W - pad * 2) / (mapBounds.maxX - mapBounds.minX);
  const sz = (H - pad * 2) / (mapBounds.maxZ - mapBounds.minZ);
  const s = Math.min(sx, sz);
  const ox = (W - (mapBounds.maxX - mapBounds.minX) * s) / 2;
  const oz = (H - (mapBounds.maxZ - mapBounds.minZ) * s) / 2;
  return [ox + (x - mapBounds.minX) * s, oz + (z - mapBounds.minZ) * s];
}
function drawMinimap(t) {
  const g = mapCtx;
  g.clearRect(0, 0, 168, 140);
  // district tint segments
  for (let i = 0; i < 9; i++) {
    g.strokeStyle = DISTRICTS[i].palette[0] + '55';
    g.lineWidth = 5; g.beginPath();
    for (let j = 0; j <= 24; j++) {
      const u = (i + j / 24) / 9;
      const p = sampleAt(world.samples, u);
      const [px, py] = mapXY(p.x, p.z);
      if (j === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.4; g.beginPath();
  for (let i = 0; i < world.samples.length; i += 12) {
    const [px, py] = mapXY(world.samples[i].x, world.samples[i].z);
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.stroke();
  // gates
  world.gates.forEach((gt, i) => {
    const [px, py] = mapXY(gt.x, gt.z);
    const isNext = i === run.gateIdx;
    g.fillStyle = i < run.gateIdx ? '#39c2b0' : isNext ? '#f5c65e' : 'rgba(255,255,255,0.5)';
    g.beginPath(); g.arc(px, py, isNext ? 3.6 + Math.sin(t * 6) * 0.8 : 2.6, 0, 7); g.fill();
  });
  // traffic
  g.fillStyle = '#ff8a70';
  for (const tr of world.traffic) {
    const tp = trafficPos(world, tr, run.time);
    const [px, py] = mapXY(tp.x, tp.z);
    g.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
  }
  // car
  const [cx, cy] = mapXY(run.x, run.z);
  const ang = Math.atan2(Math.cos(run.heading), Math.sin(run.heading)); // canvas: y down = +z
  g.save(); g.translate(cx, cy); g.rotate(ang);
  g.fillStyle = '#f5d08a';
  g.beginPath(); g.moveTo(0, -6); g.lineTo(4.2, 5); g.lineTo(-4.2, 5); g.closePath(); g.fill();
  g.restore();
}

// ---------------- per-frame updates ----------------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
function updateCamera(dt, t) {
  if (mode === 'title') {
    const sp = sampleAt(world.samples, 0.014);
    const hd = Math.atan2(sp.tx, sp.tz);
    const a = hd + 0.78 + Math.sin(t * 0.12) * 0.38;
    const cx = sp.x + Math.sin(a) * 10.2, cz = sp.z + Math.cos(a) * 10.2;
    camera.position.set(cx, 2.6 + Math.sin(t * 0.17) * 0.5, cz);
    // aim at a point past/below the car so the car sits in the upper third, clear of the UI stack
    camera.lookAt(sp.x + (sp.x - cx) * 0.8, -4, sp.z + (sp.z - cz) * 0.8);
    return;
  }
  if (mode === 'result') {
    const a = t * 0.25;
    camera.position.lerp(_v1.set(run.x + Math.cos(a) * 9, 3.2, run.z + Math.sin(a) * 9), 1 - Math.exp(-dt * 1.6));
    camLook.lerp(_v2.set(run.x, 1.1, run.z), 1 - Math.exp(-dt * 2.5));
    camera.lookAt(camLook);
    return;
  }
  const fx = Math.sin(run.heading), fz = Math.cos(run.heading);
  if (camMode === 2 && mode !== 'title') {
    // hood cam
    _v1.set(run.x + fx * 0.85, 1.68, run.z + fz * 0.85);
    camera.position.lerp(_v1, 1 - Math.exp(-dt * 22));
    camLook.lerp(_v2.set(run.x + fx * 26, 0.9, run.z + fz * 26), 1 - Math.exp(-dt * 14));
    camera.lookAt(camLook);
    return;
  }
  const dist = camMode === 1 ? 7.6 : 11.5;
  const hgt = camMode === 1 ? 2.7 : 4.3;
  // drift swing: camera follows velocity direction a little
  let behindHx = run.heading;
  if (run.speed > 4) {
    const velH = Math.atan2(run.vx, run.vz);
    behindHx = run.heading + wrapAngle(velH - run.heading) * 0.35;
  }
  const bx = Math.sin(behindHx), bz = Math.cos(behindHx);
  let camDist = dist;
  for (const f of [1, 0.8, 0.62, 0.45, 0.3]) {
    const px = run.x - bx * dist * f, pz = run.z - bz * dist * f;
    let blocked = false;
    for (const b of world.buildings) {
      const dx = px - b.x, dz = pz - b.z;
      if (dx * dx + dz * dz > 900) continue;
      const c = Math.cos(-b.yaw), sn = Math.sin(-b.yaw);
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      if (Math.abs(lx) < b.w / 2 + 1.2 && Math.abs(lz) < b.d / 2 + 1.2) { blocked = true; break; }
    }
    camDist = dist * f;
    if (!blocked) break;
  }
  _v1.set(run.x - bx * camDist, hgt + run.speed * 0.008, run.z - bz * camDist);
  const k = 1 - Math.exp(-dt * (camMode === 1 ? 7 : 5));
  camera.position.lerp(_v1, k);
  if (shakeAmt > 0.003 && settings.shake) {
    camera.position.x += (Math.random() - 0.5) * shakeAmt * 1.4;
    camera.position.y += (Math.random() - 0.5) * shakeAmt * 1.0;
    shakeAmt *= Math.exp(-dt * 5);
  }
  const lookAhead = 4 + run.speed * 0.22;
  camLook.lerp(_v2.set(run.x + fx * lookAhead, 1.25, run.z + fz * lookAhead), 1 - Math.exp(-dt * 7));
  camera.lookAt(camLook);
}

const dummy = new THREE.Object3D();
function updateWorldVisuals(dt, t) {
  // shards
  world.shards.forEach((sh, i) => {
    if (sh.taken) { dummy.scale.setScalar(0.0001); dummy.position.set(sh.x, -5, sh.z); }
    else {
      dummy.position.set(sh.x, 1.15 + Math.sin(t * 2.2 + sh.phase) * 0.28, sh.z);
      dummy.scale.setScalar(1);
    }
    dummy.rotation.set(0.4, t * 2.4 + sh.phase, 0.2);
    dummy.updateMatrix();
    shardMesh.setMatrixAt(i, dummy.matrix);
  });
  shardMesh.instanceMatrix.needsUpdate = true;
  // traffic
  world.traffic.forEach((tr, i) => {
    const tp = trafficPos(world, tr, run.time);
    const m = trafficCars[i];
    m.position.set(tp.x, 0.02, tp.z);
    m.rotation.set(0, Math.atan2(tp.tx, tp.tz), 0);
    if (m.userData.wheels) for (const w of m.userData.wheels) w.rotation.x = (run.time * tr.speed) / 0.34;
  });
  // gates highlight
  gateVisuals.forEach((v, i) => {
    const isNext = i === run.gateIdx && (mode === 'race' || mode === 'countdown');
    const done = i < run.gateIdx;
    v.stripMat.emissiveIntensity = isNext ? 2.4 + Math.sin(t * 5) * 1.1 : done ? 0.7 : 1.0;
    v.ringMat.opacity = isNext ? 0.65 + Math.sin(t * 5) * 0.25 : done ? 0.22 : 0.4;
    v.beacon.visible = isNext;
    if (isNext) v.beacon.material.opacity = 0.07 + Math.sin(t * 3) * 0.025;
  });
  // clouds drift
  for (const c of clouds) {
    c.position.x += c.userData.speed * dt;
    if (c.position.x > 1500) c.position.x = -1500;
  }
  // dawn progression by route progress (+ a little by elapsed time on the title)
  const prog = clamp(run.nearestU, 0, 1);
  const sunEl = lerp(0.10, 0.42, prog);
  skyUniforms.uSunDir.value.set(0.72, sunEl, 0.42).normalize();
  sunDir.copy(skyUniforms.uSunDir.value);
  sun.intensity = lerp(2.4, 3.3, prog);
  sun.color.setHSL(lerp(0.075, 0.11, prog), lerp(0.85, 0.55, prog), lerp(0.62, 0.74, prog));
  hemi.intensity = lerp(0.8, 1.05, prog);
  scene.fog.color.setHSL(lerp(0.06, 0.09, prog), 0.62, lerp(0.66, 0.76, prog));
  renderer.toneMappingExposure = lerp(1.08, 1.18, prog);
  // sun shadow follows car (snapped)
  const sx = Math.round(run.x / 16) * 16, sz = Math.round(run.z / 16) * 16;
  sun.position.set(sx + sunDir.x * 260, sunDir.y * 260 + 60, sz + sunDir.z * 260);
  sun.target.position.set(sx, 0, sz);
  skyDome.position.copy(camera.position);
}

function spawnCarParticles(dt, t) {
  const fx = Math.sin(run.heading), fz = Math.cos(run.heading);
  const rx = fz, rz = -fx;
  const speed = run.speed;
  if (run.drifting && speed > 6) {
    for (const sideSign of [-1, 1]) {
      const wx = run.x - fx * 1.45 + rx * sideSign * 0.82;
      const wz = run.z - fz * 1.45 + rz * sideSign * 0.82;
      if (Math.random() < 0.75) {
        smoke.spawn(wx, 0.25, wz,
          -run.vx * 0.22 + (Math.random() - 0.5) * 2.4, 1 + Math.random() * 1.6, -run.vz * 0.22 + (Math.random() - 0.5) * 2.4,
          0.9 + Math.random() * 0.9, 2.6 + speed * 0.035, 0.42, 1.9, 1.6, 1.1);
      }
      if (Math.abs(run.vl) > 7 && Math.random() < 0.3) {
        sparks.spawn(wx, 0.3, wz, -run.vx * 0.3 + (Math.random() - 0.5) * 5, 1.5 + Math.random() * 2.5, -run.vz * 0.3 + (Math.random() - 0.5) * 5,
          0.35 + Math.random() * 0.3, 3.2, 0.85, 0.6, 1.8, -2.5);
      }
    }
  }
  if (run.offroad && speed > 5 && Math.random() < 0.6) {
    const bx = run.x - fx * 1.6, bz = run.z - fz * 1.6;
    smoke.spawn(bx + (Math.random() - 0.5) * 1.6, 0.4, bz + (Math.random() - 0.5) * 1.6,
      (Math.random() - 0.5) * 3, 1.8 + Math.random() * 2, (Math.random() - 0.5) * 3,
      0.7 + Math.random() * 0.7, 3.2, 0.36, 1.9, 1.8, 0.8);
  }
  if (run.boosting) {
    const bx = run.x - fx * 2.5, bz = run.z - fz * 2.5;
    magic.spawn(bx, 0.4, bz, run.vx * 0.55 - fx * 6 + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.8, run.vz * 0.55 - fz * 6 + (Math.random() - 0.5) * 1.6,
      0.35 + Math.random() * 0.3, 0.95, 0.55, 1.7, 1.6, -0.4);
    if (Math.random() < 0.5) fovKick = Math.min(1, fovKick + dt * 3);
  }
}

const pipsEl = $('pips');
for (let i = 0; i < 9; i++) { const d = document.createElement('div'); d.className = 'pip'; pipsEl.appendChild(d); }
function updateHUD(t) {
  if (mode !== 'race' && mode !== 'countdown' && mode !== 'paused') return;
  $('timer').textContent = fmtTime(run.timer);
  $('timer').classList.toggle('low', run.timer < 12 && mode === 'race');
  $('districtName').textContent = `${run.district + 1} · ${DISTRICTS[run.district].name.toUpperCase()}`;
  [...pipsEl.children].forEach((el, i) => {
    el.className = 'pip' + (i < run.gateIdx ? ' done' : i === run.gateIdx ? ' next' : '');
  });
  $('speedNum').textContent = Math.round(run.speed * 3.6);
  $('nitroFill').style.width = `${clamp(run.nitro, 0, 100)}%`;
  $('nitroFill').classList.toggle('full', run.nitro > 85);
  $('driftTag').textContent = run.drifting ? `DRIFTING ×${run.combo.toFixed(1)}` : (run.boosting ? 'NITRO!' : '');
  $('score').textContent = Math.round(run.score).toLocaleString();
  $('combo').textContent = run.combo > 1.05 ? `COMBO ×${run.combo.toFixed(1)}` : '';
  // gate arrow
  const g = world.gates[run.gateIdx];
  if (g) {
    const dx = g.x - run.x, dz = g.z - run.z;
    const dist = Math.hypot(dx, dz);
    const desired = Math.atan2(dx, dz);
    const rel = wrapAngle(desired - run.heading);
    $('gateArr').style.transform = `rotate(${-rel * 57.2958}deg)`;
    $('gateDist').textContent = dist < 1000 ? `${Math.round(dist)} m` : `${(dist / 1000).toFixed(1)} km`;
    $('gateArrow').style.opacity = dist < 26 ? 0.35 : 1;
  } else {
    $('gateArrow').style.opacity = 0;
  }
  if (!updateHUD._mm || t - updateHUD._mm > 0.1) { drawMinimap(t); updateHUD._mm = t; }
}

// ---------------- main loop ----------------
let lastT = performance.now(), simAcc = 0;
const TS = clamp(parseFloat(params.get('ts') || '1') || 1, 1, 8);
const SIM_DT = 1 / 120;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05 * TS, ((now - lastT) / 1000) * TS);
  lastT = now;
  const t = now / 1000;
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= 0.5) { fpsVal = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }

  if (mode === 'countdown') {
    countdownT += dt;
    const stepIdx = Math.floor(countdownT / 0.75);
    if (stepIdx !== countdownStep && stepIdx < 4) {
      countdownStep = stepIdx;
      const labels = ['3', '2', '1', 'GO!'];
      $('countdown').textContent = labels[stepIdx];
      $('countdown').classList.remove('hidden');
      audio.beep(stepIdx === 3);
      if (stepIdx === 3) mode = 'race';
    }
    if (countdownT > 3.4) { $('countdown').classList.add('hidden'); }
    const inp = autopilot ? null : readInput();
    const rev = inp ? Math.abs(inp.throttle) : 0.6;
    audio.engine(0.25 + rev * 0.5 + Math.sin(t * 9) * 0.05, rev, false, 0);
    audio.skid(0); audio.wind(0);
  } else if (mode === 'race') {
    $('countdown').classList.add('hidden');
    const input = readInput();
    simAcc += dt;
    let guard = 0; const guardMax = TS > 1 ? 72 : 10;
    while (simAcc >= SIM_DT && guard < guardMax) {
      const evs = stepRun(run, input, SIM_DT);
      if (evs.length) handleEvents(evs);
      simAcc -= SIM_DT; guard++;
    }
    if (guard >= guardMax) simAcc = 0;
    // district banner on entry
    if (run.district !== lastDistrictShown && run.time > 1.2) {
      lastDistrictShown = run.district;
      const d = DISTRICTS[run.district];
      showBanner(`DISTRICT ${run.district + 1} / 9`, d.name.toUpperCase());
    }
    if (run.finished && mode === 'race') {
      resultTimer += dt;
      audio.engine(clamp(run.speed / 60, 0, 1) * 0.4, 0, false, run.speed / 70);
      if (resultTimer > 2.2) { resultTimer = 0; showResult(true); }
    } else {
      audio.engine(mode === 'countdown' ? 0.4 : clamp(Math.abs(run.vf) / (run.spec.top * 1.08), 0, 1), input.throttle, run.boosting, run.speed / 75);
      audio.skid(run.drifting ? clamp(Math.abs(run.vl) / 9, 0.2, 1) : 0);
      audio.wind(run.speed / 75);
    }
    spawnCarParticles(dt, t);
  } else if (mode === 'title') {
    // idle engine off; car showcase ahead of the start arch
    if (playerCar) {
      const sp = sampleAt(world.samples, 0.014);
      playerCar.position.set(sp.x, 0.02, sp.z);
      playerCar.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
    }
  } else if (mode === 'result' && finishCoast > 0) {
    // gentle coast-out after finish
    run.x += run.vx * dt; run.z += run.vz * dt;
    run.vx *= Math.exp(-dt * 1.4); run.vz *= Math.exp(-dt * 1.4);
    if (Math.random() < 0.25) burstSparks(run.x, 3.2, run.z, 0xf5c65e, 3, 5);
  }

  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('banner').classList.remove('show'); }
  if (mode !== 'title') syncPlayerCar(dt);
  else if (playerParts.wheels) { /* parked */ }

  updateWorldVisuals(dt, t);
  updateCamera(dt, t);
  updateHUD(t);

  // FOV kick with boost / speed
  fovKick *= Math.exp(-dt * 2.2);
  const targetFov = (camMode === 2 ? 66 : 62) + (run.boosting ? 8 : 0) + clamp(run.speed / 70, 0, 1) * 4 + fovKick * 4;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 6));
    camera.updateProjectionMatrix();
  }
  $('windfx').style.opacity = mode === 'race' ? clamp((run.speed - 38) / 40, 0, 0.85) * (run.boosting ? 1 : 0.5) : 0;

  smoke.update(dt); sparks.update(dt); magic.update(dt);
  composer.render(); // always: OutputPass keeps sky/colour consistent at every quality
}

// ---------------- init ----------------
applyQuality();
applySettingsLive();
buildCarCards();
buildSwatches();
rebuildPlayerCar();
showScreen('titleScreen');
onResize();
requestAnimationFrame(frame);

// autopilot / tour hooks for automated testing & screenshots
function teleportToU(u, speedMul = 0) {
  const p = sampleAt(world.samples, u);
  run.x = p.x; run.z = p.z;
  run.heading = Math.atan2(p.tx, p.tz);
  run.vx = p.tx * run.speed * speedMul; run.vz = p.tz * run.speed * speedMul;
  run.hintIdx = Math.round(u * (world.samples.length - 1));
  const nearU = u;
  run.nearestU = nearU;
  run.gateIdx = world.gates.findIndex(g => g.u > u + 0.005);
  if (run.gateIdx < 0) run.gateIdx = world.gates.length - 1;
  run.timer = Math.max(run.timer, 60);
  camPos.set(run.x - p.tx * 12, 5, run.z - p.tz * 12);
  camera.position.copy(camPos);
  camLook.set(run.x, 1.2, run.z);
  syncPlayerCar(0);
}
window.__game = {
  version: '1.2.0',
  mode: () => mode,
  fps: () => fpsVal,
  snapshot: () => ({
    mode, time: +run.time.toFixed(2), timer: +run.timer.toFixed(1), gate: run.gateIdx,
    district: run.district, speedKmh: Math.round(run.speed * 3.6), score: Math.round(run.score),
    finished: run.finished, failed: run.failed, u: +run.nearestU.toFixed(3),
    x: +run.x.toFixed(1), z: +run.z.toFixed(1), nitro: Math.round(run.nitro),
    nearMisses: run.nearMisses, shards: run.shardsGot, topKmh: Math.round(run.topSpeed * 3.6),
  }),
  startRace, restartRace, toTitle, togglePause, cycleCamera,
  setAutopilot: (v) => { autopilot = !!v; },
  isAutopilot: () => autopilot,
  teleportToU,
  setCameraMode: (i) => { camMode = clamp(i, 0, 2); },
  setQuality: (q) => { settings.quality = q; applySettingsLive(); },
  run: () => run,
  world: () => world,
  car: () => playerCar,
  camera: () => camera,
};
if (params.get('autopilot') === '1') {
  startRace();
  mode = 'race';
  $('countdown').classList.add('hidden');
}
if (params.get('tour') !== null) {
  const d = clamp(parseInt(params.get('tour') || '0', 10), 0, 8);
  autopilot = params.get('autopilot') === '1' ? true : autopilot;
  startRace();
  mode = 'race';
  $('countdown').classList.add('hidden');
  teleportToU(clamp(d / 9 + 0.02, 0, 0.98), 0.4);
  run.timer = 999;
}
if (params.get('cam') !== null) camMode = clamp(parseInt(params.get('cam') || '0', 10), 0, 2);
