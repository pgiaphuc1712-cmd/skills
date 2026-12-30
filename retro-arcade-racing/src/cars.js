// Car Design Studio — full 11-car collection, generic measured auto-rig.
// Every GLB is meshopt-compressed + quantized (gltf-transform pipeline) and
// decoded with MeshoptDecoder. At load we:
//   1. find the four wheel anchors (Wheel_FL/FR/RL/RR groups, or *_FL suffix
//      parts on the older Tidewater/Tamarack exports), measure their centres,
//      radius and wheelbase from real geometry,
//   2. build STEER (front) + SPIN pivots at the measured centres; calipers
//      steer but never spin, arch liners stay static,
//   3. detect the nose direction from the studio's layout (+Z / +X / -X) and
//      derive orientY / spin axis so physics forward is always +Z,
//   4. measure headlight / exhaust anchor points from light-material meshes,
//   5. merge all static geometry by material into ~25 draw calls,
//   6. clone paint / brake / headlight materials per instance for liveries.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Universal emissive-material name pools across the whole collection.
const HEAD_NAMES = [
  'Light_White', 'Lens_Clear', 'Lens_Projector', 'Lens_Optic',
  '08 | ion DRL', '08 | honey light', '08 | headlight LED', '08 | daytime light',
  '21 | OLED', 'Lamp | prism',
];
const BRAKE_NAMES = [
  'Light_Red', 'Lens_SmokedRed', 'Lens_Red',
  '09 | ruby light guide', '09 | tail light', 'Garnet | reflector',
];

export const CAR_TYPES = {
  tidewater: {
    id: 'tidewater', name: 'TIDEWATER “63”', icon: '🏁',
    tag: 'Oval-track GT racer · works teal & ivory, copper wheels',
    nose: '+z', paintName: 'Paint_Tidewater_Clearcoat', paintMode: 'tint',
    defaultTint: 0xffffff, stockCss: '#0e5a63',
    vmax: 61.1, accel: 10.5, kmh: 220, len: 4.64, engine: 'V8',
  },
  tamarack: {
    id: 'tamarack', name: 'TAMARACK “62”', icon: '🛻',
    tag: 'Trans-Am muscle · flame livery over satin black',
    nose: '+x', paintName: 'Paint_Livery', paintMode: 'tint',
    defaultTint: 0xffffff, stockCss: '#e06428',
    vmax: 61.9, accel: 11.0, kmh: 223, len: 4.90, engine: 'V8',
  },
  lumen: {
    id: 'lumen', name: 'LUMEN C–05 II', icon: '🚗',
    tag: 'Pop-up headlight coupé · ice silver — press H for the twin lights',
    nose: '-x', paintName: '01 | ice silver', paintMode: 'replace',
    defaultTint: 0xb6c5d1, stockCss: '#b6c5d1',
    vmax: 64.4, accel: 11.5, kmh: 232, len: 4.44, engine: 'TWIN-LIGHT',
  },
  vesper: {
    id: 'vesper', name: 'VESPER K–04 II', icon: '🌙',
    tag: 'RIFT race coupé · evening sprint specialist',
    nose: '-x', paintName: '01 | RIFT • race', paintMode: 'tint',
    defaultTint: 0xffffff, stockCss: '#ff4040',
    vmax: 66.1, accel: 12.0, kmh: 238, len: 4.80, engine: 'RACE V6',
  },
  vane: {
    id: 'vane', name: 'VANE 02 II', icon: '🌀',
    tag: 'KAIRO sprint roadster · honey-amber light signature',
    nose: '-x', paintName: '01 | KAIRO • race', paintMode: 'tint',
    defaultTint: 0xffffff, stockCss: '#ffb133',
    vmax: 63.9, accel: 11.8, kmh: 230, len: 4.32, engine: 'SPRINT I6',
  },
  aeris: {
    id: 'aeris', name: 'AERIS R09 II', icon: '🍊',
    tag: 'Papaya satin speedster · low-drag aero',
    nose: '-x', paintName: '01 | papaya satin', paintMode: 'replace',
    defaultTint: 0xff6919, stockCss: '#ff6919',
    vmax: 66.9, accel: 12.2, kmh: 241, len: 5.00, engine: 'AERO V8',
  },
  noctis: {
    id: 'noctis', name: 'NOCTIS G12 III', icon: '🦇',
    tag: 'Oxblood lacquer hyper-GT · the midnight flagship',
    nose: '-x', paintName: '01 | oxblood lacquer', paintMode: 'replace',
    defaultTint: 0x9e1927, stockCss: '#9e1927',
    vmax: 68.9, accel: 12.6, kmh: 248, len: 4.69, engine: 'G12',
  },
  sola: {
    id: 'sola', name: 'SOLA S06 II', icon: '🌊',
    tag: 'Verde marina roadster · coast cruiser',
    nose: '-x', paintName: '01 | verde marina', paintMode: 'replace',
    defaultTint: 0x196955, stockCss: '#196955',
    vmax: 63.1, accel: 11.2, kmh: 227, len: 4.35, engine: 'MARINE I6',
  },
  strata: {
    id: 'strata', name: 'STRATA X03 II', icon: '🏜️',
    tag: 'Dune ivory raid truck · tall, tough, unstoppable',
    nose: '-x', paintName: '01 | dune ivory', paintMode: 'replace',
    defaultTint: 0xfaf1db, stockCss: '#faf1db',
    vmax: 58.1, accel: 10.0, kmh: 209, len: 4.67, engine: 'RAID V6',
  },
  forma: {
    id: 'forma', name: 'FORMA P16 II', icon: '🔥',
    tag: 'Rosso rame prototype · pearl & garnet optics',
    nose: '-x', paintName: 'Fire | Rosso rame', paintMode: 'replace',
    defaultTint: 0xda4519, stockCss: '#da4519',
    vmax: 68.1, accel: 12.5, kmh: 245, len: 5.01, engine: 'PROTO V12',
  },
  regalia: {
    id: 'regalia', name: 'REGALIA L08', icon: '👑',
    tag: 'Teal & ivory two-tone luxury GT · chrome brightwork',
    nose: '-x', paintName: '01 | Regalia teal', paintMode: 'replace',
    defaultTint: 0x177a78, stockCss: '#177a78',
    vmax: 60.6, accel: 10.2, kmh: 218, len: 5.30, engine: 'GRAND V12',
  },
};

