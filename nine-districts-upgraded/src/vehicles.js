// Procedural vehicles + particle system (Three.js rendering layer only).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const carbon = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.45, metalness: 0.5 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xb9c0c7, roughness: 0.25, metalness: 0.95 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.92, metalness: 0.05 });

function wheelGeometry() {
  const tire = new THREE.CylinderGeometry(0.34, 0.34, 0.3, 22);
  tire.rotateZ(Math.PI / 2);
  const rimParts = [];
  const lip = new THREE.TorusGeometry(0.195, 0.05, 8, 20);
  lip.rotateY(Math.PI / 2);
  rimParts.push(lip);
  const hub = new THREE.CylinderGeometry(0.075, 0.075, 0.34, 10);
  hub.rotateZ(Math.PI / 2);
  rimParts.push(hub);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.BoxGeometry(0.09, 0.40, 0.10);
    spoke.rotateX((i / 5) * Math.PI * 2);
    rimParts.push(spoke);
  }
  const ni = (g) => g.index ? g.toNonIndexed() : g;
  return { tire: ni(tire), rim: mergeGeometries(rimParts.map(ni)) };
}
let _wheelGeo = null;
function makeWheel() {
  if (!_wheelGeo) _wheelGeo = wheelGeometry();
  const spin = new THREE.Group();
  const tire = new THREE.Mesh(_wheelGeo.tire, tireMat);
  const rim = new THREE.Mesh(_wheelGeo.rim, chrome);
  tire.castShadow = true;
  spin.add(tire, rim);
  return spin;
}

function bodyProfile(speedster) {
  // Side silhouette, x = length (nose +x), y = height. Extruded across width.
  const s = new THREE.Shape();
  s.moveTo(2.30, 0.20);
  s.lineTo(2.38, 0.44);           // nose tip
  s.quadraticCurveTo(2.36, 0.58, 2.10, 0.62);
  s.lineTo(1.15, 0.74);           // hood
  s.quadraticCurveTo(0.45, 0.82, 0.30, 0.84);
  s.lineTo(-1.15, 0.83);          // beltline
  s.quadraticCurveTo(-1.95, 0.78, -2.26, 0.62);
  s.lineTo(-2.38, 0.48);          // tail
  s.lineTo(-2.34, 0.22);
  s.lineTo(-1.95, 0.16);
  // rear wheel arch (centre -1.45)
  s.absarc(-1.45, 0.16, 0.50, Math.PI, 0, true);
  s.lineTo(0.95, 0.16);
  // front wheel arch (centre 1.45)
  s.absarc(1.45, 0.16, 0.50, Math.PI, 0, true);
  s.lineTo(2.30, 0.20);
  return s;
}

function cabinProfile(speedster) {
  const s = new THREE.Shape();
  const roofY = speedster ? 0.97 : 1.25;
  s.moveTo(0.48, 0.80);
  s.quadraticCurveTo(0.22, speedster ? 0.90 : 1.08, -0.08, roofY);
  s.lineTo(speedster ? -0.62 : -0.88, roofY);
  s.quadraticCurveTo(-1.12, 0.98, -1.34, 0.82);
  s.lineTo(0.48, 0.80);
  return s;
}

function extrudeProfile(shape, width, bevel = 0.07) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, steps: 1,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2); // length +x -> +z (nose toward +Z)
  return geo;
}

