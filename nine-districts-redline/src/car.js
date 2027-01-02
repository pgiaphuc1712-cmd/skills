// Procedural hypercar.
// Local space: +Z forward, +Y up, +X right, origin on the ground between axles.
// The body is a lofted hull (profile table -> smooth normals), with a glass
// canopy, aero, lights and four detailed wheels.

import * as THREE from 'three';
import { CARS } from './config.js';
import { clamp, smoothstep, lerp } from './route.js';

const M = 28; // points per cross-section ring
const LEN = 4.6;

// profile stations: t (0 tail -> 1 nose), floor height, shoulder height,
// max half width (at the belt line), half width at the roof line, half width at the floor
const STATIONS = [
  { t: 0.0, yB: 0.2, yT: 0.84, wB: 0.46, wM: 0.72, wT: 0.56 },
  { t: 0.06, yB: 0.16, yT: 0.88, wB: 0.54, wM: 0.84, wT: 0.64 },
  { t: 0.14, yB: 0.14, yT: 0.9, wB: 0.58, wM: 0.9, wT: 0.68 },
  { t: 0.24, yB: 0.13, yT: 0.89, wB: 0.58, wM: 0.92, wT: 0.66 },
  { t: 0.34, yB: 0.12, yT: 0.86, wB: 0.56, wM: 0.84, wT: 0.6 },
  { t: 0.44, yB: 0.12, yT: 0.82, wB: 0.55, wM: 0.8, wT: 0.58 },
  { t: 0.54, yB: 0.11, yT: 0.79, wB: 0.55, wM: 0.82, wT: 0.58 },
  { t: 0.64, yB: 0.11, yT: 0.76, wB: 0.56, wM: 0.88, wT: 0.6 },
  { t: 0.74, yB: 0.11, yT: 0.74, wB: 0.57, wM: 0.93, wT: 0.62 },
  { t: 0.82, yB: 0.11, yT: 0.7, wB: 0.56, wM: 0.9, wT: 0.58 },
  { t: 0.9, yB: 0.1, yT: 0.64, wB: 0.5, wM: 0.8, wT: 0.5 },
  { t: 0.96, yB: 0.1, yT: 0.54, wB: 0.4, wM: 0.66, wT: 0.4 },
  { t: 1.0, yB: 0.12, yT: 0.44, wB: 0.26, wM: 0.42, wT: 0.24 },
];

function profileAt(t) {
  t = clamp(t, 0, 1);
  let i = 0;
  while (i < STATIONS.length - 2 && STATIONS[i + 1].t < t) i++;
  const a = STATIONS[i];
  const b = STATIONS[Math.min(i + 1, STATIONS.length - 1)];
  const k = clamp((t - a.t) / Math.max(0.0001, b.t - a.t), 0, 1);
  const e = smoothstep(k);
  return {
    yB: lerp(a.yB, b.yB, e),
    yT: lerp(a.yT, b.yT, e),
    wB: lerp(a.wB, b.wB, e),
    wM: lerp(a.wM, b.wM, e),
    wT: lerp(a.wT, b.wT, e),
  };
}

function widthAtHeight(p, yn) {
  // yn 0 = floor, 1 = roof: widest at the belt line (~0.45)
  if (yn < 0.45) return lerp(p.wB, p.wM, smoothstep(yn / 0.45));
  return lerp(p.wM, p.wT, smoothstep((yn - 0.45) / 0.55));
}

