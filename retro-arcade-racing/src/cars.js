// Car Design Studio GLB handling.
// - Tidewater '63: 166 meshes / named wheel pivots. Lumen C-05: 1024 meshes.
// Both are merged by material into ~25 draw calls at load (static parts only),
// while wheels (spin + steer pivots), front calipers (steer only) and the
// Lumen pop-up headlights (animated hinge nodes) stay articulated.
// Paint, brake and headlight materials are cloned per car for liveries/lights.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAR_TYPES = {
  tidewater: {
    id: 'tidewater',
    name: 'TIDEWATER “63”',
    tag: 'Oval-Track GT Racer · works teal/ivory, copper wheels',
    specs: '4.64 m · V8 · 220 km/h',
    orientY: 0,               // GLB nose = +Z  ->  physics forward +Z
    spinAxis: 'x', spinSign: 1,
    wheelR: 0.325, wheelbase: 2.79,
    paintName: 'Paint_Tidewater_Clearcoat', paintMode: 'tint',
    brakeNames: ['Light_Red', 'Lens_SmokedRed'],
    headNames: ['Light_White', 'Lens_Clear', 'Lens_Projector'],
    vmax: 61, accel: 10.5,
    exhaust: [[0.48, 0.30, -2.28], [-0.48, 0.30, -2.28]], exhaustDir: [0, 0, -1],
    headlightLocal: [[0.68, 0.62, 2.12], [-0.68, 0.62, 2.12]],
    headlightTarget: [[0.68, 0.1, 9], [-0.68, 0.1, 9]],
    defaultTint: 0xffffff,
  },
  lumen: {
    id: 'lumen',
    name: 'LUMEN C–05',
    tag: 'Pop-up headlight coupé · ice silver over bordeaux',
    specs: '4.45 m · twin-light · 232 km/h',
    orientY: Math.PI / 2,     // GLB nose = -X  ->  rotate to +Z
    spinAxis: 'z', spinSign: 1,
    wheelR: 0.335, wheelbase: 2.604,
    paintName: '01 | ice silver', paintMode: 'replace',
    brakeNames: ['23 | vermilion', '09 | ruby light guide'],
    headNames: ['08 | ion DRL'],
    vmax: 64.5, accel: 11.5,
    exhaust: [[2.18, 0.42, 0.55], [2.18, 0.42, -0.55]], exhaustDir: [1, 0, 0],
    headlightLocal: [[-2.12, 0.78, 0.55], [-2.12, 0.78, -0.55]],
    headlightTarget: [[-9, 0.1, 0.55], [-9, 0.1, -0.55]],
    defaultTint: 0xaebfd0,
  },
};

export function decodeBase64(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  const CH = 0x8000;
  for (let i = 0; i < len; i += CH) {
    const s = bin.slice(i, i + CH);
    for (let j = 0; j < s.length; j++) bytes[i + j] = s.charCodeAt(j);
  }
  return bytes.buffer;
}

const CORNERS = ['FL', 'FR', 'RL', 'RR'];
function cornerOf(name) {
  const m = name && name.match(/(FL|FR|RL|RR)$/);
  return m ? m[1] : null;
}