// Paint-shop palettes per car (stock first).
export function tintsFor(cfg) {
  const stock = { css: cfg.stockCss, v: cfg.defaultTint, label: 'Stock' };
  if (cfg.paintMode === 'replace') {
    return [stock,
      { css: '#d92323', v: 0xd92323, label: 'Racing Red' },
      { css: '#ffc21c', v: 0xffc21c, label: 'Solar Yellow' },
      { css: '#1c6fe8', v: 0x1c6fe8, label: 'Azure' },
      { css: '#7a3cff', v: 0x7a3cff, label: 'Violet' },
      { css: '#2ee6a8', v: 0x2ee6a8, label: 'Mint' },
      { css: '#ff5fa2', v: 0xff5fa2, label: 'Bubble Gum' },
    ];
  }
  return [stock,
    { css: '#e06428', v: [1.35, 0.8, 0.5], label: 'Sunset' },
    { css: '#7fd4e8', v: [0.55, 1.15, 1.25], label: 'Arctic' },
    { css: '#d84fd0', v: [1.3, 0.6, 1.1], label: 'Magenta' },
    { css: '#e8c33c', v: [1.25, 1.1, 0.55], label: 'Solar' },
    { css: '#3c5ae8', v: [0.75, 0.8, 1.35], label: 'Royal' },
  ];
}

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
const SPIN_RE = /tyre|tire|rim|wheel|hub|disc|rotor|spoke|lug|nut|bolt|barrel|centre|center|hat|vanes|radial|sidewall|bead|lip|drilling|ridge|emboss|lock|monolock|mark|edge/i;
const STATIC_RE = /caliper|liner|arch|duct|hose|steering|upright|knuckle|wishbone|suspension|pushrod|damper/i;
const CALIPER_RE = /caliper/i;