function buildHullGeometry() {
  const N = 34;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const z = -LEN / 2 + t * LEN;
    const p = profileAt(t);
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      const cx = Math.cos(a);
      const sy = Math.sin(a);
      const ex = 3.6;
      const sx = Math.sign(cx) * Math.pow(Math.abs(cx), 2 / ex);
      const yy = Math.sign(sy) * Math.pow(Math.abs(sy), 2 / ex);
      const yn = 0.5 + 0.5 * yy;
      const w = widthAtHeight(p, yn);
      // plan taper: the nose and tail pull inboard a little in plan view
      const planTaper = 1 - 0.12 * Math.pow(Math.abs(t - 0.5) * 2, 3);
      let x = sx * w * planTaper;
      const y = lerp(p.yB, p.yT, yn);
      // shoulder crease: a slight inward tuck just under the belt line
      const crease = Math.exp(-Math.pow((yn - 0.52) * 7, 2)) * 0.018;
      x -= Math.sign(x) * crease;
      positions.push(x, y, z);
      uvs.push(j / M, t);
    }
  }

  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * M + j;
      const b = i * M + ((j + 1) % M);
      const c = (i + 1) * M + ((j + 1) % M);
      const d = (i + 1) * M + j;
      // wind outward (rings run counter-clockwise, so flip the quad)
      indices.push(a, c, b, a, d, c);
    }
  }

  // caps (nose + tail) as fans around the ring centroid
  const capFan = (ringStart, flip) => {
    const centre = new THREE.Vector3();
    for (let j = 0; j < M; j++) {
      centre.x += positions[(ringStart + j) * 3];
      centre.y += positions[(ringStart + j) * 3 + 1];
      centre.z += positions[(ringStart + j) * 3 + 2];
    }
    centre.multiplyScalar(1 / M);
    const ci = positions.length / 3;
    positions.push(centre.x, centre.y, centre.z);
    uvs.push(0.5, flip ? 1 : 0);
    for (let j = 0; j < M; j++) {
      const a = ringStart + j;
      const b = ringStart + ((j + 1) % M);
      if (flip) indices.push(ci, b, a);
      else indices.push(ci, a, b);
    }
  };
  capFan((N - 1) * M, true);
  capFan(0, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// canopy: raked glass from the cowl to the rear deck
function buildCanopyGeometry(inset = 0) {
  const N = 14;
  const rings = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const z = -1.02 + t * 2.28;
    // longitudinal dome: tall at the rear, raked down at the windscreen
    const top = 0.98 - 0.34 * smoothstep(Math.max(0, (t - 0.45) / 0.55)) + 0.04 * Math.sin(t * Math.PI);
    const base = 0.66;
    const halfW = 0.54 - 0.16 * Math.max(0, t - 0.55) - 0.06 * Math.max(0, 0.2 - t);
    const pts = [];
    for (let j = 0; j < 16; j++) {
      const a = (j / 16) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const sx = Math.sign(cx) * Math.pow(Math.abs(cx), 0.62);
      const sy = Math.sign(cy) * Math.pow(Math.abs(cy), 0.62);
      const yn = 0.5 + 0.5 * sy;
      pts.push(
        new THREE.Vector3(
          sx * halfW * (1 - inset * 0.2),
          base + (top - base) * yn,
          z,
        ),
      );
    }
    rings.push(pts);
  }
  const positions = [];
  const indices = [];
  rings.forEach((r) => r.forEach((p) => positions.push(p.x, p.y, p.z)));
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < 16; j++) {
      const a = i * 16 + j;
      const b = i * 16 + ((j + 1) % 16);
      const c = (i + 1) * 16 + ((j + 1) % 16);
      const d = (i + 1) * 16 + j;
      indices.push(a, c, b, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function liveryTexture(car) {
  // u wraps around the hull (0 = right belt, 0.25 = roof, 0.5 = left belt, 0.75 = floor)
  // v runs tail (0) -> nose (1)
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const paint = new THREE.Color(car.paint);
  const accent = new THREE.Color(car.accent);
  const accent2 = new THREE.Color(car.accent2);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, paint.clone().multiplyScalar(0.72).getStyle());
  grad.addColorStop(0.35, paint.getStyle());
  grad.addColorStop(1, paint.clone().multiplyScalar(0.86).getStyle());
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // twin racing stripes over the roof (u ~ 0.25)
  const stripe = (u0, u1, color, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(u0 * w, 0, (u1 - u0) * w, h);
    ctx.globalAlpha = 1;
  };
  stripe(0.198, 0.232, accent.getStyle(), 0.95);
  stripe(0.268, 0.302, accent.getStyle(), 0.95);
  stripe(0.238, 0.248, accent2.getStyle(), 0.7);

  // side blades running the length of the car
  for (const u of [0.02, 0.48]) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(u * w - 34, h * 0.3);
    ctx.lineTo(u * w + 34, h * 0.3);
    ctx.lineTo(u * w + 22, h * 0.62);
    ctx.lineTo(u * w - 46, h * 0.62);
    ctx.closePath();
    ctx.fillStyle = accent.getStyle();
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // nose mask
  ctx.fillStyle = accent.clone().multiplyScalar(0.9).getStyle();
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, w, h * 0.055);
  ctx.globalAlpha = 1;

  // livery wordmarks on the doors
  ctx.save();
  ctx.translate(w * 0.045, h * 0.5);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '700 34px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(car.livery, 0, 0);
  ctx.restore();

  // collection number roundel on both flanks
  for (const u of [0.0, 0.5]) {
    ctx.beginPath();
    ctx.arc(u * w, h * 0.44, 46, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,12,16,0.9)';
    ctx.fill();
    ctx.strokeStyle = accent2.getStyle();
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 44px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(car.name.split(' ')[1]?.replace('K-', '') || '09', u * w, h * 0.45);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function tireTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a0a0c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#131317';
  for (let i = 0; i < 32; i++) ctx.fillRect(i * 16, 12, 7, 104);
  ctx.fillStyle = 'rgba(210,215,225,0.4)';
  ctx.font = '700 22px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RIFT SPORT', 256, 40);
  ctx.fillText('09', 256, 100);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function radialShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 128, 8, 64, 128, 118);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  return new THREE.CanvasTexture(c);
}

