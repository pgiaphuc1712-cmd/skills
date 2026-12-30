import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, clamp } from '../util.js';
import { CANYON, makeHighway, makeCanyon } from './track.js';
import { canyonHeight, highwayHeight, CANYON_RIVER_OFFSET } from './terrain.js';
import { makeGlowMaterial, makeBuildingMaterial, makeLeafMaterial, makeWaterMaterial } from '../render/shared.js';

// ---------- road ribbon ----------
export function buildRibbon(track, { lat = 0, width = 10, y = null, uvScale = 1 / 8, closed = track.closed } = {}) {
  const n = track.n;
  const pos = [], uv = [], idx = [];
  const tmp = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = track.pts[i];
    const a = track.pts[Math.max(0, i - 1)], b = track.pts[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const rx = -tz, rz = tx;
    const cx = p.x + rx * lat, cz = p.z + rz * lat;
    const yy = (y ? y(i, p) : p.y);
    const s = track.cum[i];
    pos.push(cx - rx * width / 2, yy, cz - rz * width / 2);
    pos.push(cx + rx * width / 2, yy, cz + rz * width / 2);
    uv.push(0, s * uvScale, 1, s * uvScale);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  if (closed) {
    // seam quad with its own vertices so v runs continuously from the last sample back to the loop start
    const k = (n - 1) * 2;
    const b = pos.length / 3;
    pos.push(pos[0], pos[1], pos[2], pos[3], pos[4], pos[5]);
    uv.push(0, track.length * uvScale, 1, track.length * uvScale);
    idx.push(k, b, k + 1, k + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function makeRoadTexture(asphaltImg) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  if (asphaltImg) g.drawImage(asphaltImg, 0, 0, 512, 512); else { g.fillStyle = '#262a33'; g.fillRect(0, 0, 512, 512); }
  g.globalAlpha = 0.18; g.fillStyle = '#05070c'; g.fillRect(0, 0, 512, 512); g.globalAlpha = 1;
  // solid edge lines (u=0.03 and 0.97) and dashed lane dividers at 1/4, 1/2, 3/4 of width
  g.fillStyle = 'rgba(236,240,246,0.95)';
  g.fillRect(512 * 0.02, 0, 512 * 0.012, 512);
  g.fillRect(512 * 0.968, 0, 512 * 0.012, 512);
  g.fillStyle = 'rgba(255,205,96,0.9)';   // amber median edge
  g.fillRect(512 * 0.495, 0, 512 * 0.01, 512);
  g.fillStyle = 'rgba(230,236,244,0.85)';
  for (const u of [0.25, 0.75]) for (let y = 0; y < 512; y += 192) g.fillRect(512 * u - 3, y, 6, 110);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------- highway city ----------
export function buildHighwayCity({ scene, mats, quality, track, neonTexFactory }) {
  const rnd = mulberry32(2026);
  const group = new THREE.Group();
  scene.add(group);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const chunks = new Map();
  const chunkOf = (x, z) => { const k = Math.floor(x / 400) + ',' + Math.floor(z / 400); if (!chunks.has(k)) chunks.set(k, { b: [], n: [], lamps: [] }); return chunks.get(k); };
  const nearRoad = (x, z) => track.nearest(x, z).dist;

  const neon = [];
  const lampPos = [];
  const CELL = 96, STREET = 22, R = 2950;
  for (let gx = -R; gx <= R; gx += CELL) for (let gz = -R; gz <= R; gz += CELL) {
    const cx = gx + CELL / 2 + (rnd() - 0.5) * 6, cz = gz + CELL / 2 + (rnd() - 0.5) * 6;
    if (nearRoad(cx, cz) < 46) continue;
    if (highwayHeight(cx, cz) > 1) continue;
    // street lamps at block corners
    lampPos.push([gx, gz]);
    const n = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const w = 16 + rnd() * 26, d = 16 + rnd() * 26;
      const ox = (rnd() - 0.5) * (CELL - w - STREET), oz = (rnd() - 0.5) * (CELL - d - STREET);
      const x = cx + ox, z = cz + oz;
      if (nearRoad(x, z) < 34) continue;
      let h = 14 + Math.pow(rnd(), 2.2) * 210;
      if (rnd() < 0.12) h = 6 + rnd() * 10;
      const ch = chunkOf(x, z);
      ch.b.push({ x, y: h / 2, z, w, h, d, seed: rnd() * 100 });
      // setbacks / crowns
      if (h > 60 && rnd() < 0.6) ch.b.push({ x: x + (rnd() - 0.5) * w * 0.3, y: h + 4, z: z + (rnd() - 0.5) * d * 0.3, w: w * 0.5, h: 8, d: d * 0.5, seed: rnd() * 100 });
      if (h > 90 && rnd() < 0.5) ch.b.push({ x, y: h + 22, z, w: 1.2, h: 44, d: 1.2, seed: rnd() * 100 });
      // neon sign on a random face
      if (rnd() < 0.42) {
        const face = Math.floor(rnd() * 4);
        neon.push({ x, z, w, d, h, face, y: 6 + rnd() * (h - 12), c: Math.floor(rnd() * 3) });
      }
    }
  }
  // Build per-chunk instanced buildings
  let total = 0;
  const bMat = mats.building;
  for (const [key, ch] of chunks) {
    const count = ch.b.length;
    const geo = boxGeo.clone();
    const aDims = new Float32Array(count * 3), aSeed = new Float32Array(count);
    const mesh = new THREE.InstancedMesh(geo, bMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    ch.b.forEach((b, i) => {
      m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
      mesh.setMatrixAt(i, m);
      aDims.set([b.w, b.d, b.h], i * 3);
      aSeed[i] = b.seed;
    });
    geo.setAttribute('aDims', new THREE.InstancedBufferAttribute(aDims, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    total += count;
  }
  // Neon signs: instanced planes on building faces
  const neonByColor = [[], [], []];
  for (const s of neon) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]][s.face];
    const ox = dirs[0] * (s.face < 2 ? s.w / 2 + 0.25 : 0), oz = dirs[1] * (s.face >= 2 ? s.d / 2 + 0.25 : 0);
    const sx = s.face < 2 ? s.d * 0.4 : s.w * 0.4;
    const ang = Math.atan2(dirs[0], dirs[1]);
    neonByColor[s.c].push({ x: s.x + ox, y: s.y, z: s.z + oz, ang, sx: clamp(sx, 3, 12) });
  }
  const neonCols = [new THREE.Color(0.2, 1.0, 1.0), new THREE.Color(1.0, 0.2, 0.75), new THREE.Color(1.0, 0.62, 0.2)];
  neonByColor.forEach((arr, ci) => {
    if (!arr.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mats.neonFor(ci), arr.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
    arr.forEach((s, i) => {
      e.set(0, s.ang, 0); q.setFromEuler(e);
      m.compose(new THREE.Vector3(s.x, s.y, s.z), q, sc.set(s.sx, 1.6, 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  });
  // Street lamps (poles + sodium glows) at sampled block corners
  const lampsAtCorner = [];
  for (const [gx, gz] of lampPos) {
    for (let k = 0; k < 3; k++) {
      const x = gx + (k === 0 ? 0 : k === 1 ? CELL : CELL / 2), z = gz + (k === 2 ? 0 : CELL / 2 * (k === 1 ? 1 : 0));
      if (nearRoad(x, z) < 26) continue;
      lampsAtCorner.push({ x: x + 6, z: z + 6 });
    }
  }
  // highway lamps every 40m on both shoulders
  const L = track.length;
  for (let s = 0; s < L; s += 40) {
    const p = track.pointAt(s); const r = track.rightAt(s);
    lampsAtCorner.push({ x: p.x + r.x * 12.5, z: p.z + r.z * 12.5, hw: true });
    lampsAtCorner.push({ x: p.x - r.x * 12.5, z: p.z - r.z * 12.5, hw: true });
  }
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 9.5, 6);
  poleGeo.translate(0, 4.75, 0);
  const poles = new THREE.InstancedMesh(poleGeo, mats.pole, lampsAtCorner.length);
  const glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.5, 4.5), mats.lampGlow, lampsAtCorner.length);
  const mm = new THREE.Matrix4(), col = new THREE.Color(1.0, 0.6, 0.24);
  lampsAtCorner.forEach((l, i) => {
    mm.makeTranslation(l.x, 0, l.z); poles.setMatrixAt(i, mm);
    mm.makeTranslation(l.x, 9.6, l.z); glow.setMatrixAt(i, mm);
    glow.setColorAt(i, col);
  });
  poles.instanceMatrix.needsUpdate = true; glow.instanceMatrix.needsUpdate = true; glow.instanceColor.needsUpdate = true;
  poles.castShadow = false;
  group.add(poles, glow);
  // Light-wall barriers: white/red emissive beams along non-route corridors
  const walls = [];
  const wallEvery = 16;
  for (let s = 0; s < L; s += wallEvery) {
    const p = track.pointAt(s); const r = track.rightAt(s);
    for (const side of [-1, 1]) walls.push({ x: p.x + r.x * 58 * side, z: p.z + r.z * 58 * side, side, ang: track.headingAt(s) });
  }
  const lw = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55, 18), mats.lightWall, walls.length);
  const wq = new THREE.Quaternion(), we = new THREE.Euler();
  walls.forEach((w, i) => {
    we.set(0, w.ang, 0); wq.setFromEuler(we);
    mm.compose(new THREE.Vector3(w.x, 9, w.z), wq, new THREE.Vector3(1, 1, 1));
    lw.setMatrixAt(i, mm);
    lw.setColorAt(i, w.side < 0 ? new THREE.Color(2.4, 2.4, 2.6) : new THREE.Color(2.6, 0.22, 0.2));
  });
  lw.instanceMatrix.needsUpdate = true; lw.instanceColor.needsUpdate = true;
  group.add(lw);
  // Verge trees along the shoulders (leaf cards)
  const cards = [];
  const cardGeo = (() => {
    const a = new THREE.PlaneGeometry(4.6, 6.2); a.translate(0, 3.1, 0);
    const b = a.clone(); b.rotateY(Math.PI / 2);
    return mergeGeometries([a, b]);
  })();
  for (let s = 20; s < L; s += 32) {
    const p = track.pointAt(s); const r = track.rightAt(s);
    const side = rnd() < 0.5 ? -1 : 1;
    cards.push({ x: p.x + r.x * (16 + rnd() * 4) * side, z: p.z + r.z * (16 + rnd() * 4) * side, s: 0.9 + rnd() * 0.5 });
  }
  if (cards.length) {
    const trees = new THREE.InstancedMesh(cardGeo, mats.leaf, cards.length);
    cards.forEach((c, i) => { mm.compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, i, 0)), new THREE.Vector3(c.s, c.s, c.s)); trees.setMatrixAt(i, mm); });
    trees.castShadow = true; trees.instanceMatrix.needsUpdate = true;
    group.add(trees);
  }
  return { group, buildingCount: total, lampCount: lampsAtCorner.length, wallCount: walls.length };
}

