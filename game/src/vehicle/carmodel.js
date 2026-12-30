import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

const WHEEL_RE = /(wheel|tire|tyre)/i, WHEEL_EXCL = /arch|house|return|liner|bulkhead|gasket|seal|spat/i;
const FRONT_RE = /lensF|front|headlamp|headlight|low beam|projector|matrix lens/i;
const REAR_RE = /lensR|tail|rear|backlight|brake/i;

// Loads a Car Design Studio GLB and prepares it for play/garage: forward axis normalised to +Z,
// grounded at y=0, physical paint classes, wheel pivots for spin, headlight anchors.
export async function loadCar(url) {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  const gltf = await cache.get(url);
  const scene = gltf.scene;
  const root = new THREE.Group();
  root.add(scene);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  if (size.x > size.z) scene.rotation.y = Math.PI / 2;     // X-long models -> Z-long (forward = +Z)
  root.updateMatrixWorld(true);

  // Find front vs rear by light placement
  const fr = [], rr = [];
  root.traverse(o => {
    if (!o.name) return;
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    if (FRONT_RE.test(o.name)) fr.push(c); else if (REAR_RE.test(o.name)) rr.push(c);
  });
  const avg = a => a.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(Math.max(1, a.length));
  if (fr.length && rr.length) {
    const df = avg(fr).z - avg(rr).z;
    if (df < 0) scene.rotation.y += Math.PI;
  }
  root.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(root);
  root.position.y -= b2.min.y;
  root.position.x -= (b2.min.x + b2.max.x) / 2;
  root.position.z -= (b2.min.z + b2.max.z) / 2;
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(root);
  const dims = bb.getSize(new THREE.Vector3());

  // Wheels: top-most wheel nodes get a pivot at their centre so they can spin about the lateral axis
  const wheelNodes = [];
  root.traverse(o => {
    if (o.name && WHEEL_RE.test(o.name) && !WHEEL_EXCL.test(o.name)) wheelNodes.push(o);
  });
  const top = wheelNodes.filter(w => !wheelNodes.some(p => p !== w && isAncestor(p, w)));
  const wheels = [];
  for (const w of top) {
    const wb = new THREE.Box3().setFromObject(w);
    const c = root.worldToLocal(wb.getCenter(new THREE.Vector3()));
    const pivot = new THREE.Group();
    pivot.position.copy(c);
    root.add(pivot);
    pivot.attach(w);
    wheels.push({ pivot, radius: Math.max(0.2, (wb.max.y - wb.min.y) / 2), name: w.name, x: c.x, z: c.z, y: c.y });
  }
  const wheelRadius = wheels.length ? wheels.reduce((s, w) => s + w.radius, 0) / wheels.length : 0.34;

  // Headlight anchors (front lamps), used for spot lights
  const headAnchors = [];
  root.traverse(o => { if (o.name && FRONT_RE.test(o.name)) { const c = root.worldToLocal(new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3())); headAnchors.push(c); } });
  const heads = headAnchors.length ? headAnchors.slice(0, 40) : [new THREE.Vector3(-0.6, 0.6, dims.z / 2), new THREE.Vector3(0.6, 0.6, dims.z / 2)];

  // Tail lamp anchors
  const tailAnchors = [];
  root.traverse(o => { if (o.name && REAR_RE.test(o.name) && /lens|tail/i.test(o.name)) tailAnchors.push(root.worldToLocal(new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()))); });
  const tails = tailAnchors.length ? tailAnchors.slice(0, 40) : [new THREE.Vector3(-0.6, 0.7, -dims.z / 2), new THREE.Vector3(0.6, 0.7, -dims.z / 2)];

  let meshCount = 0;
  root.traverse(o => { if (o.isMesh) { meshCount++; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = true; } });
  return { root, wheels, dims, wheelRadius, heads, tails, meshCount, gltf };
}

function isAncestor(a, b) { let p = b.parent; while (p) { if (p === a) return true; p = p.parent; } return false; }

// Classify each source material and build the car's PBR setup:
// body paint = clearcoat physical material with cube-map reflections; glass, rubber, chrome, lamps separately.
export function dressCar(car, { paint = '#2c4f8a', envMap = null, wheelFinish = 'chrome', glassTint = 0.35 } = {}) {
  const paintCol = new THREE.Color(paint);
  car.paintMaterials = [];
  car.root.traverse(o => {
    if (!o.isMesh) return;
    const srcMats = Array.isArray(o.material) ? o.material : [o.material];
    const out = srcMats.map(src => {
      const name = `${src.name || ''} ${o.name || ''}`;
      if (/glass|window|windshield|windscreen|tint|screen|visor|sunroof|electrochrome|quarter light/i.test(name) && !/trim|gasket|seal/i.test(name)) {
        return new THREE.MeshPhysicalMaterial({ color: 0x06090f, metalness: 0.0, roughness: 0.04, transparent: true, opacity: 1 - glassTint * 0.5, envMap, envMapIntensity: 1.5, clearcoat: 1, clearcoatRoughness: 0.02 });
      }
      if (/tire|tyre|rubber/i.test(name)) return new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.9, metalness: 0 });
      if (/wheel|rim|chrome|caliper|brake|exhaust|silver|alu|steel|bright|trim|scythe|mirror|grill/i.test(name)) {
        const isBlack = /black/i.test(name) || (wheelFinish === 'dark');
        return new THREE.MeshStandardMaterial({ color: isBlack ? 0x111318 : 0xd9dde4, metalness: 1.0, roughness: isBlack ? 0.45 : 0.14, envMap, envMapIntensity: 1.4 });
      }
      if (/lamp|lens|led|drl|light|matrix|projector|tail/i.test(name)) {
        return new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: /tail|lensR|red/i.test(name) ? 0xff2a1c : 0xfff1d6, emissiveIntensity: 2.6, roughness: 0.1, metalness: 0 });
      }
      if (/interior|seat|leather|cabin|dash|carpet|suite|cream/i.test(name) && !/skin/i.test(name)) {
        return new THREE.MeshStandardMaterial({ color: src.color ? src.color.clone() : 0x2b2622, roughness: 0.65, metalness: 0, map: src.map || null });
      }
      // body paint
      const mat = new THREE.MeshPhysicalMaterial({
        color: src.map ? paintCol.clone().lerp(new THREE.Color(0xffffff), 0.35) : paintCol.clone(),
        map: src.map || null, metalness: 0.35, roughness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.035,
        envMap, envMapIntensity: 1.2, specularIntensity: 1.0, ior: 1.5,
      });
      car.paintMaterials.push(mat);
      return mat;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
  return car;
}

export function setPaint(car, hex) {
  const c = new THREE.Color(hex);
  for (const m of car.paintMaterials) {
    m.color.copy(m.map ? c.clone().lerp(new THREE.Color(0xffffff), 0.35) : c);
  }
}