function floatify(g) {
  // Quantized (normalized int) attributes -> plain float32 so applyMatrix4
  // and mergeGeometries behave.
  for (const key of ['position', 'normal', 'uv', 'uv1']) {
    const a = g.getAttribute(key);
    if (!a || a.array instanceof Float32Array) continue;
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
    }
    g.setAttribute(key, new THREE.BufferAttribute(f, a.itemSize));
  }
  return g;
}

export async function loadCarTemplate(arrayBuffer, cfg) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(arrayBuffer);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  // material index (name -> first material)
  const matIndex = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m && m.name && !matIndex.has(m.name)) matIndex.set(m.name, m);
    }
  });

  // ---- orientation from the studio nose direction -------------------------
  const noseVec = cfg.nose === '+z' ? new THREE.Vector3(0, 0, 1)
    : cfg.nose === '+x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-1, 0, 0);
  cfg.orientY = cfg.nose === '+z' ? 0 : cfg.nose === '+x' ? -Math.PI / 2 : Math.PI / 2;
  cfg.spinAxis = cfg.nose === '+z' ? 'x' : 'z';
  cfg.spinSign = cfg.nose === '+x' ? -1 : 1;
  const fwdAxis = cfg.nose === '+z' ? 'z' : 'x';
  const latAxis = fwdAxis === 'z' ? 'x' : 'z';
  const fwdSign = cfg.nose === '-x' ? -1 : 1;

  // ---- wheel anchors -------------------------------------------------------
  const wheelGroups = {};
  root.traverse((o) => {
    const m = (o.name || '').match(/^Wheel_(FL|FR|RL|RR)$/i);
    if (m && o.children.length) wheelGroups[m[1].toUpperCase()] = o;
  });
  const useGroups = Object.keys(wheelGroups).length >= 3;

  const rigInfo = { spin: {}, steerGroups: {}, popups: {} };
  const centers = {}, radii = [];
  const box = new THREE.Box3(), tbox = new THREE.Box3();
  const wp = new THREE.Vector3();

  const makePivot = (corner, center) => {
    const steerG = new THREE.Group();
    steerG.name = 'STEER_' + corner;
    steerG.position.copy(center);
    root.add(steerG);
    const spinG = new THREE.Group();
    spinG.name = 'SPIN_' + corner;
    steerG.add(spinG);
    root.updateMatrixWorld(true);
    rigInfo.spin[corner] = spinG;
    rigInfo.steerGroups[corner] = [steerG];
    return spinG;
  };
  const addCaliperPivot = (corner, center, nodes) => {
    if (!nodes.length) return;
    const g = new THREE.Group();
    g.name = 'CALI_' + corner;
    g.position.copy(center);
    root.add(g);
    root.updateMatrixWorld(true);
    for (const n of nodes) g.attach(n);
    (rigInfo.steerGroups[corner] ||= []).push(g);
  };

  if (useGroups) {
    // meshes already inside a Wheel_* group
    const grouped = new Set();
    for (const grp of Object.values(wheelGroups)) grp.traverse((o) => { if (o.isMesh) grouped.add(o); });
    // Tidewater-style exports keep the tyre/rim meshes OUTSIDE the group as
    // suffixed siblings — adopt those orphans into the same pivot.
    const orphans = { FL: [], FR: [], RL: [], RR: [] };
    root.traverse((o) => {
      if (!o.isMesh || grouped.has(o)) return;
      const nm = o.name || '';
      const m = nm.match(/_(FL|FR|RL|RR)$/);
      if (!m || /^steering/i.test(nm)) return;
      // wheel/caliper parts only — never adopt suffixed body panels
      if (!CALIPER_RE.test(nm) && !(SPIN_RE.test(nm) && !STATIC_RE.test(nm))) return;
      orphans[m[1]].push(o);
    });
    for (const corner of CORNERS) {
      const grp = wheelGroups[corner];
      if (!grp) continue;
      const leaves = [];
      grp.traverse((o) => { if (o.isMesh) leaves.push(o); });
      leaves.push(...orphans[corner]);
      // centre + radius from tyre-ish parts when available (group bbox can
      // include ducts/arms that would skew the pivot)
      tbox.makeEmpty(); box.makeEmpty();
      for (const o of leaves) {
        const nm = o.name || '';
        if (/tyre|tire|radial|sidewall/i.test(nm) && !STATIC_RE.test(nm)) tbox.expandByObject(o);
        box.expandByObject(o);
      }
      const rb = tbox.isEmpty() ? box : tbox;
      const center = rb.getCenter(new THREE.Vector3());
      root.worldToLocal(center);
      centers[corner] = center;
      radii.push((rb.max.y - rb.min.y) / 2);
      const spinG = makePivot(corner, center);
      const front = corner === 'FL' || corner === 'FR';
      const calipers = [];
      for (const o of leaves) {
        const nm = o.name || '';
        if (CALIPER_RE.test(nm)) {
          if (front) calipers.push(o); else root.attach(o);
        } else if (STATIC_RE.test(nm)) {
          root.attach(o);
        } else {
          spinG.attach(o);
        }
      }
      addCaliperPivot(corner, center, calipers);
      grp.parent?.remove(grp);
    }
  } else {
    // suffix-name rig (Tamarack-style exports)
    const parts = {};
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = (o.name || '').match(/_(FL|FR|RL|RR)$/);
      if (!m) return;
      const nm = o.name;
      if (/^steering/i.test(nm)) return;
      (parts[m[1]] ||= []).push(o);
    });
    for (const corner of CORNERS) {
      const list = parts[corner] || [];
      if (!list.length) continue;
      tbox.makeEmpty();
      const spinners = [], calipers = [];
      for (const o of list) {
        const nm = o.name;
        if (CALIPER_RE.test(nm)) { calipers.push(o); continue; }
        if (STATIC_RE.test(nm)) continue;
        if (!SPIN_RE.test(nm)) continue;
        spinners.push(o);
        if (/tyre|tire/i.test(nm)) tbox.expandByObject(o);
      }
      if (!spinners.length) continue;
      box.makeEmpty();
      for (const o of spinners) box.expandByObject(o);
      const center = box.getCenter(new THREE.Vector3());
      root.worldToLocal(center);
      centers[corner] = center;
      if (!tbox.isEmpty()) radii.push((tbox.max.y - tbox.min.y) / 2);
      const spinG = makePivot(corner, center);
      root.updateMatrixWorld(true);
      for (const o of spinners) spinG.attach(o);
      if (corner === 'FL' || corner === 'FR') addCaliperPivot(corner, center, calipers);
    }
  }

  // pop-up headlight groups (Lumen)
  root.traverse((o) => {
    const m = (o.name || '').match(/^Popup_([LR])$/i);
    if (m) rigInfo.popups[m[1].toUpperCase()] = { node: o, q0: o.quaternion.clone() };
  });

  // ---- measured chassis numbers -------------------------------------------
  const cs = CORNERS.map((c) => centers[c]).filter(Boolean);
  if (cs.length === 4) {
    const front = centers.FL.clone().add(centers.FR).multiplyScalar(0.5);
    const rear = centers.RL.clone().add(centers.RR).multiplyScalar(0.5);
    cfg.wheelbase = Math.abs(front[fwdAxis] - rear[fwdAxis]);
  }
  cfg.wheelbase = Math.min(3.4, Math.max(2.2, cfg.wheelbase || 2.7));
  radii.sort((a, b) => a - b);
  cfg.wheelR = Math.min(0.46, Math.max(0.24, radii.length ? radii[radii.length >> 1] : 0.33));

  root.updateMatrixWorld(true);
  const whole = new THREE.Box3().setFromObject(root);
  cfg.len = whole.max[fwdAxis] - whole.min[fwdAxis];
  cfg.wid = whole.max[latAxis] - whole.min[latAxis];
  const latC = (whole.max[latAxis] + whole.min[latAxis]) / 2;
  const noseTip = fwdSign > 0 ? whole.max[fwdAxis] : whole.min[fwdAxis];
  const rearTip = fwdSign > 0 ? whole.min[fwdAxis] : whole.max[fwdAxis];

  // headlights: centroids of the FRONTMOST head-material meshes, split L/R
  // (DRL wraps / roof light bars mid-car must not drag the anchor backwards)
  const headSet = new Set(HEAD_NAMES);
  const hAll = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats.some((m) => m && headSet.has(m.name))) return;
    const b = new THREE.Box3().setFromObject(o);
    hAll.push(b.getCenter(new THREE.Vector3()));
  });
  const nearNose = hAll.filter((c) => fwdSign > 0 ? c[fwdAxis] > noseTip - 0.65 : c[fwdAxis] < noseTip + 0.65);
  const hCand = nearNose.length ? nearNose : hAll;
  const hL = [], hR = [];
  for (const c of hCand) (c[latAxis] >= latC ? hL : hR).push(c);
  const centroid = (arr) => arr.reduce((a, c) => a.add(c), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, arr.length));
  const mkHead = (arr, latSide) => {
    const c = arr.length ? centroid(arr) : null;
    const p = new THREE.Vector3();
    p[fwdAxis] = c ? c[fwdAxis] + fwdSign * 0.1 : noseTip - fwdSign * 0.35;
    p.y = c ? Math.max(0.35, c.y) : whole.min.y + 0.62;
    p[latAxis] = c ? c[latAxis] : latC + latSide * 0.55;
    return p;
  };
  const hp = [mkHead(hL, 1), mkHead(hR, -1)];
  cfg.headlightLocal = hp.map((p) => [p.x, p.y, p.z]);
  cfg.headlightTarget = hp.map((p) => {
    const t = p.clone().addScaledVector(noseVec, 9); t.y = 0.12;
    return [t.x, t.y, t.z];
  });

  // exhausts: named parts / header materials in the REAR third only
  // (heat shields / front vents must not put flames mid-car), else fallback
  const exL = [], exR = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const nm = o.name || '';
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const isEx = /exhaust|tailpipe|headers/i.test(nm) || mats.some((m) => m && /exhaust|headers/i.test(m.name || ''));
    if (!isEx) return;
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    const inRear = fwdSign > 0 ? c[fwdAxis] < rearTip + cfg.len * 0.35 : c[fwdAxis] > rearTip - cfg.len * 0.35;
    if (!inRear) return;
    (c[latAxis] >= latC ? exL : exR).push(c);
  });
  const mkEx = (arr, latSide) => {
    if (arr.length) return centroid(arr);
    const p = new THREE.Vector3();
    p[fwdAxis] = rearTip + fwdSign * 0.16;
    p.y = whole.min.y + 0.30;
    p[latAxis] = latC + latSide * 0.45;
    return p;
  };
  cfg.exhaust = [mkEx(exL, 1), mkEx(exR, -1)].map((p) => [p.x, p.y, p.z]);
  cfg.exhaustDir = [-noseVec.x, 0, -noseVec.z];

  // ---- merge geometry by material ------------------------------------------
  // Static body into ~25 draws; each wheel/caliper pivot and popup group is
  // merged internally too (Vane ships 162 tiny caliper-pin meshes per car).
  root.updateMatrixWorld(true);
  for (const g of Object.values(rigInfo.spin)) mergeInto(g, null, root);
  for (const arr of Object.values(rigInfo.steerGroups)) {
    for (const g of arr) if (g.name.startsWith('CALI_')) mergeInto(g, null, root);
  }
  for (const p of Object.values(rigInfo.popups)) mergeInto(p.node, null, root);

  const keepSet = new Set();
  const keepSubtree = (o) => o.traverse((c) => keepSet.add(c));
  for (const g of Object.values(rigInfo.spin)) keepSubtree(g);
  for (const arr of Object.values(rigInfo.steerGroups)) for (const g of arr) keepSubtree(g);
  for (const p of Object.values(rigInfo.popups)) keepSubtree(p.node);
  const staticMeshes = [];
  root.traverse((o) => { if (o.isMesh && !keepSet.has(o)) staticMeshes.push(o); });
  mergeInto(root, staticMeshes);

  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = false; }
  });

  return { root, cfg, rigInfo, matIndex };
}