export function buildPlayerCar(spec, paintColor) {
  const car = new THREE.Group();
  const speedster = spec.id === 'sola';
  const gt = spec.id === 'noctis';
  const paint = new THREE.MeshPhysicalMaterial({
    color: paintColor, metalness: 0.35, roughness: 0.42,
    clearcoat: 0.8, clearcoatRoughness: 0.22, envMapIntensity: 0.8,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x111a26, metalness: 0.55, roughness: 0.26, envMapIntensity: 0.55, clearcoat: 0.7,
  });

  const body = new THREE.Mesh(extrudeProfile(bodyProfile(speedster), gt ? 1.74 : 1.62), paint);
  body.castShadow = true; body.receiveShadow = true;
  car.add(body);

  const cabin = new THREE.Mesh(extrudeProfile(cabinProfile(speedster), speedster ? 1.16 : 1.22, 0.06), glass);
  cabin.position.y = 0.02; cabin.castShadow = true;
  car.add(cabin);
  for (const sx of [-1, 1]) {
    const haunch = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.24, 1.7, 3, 0.11), paint);
    haunch.position.set(sx * 0.80, 0.71, -1.45); haunch.castShadow = true;
    car.add(haunch);
  }
  if (!speedster) {
    const roofPanel = new THREE.Mesh(new RoundedBoxGeometry(1.24, 0.07, 1.12, 2, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x141a21, roughness: 0.38, metalness: 0.35, envMapIntensity: 0.5 }));
    roofPanel.position.set(0, 1.35, -0.48); roofPanel.castShadow = true;
    car.add(roofPanel);
  }
  if (speedster) {
    // tonneau + headrest humps
    for (const sx of [-0.42, 0.42]) {
      const hump = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), paint);
      hump.scale.set(1, 0.62, 1.7); hump.position.set(sx, 0.98, -1.28); hump.castShadow = true;
      car.add(hump);
    }
  }


  // aero: splitter, skirts, diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.07, 0.45), carbon);
  splitter.position.set(0, 0.13, 2.20); car.add(splitter);
  for (const sx of [-0.88, 0.88]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 1.5), carbon);
    skirt.position.set(sx, 0.16, 0); car.add(skirt);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 0.5), carbon);
  diffuser.position.set(0, 0.22, -2.3); diffuser.rotation.x = 0.18; car.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.44), carbon);
    fin.position.set(i * 0.3, 0.2, -2.34); fin.rotation.x = 0.18; car.add(fin);
  }

  // rear wing / ducktail
  if (spec.id === 'aeris') {
    for (const sx of [-0.55, 0.55]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.22), carbon);
      strut.position.set(sx, 0.95, -2.18); car.add(strut);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.5), carbon);
      plate.position.set(sx * 1.45, 1.14, -2.28); car.add(plate);
    }
    const wing = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.06, 0.46, 2, 0.02), carbon);
    wing.position.set(0, 1.13, -2.28); wing.rotation.x = -0.14; wing.castShadow = true; car.add(wing);
  } else if (gt) {
    const lip = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.09, 0.4, 2, 0.03), paint);
    lip.position.set(0, 0.86, -2.24); lip.rotation.x = 0.32; car.add(lip);
  } else {
    const wing = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.05, 0.34, 2, 0.02), carbon);
    wing.position.set(0, 0.96, -2.24); wing.rotation.x = -0.1; car.add(wing);
    for (const sx of [-0.45, 0.45]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.16), carbon);
      strut.position.set(sx, 0.86, -2.2); car.add(strut);
    }
  }

  // lights
  const headMat = new THREE.MeshStandardMaterial({ color: 0x222211, emissive: 0xfff0c0, emissiveIntensity: 3.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x220505, emissive: 0xff2a22, emissiveIntensity: 2.6 });
  for (const sx of [-0.56, 0.56]) {
    const hl = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.12, 0.08, 2, 0.03), headMat);
    hl.position.set(sx, 0.60, 2.36); hl.rotation.y = sx * 0.18; car.add(hl);
  }
  const tail = new THREE.Mesh(new RoundedBoxGeometry(gt ? 1.62 : 1.5, 0.11, 0.07, 2, 0.03), tailMat);
  tail.position.set(0, 0.66, -2.37); car.add(tail);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.06), carbon);
  grille.position.set(0, 0.38, 2.38); car.add(grille);

  // mirrors
  for (const sx of [-1, 1]) {
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.05), carbon);
    stem.position.set(sx * 0.92, 1.02, 0.52); car.add(stem);
    const mir = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.13, 0.07, 2, 0.03), paint);
    mir.position.set(sx * 1.02, 1.05, 0.52); car.add(mir);
  }

  // exhausts + boost flame
  for (const sx of [-0.28, 0.28]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.2, 10), chrome);
    ex.rotation.x = Math.PI / 2; ex.position.set(sx, 0.34, -2.44); car.add(ex);
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x6fd4ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 10), flameMat);
  flame.rotation.x = -Math.PI / 2; flame.position.set(0, 0.34, -2.85);
  flame.visible = false; car.add(flame);

  // headlight beam (single spotlight) + target
  const beam = new THREE.SpotLight(0xffe9bb, 140, 95, 0.52, 0.55, 1.4);
  beam.position.set(0, 0.75, 2.2);
  const beamTarget = new THREE.Object3D(); beamTarget.position.set(0, 0.2, 34);
  car.add(beamTarget); beam.target = beamTarget; car.add(beam);

  // underglow disc
  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 128;
  const g2 = glowCanvas.getContext('2d');
  const grad = g2.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grad; g2.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.6),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.17, blending: THREE.AdditiveBlending, depthWrite: false, color: paintColor }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.06; car.add(glow);

  // wheels (front pair steer)
  const wheels = [], frontPivots = [];
  for (const [sx, sz, front] of [[-0.90, 1.45, true], [0.90, 1.45, true], [-0.90, -1.45, false], [0.90, -1.45, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(sx, 0.34, sz);
    const spin = makeWheel();
    pivot.add(spin); car.add(pivot);
    wheels.push(spin);
    if (front) frontPivots.push(pivot);
  }

  car.userData = { paint, flame, wheels, frontPivots, beam, glow };
  return car;
}

export function buildTrafficCar(colorHex) {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.42, metalness: 0.5, envMapIntensity: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x141c26, roughness: 0.18, metalness: 0.8 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.62, 4.3, 3, 0.14), paint);
  body.position.y = 0.58; body.castShadow = true; car.add(body);
  const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.56, 0.55, 2.1, 3, 0.12), glass);
  cabin.position.set(0, 1.08, -0.15); cabin.castShadow = true; car.add(cabin);
  const headMat = new THREE.MeshStandardMaterial({ color: 0x222211, emissive: 0xffedb8, emissiveIntensity: 2.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x220505, emissive: 0xff352c, emissiveIntensity: 2.0 });
  for (const sx of [-0.58, 0.58]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.11, 0.06), headMat);
    hl.position.set(sx, 0.66, 2.16); car.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.11, 0.06), tailMat);
    tl.position.set(sx, 0.7, -2.16); car.add(tl);
  }
  const wheels = [];
  if (!_wheelGeo) _wheelGeo = wheelGeometry();
  for (const [sx, sz] of [[-0.84, 1.4], [0.84, 1.4], [-0.84, -1.4], [0.84, -1.4]]) {
    const spin = new THREE.Group(); spin.position.set(sx, 0.34, sz);
    spin.add(new THREE.Mesh(_wheelGeo.tire, tireMat));
    const rim = new THREE.Mesh(_wheelGeo.rim, chrome); rim.scale.setScalar(0.9); spin.add(rim);
    car.add(spin); wheels.push(spin);
  }
  car.userData = { wheels };
  return car;
}