export async function loadCarTemplate(arrayBuffer, cfg) {
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(arrayBuffer);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  // ---- classify articulated subtrees --------------------------------------
  const spinParts = [];                       // {node, corner}
  const steerCaliperParts = [];               // front calipers: steer, never spin
  const popupNodes = [];                      // Lumen Popup_L / Popup_R
  const walk = (node, blocked) => {
    let nowBlocked = blocked;
    if (!blocked) {
      const name = node.name || '';
      const corner = cornerOf(name);
      const isCaliper = /caliper/i.test(name);
      const isStaticCornerPart = /arch_liner|hose|duct|liner/i.test(name);
      if (/^Popup_[LR]$/.test(name)) {
        popupNodes.push(node);
        nowBlocked = true;
      } else if (corner && isCaliper && (corner === 'FL' || corner === 'FR')) {
        steerCaliperParts.push({ node, corner });
        nowBlocked = true;
      } else if (corner && !isCaliper && !isStaticCornerPart && !/^steering/i.test(name)) {
        spinParts.push({ node, corner });
        nowBlocked = true;
      }
    }
    for (const ch of [...node.children]) walk(ch, nowBlocked);
  };
  walk(root, false);
  root.updateMatrixWorld(true);

  // ---- build steer/spin pivots --------------------------------------------
  const wp = new THREE.Vector3();
  const rigInfo = { spin: {}, steerGroups: {}, popups: {} };
  for (const corner of CORNERS) {
    const parts = spinParts.filter((p) => p.corner === corner);
    if (!parts.length) continue;
    parts[0].node.getWorldPosition(wp);
    const local = root.worldToLocal(wp.clone());
    const steerG = new THREE.Group();
    steerG.name = 'STEER_' + corner;
    steerG.position.copy(local);
    root.add(steerG);
    const spinG = new THREE.Group();
    spinG.name = 'SPIN_' + corner;
    steerG.add(spinG);
    root.updateMatrixWorld(true);
    for (const p of parts) spinG.attach(p.node);
    rigInfo.spin[corner] = spinG;
    rigInfo.steerGroups[corner] = [steerG];
  }
  for (const { node, corner } of steerCaliperParts) {
    node.getWorldPosition(wp);
    const local = root.worldToLocal(wp.clone());
    const g = new THREE.Group();
    g.name = 'CALI_' + corner;
    g.position.copy(local);
    root.add(g);
    root.updateMatrixWorld(true);
    g.attach(node);
    if (!rigInfo.steerGroups[corner]) rigInfo.steerGroups[corner] = [];
    rigInfo.steerGroups[corner].push(g);
  }
  for (const node of popupNodes) {
    rigInfo.popups[node.name.replace('Popup_', '')] = {
      node, q0: node.quaternion.clone(),
    };
  }

  // ---- merge static geometry by material ------------------------------------
  root.updateMatrixWorld(true);
  const keepSet = new Set();
  const keepSubtree = (o) => o.traverse((c) => keepSet.add(c));
  for (const g of Object.values(rigInfo.spin)) keepSubtree(g);
  for (const arr of Object.values(rigInfo.steerGroups)) for (const g of arr) keepSubtree(g);
  for (const p of Object.values(rigInfo.popups)) keepSubtree(p.node);

  const brakeNameSet = new Set(cfg.brakeNames);
  const headNameSet = new Set(cfg.headNames);
  const staticMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh || keepSet.has(o)) return;
    const m = o.material;
    if (Array.isArray(m)) return;
    if (brakeNameSet.has(m.name) || headNameSet.has(m.name)) return; // keep unmerged (emissive control)
    staticMeshes.push(o);
  });

  const buckets = new Map(); // material -> [{geo, matrixWorld, mesh}]
  for (const mesh of staticMeshes) {
    const mat = mesh.material;
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push({ mesh, geo: mesh.geometry, matrix: mesh.matrixWorld.clone() });
  }
  const removedMeshes = new Set();
  for (const [mat, list] of buckets) {
    const bucketHasUv1 = list.some((e) => e.geo.getAttribute('uv1'));
    const geoms = [];
    let ok = true;
    for (const e of list) {
      let g = e.geo.index ? e.geo.toNonIndexed() : e.geo.clone();
      // normalize attributes to position/normal/uv (+uv1 if bucket uses it)
      for (const attr of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv', 'uv1'].includes(attr)) g.deleteAttribute(attr);
      }
      const count = g.getAttribute('position').count;
      if (!g.getAttribute('uv')) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      if (bucketHasUv1 && !g.getAttribute('uv1')) {
        g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      if (!bucketHasUv1 && g.getAttribute('uv1')) g.deleteAttribute('uv1');
      g.morphAttributes = {};
      g.applyMatrix4(e.matrix);
      geoms.push(g);
    }
    let merged = null;
    try { merged = mergeGeometries(geoms, false); } catch (err) { ok = false; }
    if (ok && merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = 'merged_' + (mat.name || 'mat');
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = false;
      root.add(mesh);
      for (const e of list) removedMeshes.add(e.mesh);
    }
  }
  // dispose original geometries only when every user was removed
  const geoUsers = new Map();
  root.traverse((o) => {
    if (o.isMesh) {
      if (!geoUsers.has(o.geometry)) geoUsers.set(o.geometry, []);
      geoUsers.get(o.geometry).push(o);
    }
  });
  for (const mesh of removedMeshes) {
    mesh.parent?.remove(mesh);
    const users = geoUsers.get(mesh.geometry) || [];
    if (users.every((u) => removedMeshes.has(u))) mesh.geometry.dispose();
  }

  // shadows on articulated parts too
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !o.material.transparent;
      o.receiveShadow = false;
    }
  });

  return { root, cfg, rigInfo };
}