const HEAD_SET = new Set(HEAD_NAMES);
const BRAKE_SET = new Set(BRAKE_NAMES);

// Merge a container's meshes by material, baking container-relative transforms.
// Emissive light materials stay separate for per-instance light control.
function mergeInto(container, meshList, scope) {
  container.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const meshes = meshList || (() => { const a = []; container.traverse((o) => { if (o.isMesh) a.push(o); }); return a; })();
  const buckets = new Map();
  for (const mesh of meshes) {
    const mat = mesh.material;
    if (Array.isArray(mat)) continue;
    if (HEAD_SET.has(mat.name) || BRAKE_SET.has(mat.name)) continue;
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push({ mesh, geo: mesh.geometry, matrix: inv.clone().multiply(mesh.matrixWorld) });
  }
  const removedMeshes = new Set();
  for (const [mat, list] of buckets) {
    if (list.length < 2) continue;
    const bucketHasUv1 = list.some((e) => e.geo.getAttribute('uv1'));
    const geoms = [];
    let ok = true;
    for (const e of list) {
      let g = e.geo.index ? e.geo.toNonIndexed() : e.geo.clone();
      for (const attr of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv', 'uv1'].includes(attr)) g.deleteAttribute(attr);
      }
      const count = g.getAttribute('position').count;
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      if (bucketHasUv1 && !g.getAttribute('uv1')) g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      if (!bucketHasUv1 && g.getAttribute('uv1')) g.deleteAttribute('uv1');
      g.morphAttributes = {};
      floatify(g);
      g.applyMatrix4(e.matrix);
      geoms.push(g);
    }
    let merged = null;
    try { merged = mergeGeometries(geoms, false); } catch (err) { ok = false; }
    if (ok && merged) {
      const mesh = new THREE.Mesh(merged, mat);
      const hasTyre = list.some((e) => /tyre|tire|radial|sidewall/i.test(e.mesh.name || ''));
      mesh.name = 'merged_' + (hasTyre ? 'tyre_' : '') + (mat.name || 'mat');
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = false;
      container.add(mesh);
      for (const e of list) removedMeshes.add(e.mesh);
    }
  }
  if (!removedMeshes.size) return;
  const geoUsers = new Map();
  (scope || container).traverse((o) => {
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
}

export function buildCarInstance(template, tintHex, opts = {}) {
  const cfg = template.cfg;
  const group = template.root.clone(true);

  const paintMat = template.matIndex.get(cfg.paintName) || null;
  const brakeMats = BRAKE_NAMES.map((n) => template.matIndex.get(n)).filter(Boolean);
  const headMats = HEAD_NAMES.map((n) => template.matIndex.get(n)).filter(Boolean);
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
  buildHeadlights(inst, opts.spots !== false);
  buildFlames(inst);
  setPopups(inst, 1);
  return inst;
}

const _dir = new THREE.Vector3();
function buildHeadlights(inst, withSpots) {
  const cfg = inst.cfg;
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  cfg.headlightLocal.forEach((lp, i) => {
    if (withSpots) {
      const spot = new THREE.SpotLight(0xfff2cf, 0, 110, 0.46, 0.65, 1.1);
      spot.position.set(...lp);
      const tgt = new THREE.Object3D();
      tgt.position.set(...cfg.headlightTarget[i]);
      inst.group.add(tgt);
      spot.target = tgt;
      inst.group.add(spot);
      inst.headSpots.push(spot);
    }
    const coneGeo = new THREE.ConeGeometry(1.7, 10, 18, 1, true);
    coneGeo.translate(0, -5, 0);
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
  outerGeo.translate(0, 0.31, 0);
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