// ---------- canyon ----------
export function buildCanyonDecor({ scene, mats, quality, track }) {
  const group = new THREE.Group(); scene.add(group);
  const rnd = mulberry32(8804);
  // River: wave shader along the gorge floor
  const river = new THREE.Mesh(buildRibbon(track, { lat: CANYON_RIVER_OFFSET, width: 26, y: (i, p) => p.y - 146, uvScale: 1 / 30 }), mats.water);
  river.receiveShadow = true;
  group.add(river);
  // Guardrails on the cliff edge (breakable segments)
  const railN = Math.floor(track.length / 5);
  const railGeo = new THREE.BoxGeometry(5.0, 0.46, 0.1); railGeo.translate(0, 0.66, 0);
  const postGeo = new THREE.BoxGeometry(0.16, 1.1, 0.16); postGeo.translate(0, 0.55, 0);
  const rails = new THREE.InstancedMesh(railGeo, mats.rail, railN);
  const posts = new THREE.InstancedMesh(postGeo, mats.rail, railN);
  const segs = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < railN; i++) {
    const s = i * 5 + 2.5;
    const p = track.pointAt(s); const t = track.tangentAt(s); const r = track.rightAt(s);
    const lat = CANYON.cliffU + 0.9;
    const x = p.x + r.x * lat, z = p.z + r.z * lat;
    e.set(0, Math.atan2(t.z, t.x) * -1 + Math.PI / 2, 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, p.y, z), q, sc); rails.setMatrixAt(i, m); posts.setMatrixAt(i, m);
    segs.push({ x, z, y: p.y, s, alive: true });
  }
  rails.instanceMatrix.needsUpdate = true; posts.instanceMatrix.needsUpdate = true;
  rails.castShadow = true;
  group.add(rails, posts);
  // Foliage on canyon walls (instanced leaf cards with translucency)
  const cardsN = Math.floor(900 * quality.foliage);
  const fGeo = (() => {
    const a = new THREE.PlaneGeometry(5, 6.5); a.translate(0, 3.25, 0);
    const b = a.clone(); b.rotateY(Math.PI / 2);
    return mergeGeometries([a, b]);
  })();
  const foliage = new THREE.InstancedMesh(fGeo, mats.leaf, cardsN);
  let placed = 0;
  for (let i = 0; placed < cardsN && i < cardsN * 8; i++) {
    const x = CANYON.x0 + rnd() * (CANYON.x1 - CANYON.x0);
    const cz = CANYON.centreZ(x);
    const side = rnd() < 0.7 ? -1 : 1;
    const dz = (14 + rnd() * 90) * side;
    const z = cz + dz;
    const y = canyonHeight(x, z);
    if (y < CANYON.roadY(x) - 40) continue;
    const sc2 = 0.7 + rnd() * 0.9;
    m.compose(new THREE.Vector3(x, y - 0.4, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 3, 0)), new THREE.Vector3(sc2, sc2, sc2));
    foliage.setMatrixAt(placed++, m);
  }
  foliage.count = placed;
  foliage.instanceMatrix.needsUpdate = true;
  foliage.castShadow = false;
  group.add(foliage);
  return { group, river, rails, posts, segs };
}

export function breakRail(decor, idx) {
  const { rails, posts } = decor;
  const z = new THREE.Matrix4().makeScale(0, 0, 0);
  rails.setMatrixAt(idx, z); posts.setMatrixAt(idx, z);
  rails.instanceMatrix.needsUpdate = true; posts.instanceMatrix.needsUpdate = true;
  decor.segs[idx].alive = false;
}