export function buildCarInstance(template, tintHex) {
  const cfg = template.cfg;
  const group = template.root.clone(true);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = group.userData._c !== false ? o.castShadow : false; } });

  const paintMat = findMaterial(template.root, cfg.paintName);
  const brakeMats = cfg.brakeNames.map((n) => findMaterial(template.root, n)).filter(Boolean);
  const headMats = cfg.headNames.map((n) => findMaterial(template.root, n)).filter(Boolean);
  const paintSet = paintMat ? new Set([paintMat]) : new Set();
  const brakeSet = new Set(brakeMats);
  const headSet = new Set(headMats);
  const swap = new Map();
  const cloneOnce = (m) => { if (!swap.has(m)) swap.set(m, m.clone()); return swap.get(m); };

  let paintClone = null;
  if (paintMat) {
    paintClone = cloneOnce(paintMat);
    const tint = new THREE.Color();
    if (Array.isArray(tintHex)) tint.setRGB(tintHex[0], tintHex[1], tintHex[2]);
    else tint.set(tintHex ?? cfg.defaultTint);
    if (cfg.paintMode === 'tint') paintClone.color.multiply(tint);
    else paintClone.color.copy(tint);
    paintClone.envMapIntensity = 1.05;
  }
  const brakeClones = [];
  for (const m of brakeMats) {
    const c = cloneOnce(m);
    c.emissive = new THREE.Color(0xff1e12);
    c.emissiveIntensity = 0.25;
    brakeClones.push(c);
  }
  const headClones = [];
  for (const m of headMats) {
    const c = cloneOnce(m);
    if (!c.emissive || c.emissive.getHex() === 0) c.emissive = new THREE.Color(0xfff3d0);
    c.emissiveIntensity = 0.12;
    headClones.push(c);
  }
  group.traverse((o) => {
    if (!o.isMesh) return;
    const swapOne = (m) => {
      if (paintSet.has(m)) return paintClone;
      if (brakeSet.has(m)) return cloneOnce(m);
      if (headSet.has(m)) return cloneOnce(m);
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swapOne) : swapOne(o.material);
  });

  const spin = {}, steerGroups = {};
  for (const corner of CORNERS) {
    const s = group.getObjectByName('SPIN_' + corner);
    if (s) spin[corner] = s;
    const arr = [];
    const sg = group.getObjectByName('STEER_' + corner);
    if (sg) arr.push(sg);
    const cg = group.getObjectByName('CALI_' + corner);
    if (cg) arr.push(cg);
    if (arr.length) steerGroups[corner] = arr;
  }
  const popups = {};
  for (const side of ['L', 'R']) {
    const node = group.getObjectByName('Popup_' + side);
    const info = template.rigInfo.popups[side];
    if (node && info) popups[side] = { node, q0: info.q0 };
  }

  const inst = {
    group, cfg, spin, steerGroups, popups,
    paintMat: paintClone, brakeMats: brakeClones, headMats: headClones,
    flames: [], headSpots: [], lightCones: [],
  };
  buildHeadlights(inst);
  buildFlames(inst);
  setPopups(inst, 1);
  return inst;
}