// --- CPU particle pool rendered as soft points ----------------------------
function softDotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
let _dotTex = null;

export class ParticlePool {
  constructor(count, { color = 0xffffff, additive = false, opacity = 1 } = {}) {
    if (!_dotTex) _dotTex = softDotTexture();
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);
    this.size0 = new Float32Array(count);
    this.alpha0 = new Float32Array(count);
    this.grow = new Float32Array(count);
    this.dragK = new Float32Array(count);
    this.buoy = new Float32Array(count);
    this.head = 0;
    const geo = new THREE.BufferGeometry();
    this.aSize = new Float32Array(count);
    this.aAlpha = new Float32Array(count);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.aSize, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.aAlpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: _dotTex }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; varying float vA;
        void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = min(aSize * (240.0 / max(1.0,-mv.z)), 170.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main(){ vec4 tx = texture2D(uTex, gl_PointCoord);
          gl_FragColor = vec4(uColor, tx.a * vA * uOpacity); if(gl_FragColor.a < 0.003) discard; }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }
  spawn(x, y, z, vx, vy, vz, life, size, alpha = 0.5, grow = 1.6, drag = 1.2, buoy = 0.6) {
    const i = this.head; this.head = (this.head + 1) % this.count;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life; this.maxLife[i] = life;
    this.size0[i] = size; this.alpha0[i] = alpha;
    this.grow[i] = grow; this.dragK[i] = drag; this.buoy[i] = buoy;
  }
  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) { this.aAlpha[i] = 0; continue; }
      this.life[i] -= dt;
      const j = i * 3;
      const dragF = Math.exp(-this.dragK[i] * dt);
      this.vel[j] *= dragF; this.vel[j + 2] *= dragF;
      this.vel[j + 1] = this.vel[j + 1] * dragF + this.buoy[i] * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.15) this.pos[j + 1] = 0.15;
      const t01 = Math.max(0, this.life[i] / this.maxLife[i]);
      this.aAlpha[i] = this.alpha0[i] * Math.sin(Math.min(1, t01 * 3) * Math.PI * 0.5) * Math.min(1, t01 * 1.6);
      this.aSize[i] = this.size0[i] * (1 + this.grow[i] * (1 - t01));
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