export function buildCar(carKey, { envMap, shadow = true } = {}) {
  const car = CARS.find((c) => c.key === carKey) || CARS[0];
  const root = new THREE.Group();
  root.name = 'heroCar';
  const body = new THREE.Group();
  root.add(body);

  const paintMat = new THREE.MeshPhysicalMaterial({
    map: liveryTexture(car),
    color: 0xffffff,
    metalness: 0.22,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    envMapIntensity: 0.6,
    envMap: envMap || null,
  });
  const shell = new THREE.Mesh(buildHullGeometry(), paintMat);
  shell.castShadow = shadow;
  body.add(shell);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1420,
    metalness: 0.35,
    roughness: 0.05,
    transparent: true,
    opacity: 0.9,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMap: envMap || null,
    envMapIntensity: 2.4,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(buildCanopyGeometry(), glassMat);
  body.add(canopy);

  const darkMat = new THREE.MeshPhysicalMaterial({
    color: 0x08090c,
    metalness: 0.35,
    roughness: 0.5,
    clearcoat: 0.5,
    envMap: envMap || null,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x101217,
    metalness: 0.72,
    roughness: 0.34,
    envMap: envMap || null,
    envMapIntensity: 1.1,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(car.accent),
    metalness: 0.45,
    roughness: 0.3,
    emissive: new THREE.Color(car.accent).multiplyScalar(0.12),
  });
  const accent2Mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(car.accent2),
    toneMapped: false,
  });

  // ---- aero ----
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.045, 0.5), carbonMat);
  splitter.position.set(0, 0.1, 2.06);
  body.add(splitter);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.44), carbonMat);
    plate.position.set(side * 0.94, 0.17, 2.06);
    body.add(plate);
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.2), carbonMat);
    canard.position.set(side * 0.7, 0.28, 2.02);
    canard.rotation.z = side * 0.16;
    body.add(canard);
    // side skirt
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.7), carbonMat);
    skirt.position.set(side * 0.82, 0.16, -0.1);
    body.add(skirt);
    // fender vent behind each front wheel
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.34), darkMat);
    vent.position.set(side * 0.9, 0.5, 0.72);
    body.add(vent);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.2, 0.42), carbonMat);
  diffuser.position.set(0, 0.19, -2.1);
  body.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.4), carbonMat);
    fin.position.set(i * 0.32, 0.22, -2.1);
    body.add(fin);
  }

  // rear wing
  const wing = new THREE.Group();
  wing.position.set(0, 0.92, -1.94);
  const plane = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.045, 0.44), carbonMat);
  plane.rotation.x = -0.16;
  wing.add(plane);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.09, 0.055), accentMat);
  lip.position.set(0, 0.055, -0.25);
  wing.add(lip);
  for (const side of [-1, 1]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.5), carbonMat);
    endplate.position.set(side * 0.9, 0.0, 0.0);
    wing.add(endplate);
    const stay = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.24), carbonMat);
    stay.position.set(side * 0.62, -0.2, 0.02);
    wing.add(stay);
  }
  body.add(wing);

  // roof scoop + engine louvres
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.5), darkMat);
  scoop.position.set(0, 0.98, -0.66);
  body.add(scoop);
  for (let i = 0; i < 6; i++) {
    const louvre = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.028, 0.08), carbonMat);
    louvre.position.set(0, 0.84 - i * 0.012, -1.18 - i * 0.13);
    body.add(louvre);
  }

  // ---- lights ----
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3d6, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2214, toneMapped: false });
  const tailGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff2a1a,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.14), headMat);
    lamp.position.set(side * 0.52, 0.53, 2.0);
    lamp.rotation.y = side * -0.18;
    body.add(lamp);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.07), accent2Mat);
    drl.position.set(side * 0.72, 0.42, 1.92);
    drl.rotation.z = side * 0.24;
    body.add(drl);
    const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.03), carbonMat);
    mirrorStalk.position.set(side * 0.73, 0.72, 0.72);
    body.add(mirrorStalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.17), carbonMat);
    mirror.position.set(side * 0.85, 0.74, 0.76);
    body.add(mirror);
  }
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.045, 0.04), tailMat);
  tailBar.position.set(0, 0.7, -2.27);
  body.add(tailBar);
  const tailGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.14), tailGlowMat);
  tailGlow.position.set(0, 0.7, -2.3);
  tailGlow.rotation.y = Math.PI;
  body.add(tailGlow);

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x40444e,
    metalness: 1,
    roughness: 0.22,
    envMap: envMap || null,
  });
  const exhausts = [];
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.088, 0.22, 12, 1, true), exhaustMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.3, 0.34, -2.2);
    body.add(pipe);
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(0.066, 12),
      new THREE.MeshBasicMaterial({ color: 0x140000, toneMapped: false }),
    );
    inner.position.set(side * 0.3, 0.34, -2.3);
    inner.rotation.y = Math.PI;
    body.add(inner);
    exhausts.push(pipe);
  }

  // headlight volume
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c8,
    transparent: true,
    opacity: 0.05,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beams = new THREE.Group();
  for (const side of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 18, 10, 1, true), coneMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(side * 0.5, 0.5, 9.4);
    beams.add(cone);
  }
  body.add(beams);

  // ---- wheels ----
  const wheels = [];
  const tireGeo = new THREE.CylinderGeometry(0.355, 0.355, 0.3, 26, 1, false);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.235, 0.235, 0.31, 22);
  rimGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({
    map: tireTexture(),
    color: 0x6a6c72,
    roughness: 0.95,
    metalness: 0.02,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(car.rim),
    metalness: 1,
    roughness: 0.2,
    envMap: envMap || null,
    envMapIntensity: 1.4,
  });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x25262c, metalness: 0.9, roughness: 0.5 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xff5320,
    metalness: 0.4,
    roughness: 0.35,
    emissive: 0x2a0800,
  });
  const spokeGeo = new THREE.BoxGeometry(0.24, 0.055, 0.035);
  const axleZ = [1.38, -1.4];
  axleZ.forEach((z, wi) => {
    for (const side of [-1, 1]) {
      const hub = new THREE.Group();
      hub.position.set(side * 0.8, 0.355, z);
      const spin = new THREE.Group();
      hub.add(spin);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      spin.add(tire);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      spin.add(rim);
      for (let i = 0; i < 5; i++) {
        const holder = new THREE.Group();
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        spoke.position.set(side * 0.13, 0.115, 0);
        spoke.rotation.set(0, 0, Math.PI / 2);
        holder.add(spoke);
        holder.rotation.x = (i / 5) * Math.PI * 2;
        spin.add(holder);
      }
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.024, 18), discMat);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * 0.05;
      spin.add(disc);
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.15, 0.08), caliperMat);
      caliper.position.set(side * 0.07, 0.11, 0);
      hub.add(caliper);
      // arch flare
      const flare = new THREE.Mesh(
        new THREE.TorusGeometry(0.44, 0.05, 6, 20, Math.PI * 1.05),
        carbonMat,
      );
      flare.rotation.y = Math.PI / 2;
      flare.rotation.z = Math.PI * 0.06;
      flare.position.set(side * 0.9, 0.4, z);
      flare.scale.set(1, wi === 0 ? 1.02 : 1.1, 1.28);
      body.add(flare);
      body.add(hub);
      wheels.push({ hub, spin, side, front: wi === 0 });
    }
  });

  // exhaust flames
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x8ad4ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const flames = new THREE.Group();
  exhausts.forEach((pipe) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.1, 1.6, 9, 1, true), flameMat);
    f.rotation.x = Math.PI / 2;
    f.position.set(pipe.position.x, pipe.position.y, pipe.position.z - 0.78);
    flames.add(f);
  });
  body.add(flames);

  // soft contact shadow so the car is grounded even in faint light
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 6.4),
    new THREE.MeshBasicMaterial({
      map: radialShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      color: 0x000000,
    }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  root.add(blob);

  return {
    root,
    body,
    wheels,
    tailMat,
    tailGlowMat,
    headMat,
    beams,
    wing,
    exhausts,
    paintMat,
    glassMat,
    flameMat,
    boostFlame: flames,
    blob,
    car,
  };
}