function findMaterial(root, name) {
  let found = null;
  root.traverse((o) => {
    if (found) return;
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m && m.name === name) { found = m; return; }
    }
  });
  return found;
}

const _dir = new THREE.Vector3();
function buildHeadlights(inst) {
  const cfg = inst.cfg;
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  cfg.headlightLocal.forEach((lp, i) => {
    const spot = new THREE.SpotLight(0xfff2cf, 0, 110, 0.46, 0.65, 1.1);
    spot.position.set(...lp);
    const tgt = new THREE.Object3D();
    tgt.position.set(...cfg.headlightTarget[i]);
    inst.group.add(tgt);
    spot.target = tgt;
    inst.group.add(spot);
    inst.headSpots.push(spot);

    const coneGeo = new THREE.ConeGeometry(1.7, 10, 18, 1, true);
    coneGeo.translate(0, -5, 0); // apex at origin, opens toward -Y
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(...lp);
    _dir.set(cfg.headlightTarget[i][0] - lp[0], cfg.headlightTarget[i][1] - lp[1], cfg.headlightTarget[i][2] - lp[2]).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), _dir);
    cone.visible = false;
    cone.renderOrder = 8;
    inst.group.add(cone);
    inst.lightCones.push(cone);
  });
}

function buildFlames(inst) {
  const cfg = inst.cfg;
  const outerMat = new THREE.MeshBasicMaterial({ color: 0xff7a1e, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const innerMat = new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const outerGeo = new THREE.ConeGeometry(0.10, 0.62, 10, 1, true);
  outerGeo.translate(0, 0.31, 0); // base at origin, tip toward +Y
  const innerGeo = new THREE.ConeGeometry(0.055, 0.38, 8, 1, true);
  innerGeo.translate(0, 0.19, 0);
  const dir = new THREE.Vector3(...cfg.exhaustDir).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  for (const ep of cfg.exhaust) {
    const f = new THREE.Group();
    f.position.set(...ep);
    f.quaternion.copy(q);
    const o = new THREE.Mesh(outerGeo, outerMat);
    const inn = new THREE.Mesh(innerGeo, innerMat);
    f.add(o, inn);
    f.visible = false;
    f.renderOrder = 9;
    inst.flames.push(f);
    inst.group.add(f);
  }
}

const IDENTITY_Q = new THREE.Quaternion();
export function setPopups(inst, t01) {
  for (const side of ['L', 'R']) {
    const p = inst.popups[side];
    if (!p) continue;
    const t = Math.min(1, Math.max(0, t01));
    p.node.quaternion.slerpQuaternions(IDENTITY_Q, p.q0, t * t * (3 - 2 * t));
  }
}

export function setLights(inst, on) {
  for (const s of inst.headSpots) s.intensity = on ? 260 : 0;
  for (const c of inst.lightCones) c.visible = on;
  for (const m of inst.headMats) m.emissiveIntensity = on ? 2.6 : 0.12;
}

export function setBrakeLight(inst, on) {
  for (const m of inst.brakeMats) m.emissiveIntensity = on ? 2.4 : 0.25;
}

export function applySteering(inst, angle) {
  for (const corner of ['FL', 'FR']) {
    const arr = inst.steerGroups[corner];
    if (arr) for (const g of arr) g.rotation.y = angle;
  }
}

export function applyWheelSpin(inst, angles) {
  const axis = inst.cfg.spinAxis;
  const sign = inst.cfg.spinSign;
  for (const corner of CORNERS) {
    const s = inst.spin[corner];
    if (s) s.rotation[axis] = angles[corner] * sign;
  }
}

export function setFlame(inst, throttleNorm, boosting, t) {
  const flick = 0.85 + 0.3 * Math.sin(t * 47.3) * Math.sin(t * 31.7 + 1.3);
  for (const f of inst.flames) {
    const base = boosting ? 1.5 : (throttleNorm > 0.55 ? 0.75 : 0.0);
    f.visible = base > 0;
    if (f.visible) f.scale.set(1, base * flick * (0.7 + Math.random() * 0.3), 1);
  }
}
