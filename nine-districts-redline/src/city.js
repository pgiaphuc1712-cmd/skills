// The city: instanced towers with procedural windows, neon signage,
// streetlights, bridges, the archive tunnel and district ground planes.

import * as THREE from 'three';
import { mulberry32, clamp, geometryFromInterleaved } from './route.js';

const SIGN_WORDS = [
  'NINE',
  'NOVENA',
  'REDLINE',
  'RIFT',
  'KAIRO',
  'NOCTIS',
  'AERIS',
  'OPEN 24H',
  'SUNLINE',
  'APEX',
  'STUDIO 09',
  'D7',
  '►►►',
  '◆ ◆ ◆',
  'DRIFT',
  'FUEL',
];

function makeSignAtlas() {
  const size = 1024;
  const cell = size / 4;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const colors = [
    ['#ff2e6b', '#ff8fb0'],
    ['#2ee8ff', '#b9f6ff'],
    ['#ffd166', '#fff3c4'],
    ['#b06bff', '#e6ccff'],
    ['#2effb0', '#c4ffe9'],
    ['#ff7a1f', '#ffd0a8'],
  ];
  SIGN_WORDS.forEach((word, i) => {
    const cx = (i % 4) * cell;
    const cy = Math.floor(i / 4) * cell;
    const [main, hot] = colors[i % colors.length];
    ctx.save();
    ctx.translate(cx, cy);
    // panel
    const g = ctx.createLinearGradient(0, 0, cell, cell);
    g.addColorStop(0, 'rgba(6,8,14,1)');
    g.addColorStop(1, 'rgba(14,10,20,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cell, cell);
    // border
    ctx.strokeStyle = main;
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.85;
    ctx.strokeRect(10, 10, cell - 20, cell - 20);
    ctx.globalAlpha = 1;
    // tube text
    const vertical = word.length > 7;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fs = vertical ? cell * 0.16 : word.length > 5 ? cell * 0.17 : cell * 0.28;
    ctx.font = `900 ${fs}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.shadowColor = main;
    ctx.shadowBlur = 26;
    ctx.fillStyle = hot;
    if (vertical) {
      const chars = word.split('');
      chars.forEach((ch, j) => {
        ctx.fillText(ch, cell / 2, cell * 0.18 + j * fs * 1.15);
      });
    } else {
      ctx.fillText(word, cell / 2, cell / 2);
      ctx.fillText(word, cell / 2, cell / 2);
    }
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const signVert = /* glsl */ `
attribute vec2 aSign;
attribute float aFlick;
varying vec2 vUv;
varying vec2 vSign;
varying float vFlick;
void main() {
  vUv = uv;
  vSign = aSign;
  vFlick = aFlick;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const signFrag = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uTime;
uniform vec3 uTint;
varying vec2 vUv;
varying vec2 vSign;
varying float vFlick;
void main() {
  vec2 uv = (vSign + vUv * 0.25);
  vec4 tex = texture2D(uAtlas, uv);
  float flick = 1.0;
  float n = fract(sin(floor(uTime * 9.0) + vFlick * 61.0) * 43758.5453);
  if (vFlick < 0.16) flick = n > 0.22 ? 1.0 : 0.15;
  vec3 col = tex.rgb * uTint * flick;
  float a = max(max(tex.r, tex.g), tex.b);
  gl_FragColor = vec4(col * 1.35, a * flick);
  #include <colorspace_fragment>
}
`;

export class City {
  constructor(scene, route, quality = { density: 1, shadows: 2048 }) {
    this.scene = scene;
    this.route = route;
    this.quality = quality;
    this.groups = [];
    this.signAtlas = makeSignAtlas();
    this.rng = mulberry32(991173);
    this.lampPools = [];
    this.build();
  }

  build() {
    this.route.districts.forEach((d) => {
      const g = new THREE.Group();
      g.name = `district-${d.data.key}`;
      this.scene.add(g);
      this.groups.push({ group: g, district: d, startS: d.startS, endS: d.endS });
      this._buildGround(g, d);
      this._buildTowers(g, d);
      this._buildSigns(g, d);
      this._buildLamps(g, d);
      if (d.data.hazard === 'tunnel') this._buildTunnel(g, d);
      if (d.data.key === 'skybridge') this._buildBridge(g, d);
      if (d.data.key === 'cathedral') this._buildCathedral(g, d);
      if (d.data.key === 'canal') this._buildCanal(g, d);
      if (d.data.key === 'foundry') this._buildFoundry(g, d);
    });
  }

  _samplesOf(d) {
    return this.route.samples.filter((s) => s.district === d.index);
  }

  _bbox(samples) {
    const box = new THREE.Box3();
    samples.forEach((s) => box.expandByPoint(s.p));
    return box;
  }

  _buildGround(g, d) {
    const samples = this._samplesOf(d);
    const box = this._bbox(samples);
    const size = new THREE.Vector2(box.max.x - box.min.x, box.max.z - box.min.z);
    const water = d.data.key === 'canal' || d.data.key === 'skybridge';
    const geo = new THREE.PlaneGeometry(size.x + 900, size.y + 900, 1, 1);
    const mat = water
      ? new THREE.MeshStandardMaterial({
          color: 0x02060c,
          metalness: 0.92,
          roughness: 0.14,
          envMapIntensity: 1.4,
        })
      : new THREE.MeshStandardMaterial({ color: 0x070910, roughness: 0.88, metalness: 0.05 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.tag = 'ground';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(
      (box.min.x + box.max.x) / 2,
      Math.min(box.min.y, d.data.height0) - (water ? 4.5 : 1.4),
      (box.min.z + box.max.z) / 2,
    );
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  // true when a footprint of the given half-size clears the drivable corridor
  _clearOfRoad(x, z, hw, hd, margin = 2.5) {
    const pts = [
      [x, z],
      [x + hw, z + hd],
      [x - hw, z + hd],
      [x + hw, z - hd],
      [x - hw, z - hd],
    ];
    for (const [px, pz] of pts) {
      const near = this.route.nearest(px, pz);
      if (Math.abs(near.lateral) < near.sample.halfWidth + margin) return false;
    }
    return true;
  }

  _buildTowers(g, d) {
    const samples = this._samplesOf(d);
    const density = this.quality.density ?? 1;
    const rng = this.rng;
    const items = [];
    const step = Math.max(7, Math.round(12 / density));
    for (let i = 4; i < samples.length - 4; i += step) {
      const s = samples[i];
      const towerScale = d.data.key === 'bazaar' ? 0.55 : 1;
      for (const side of [-1, 1]) {
        if (rng() > 0.9) continue;
        // front rank: the canyon wall
        const offset = s.halfWidth + 8 + rng() * 12;
        const w = 10 + rng() * 16;
        const dp = 10 + rng() * 18;
        const h = (20 + Math.pow(rng(), 1.4) * 80) * towerScale;
        const fx = s.p.x + s.right.x * side * offset + (rng() - 0.5) * 5;
        const fz = s.p.z + s.right.z * side * offset + (rng() - 0.5) * 5;
        if (this._clearOfRoad(fx, fz, w * 0.55, dp * 0.55, 3)) {
          items.push({
            x: fx,
            y: s.p.y - 1.2,
            z: fz,
            w,
            h,
            dp,
            rot: s.heading + (rng() - 0.5) * 0.3,
          });
        }
        // back rank: skyline depth
        if (rng() < 0.7) {
          const off2 = s.halfWidth + 34 + rng() * 46;
          const bw = 14 + rng() * 22;
          const bd = 14 + rng() * 22;
          const bx = s.p.x + s.right.x * side * off2 + (rng() - 0.5) * 14;
          const bz = s.p.z + s.right.z * side * off2 + (rng() - 0.5) * 14;
          if (this._clearOfRoad(bx, bz, bw * 0.55, bd * 0.55, 6)) {
            items.push({
              x: bx,
              y: s.p.y - 2.5,
              z: bz,
              w: bw,
              h: (40 + Math.pow(rng(), 1.2) * 110) * towerScale,
              dp: bd,
              rot: s.heading + (rng() - 0.5) * 0.8,
            });
          }
        }
      }
    }
    if (!items.length) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const neonA = new THREE.Color(d.data.neon[0]);
    const neonB = new THREE.Color(d.data.neon[1]);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0a0d14,
      roughness: 0.66,
      metalness: 0.42,
      envMapIntensity: 0.7,
    });
    const uniforms = {
      uNeonA: { value: neonA },
      uNeonB: { value: neonB },
      uTime: { value: 0 },
    };
    this.cityUniforms = this.cityUniforms || [];
    this.cityUniforms.push(uniforms);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNeonA = uniforms.uNeonA;
      shader.uniforms.uNeonB = uniforms.uNeonB;
      shader.uniforms.uTime = uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vFacade;
           varying float vSeed;
           varying float vWall;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 iscale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
           float across = abs(objectNormal.x) > 0.5 ? position.z * iscale.z : position.x * iscale.x;
           vFacade = vec2(across, position.y * iscale.y);
           vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
           vWall = 1.0 - step(0.5, abs(objectNormal.y));`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uNeonA;
           uniform vec3 uNeonB;
           uniform float uTime;
           varying vec2 vFacade;
           varying float vSeed;
           varying float vWall;
           float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           vec2 cellSize = vec2(1.62, 2.95);
           vec2 g = vFacade / cellSize;
           vec2 cell = floor(g);
           vec2 f = fract(g);
           float aa = max(fwidth(g.x), fwidth(g.y)) * 1.1;
           float wx = smoothstep(0.1 - aa, 0.17, f.x) * (1.0 - smoothstep(0.83, 0.9 + aa, f.x));
           float wy = smoothstep(0.16 - aa, 0.23, f.y) * (1.0 - smoothstep(0.76, 0.83 + aa, f.y));
           float rnd = h21(cell + vSeed * 137.0);
           float lit = step(0.61, rnd);
           vec3 warm = vec3(1.0, 0.78, 0.5);
           vec3 cool = vec3(0.62, 0.8, 1.0);
           vec3 tint = mix(warm, cool, step(0.52, h21(cell * 1.7 + vSeed * 31.0)));
           tint = mix(tint, uNeonA, 0.3 * step(0.86, h21(cell * 3.1 + vSeed)));
           float bright = 0.45 + 0.55 * h21(cell * 2.7 + vSeed * 7.0);
           float grad = mix(1.0, 0.5, smoothstep(0.22, 0.78, f.y));
           float glass = wx * wy * vWall;
           totalEmissiveRadiance += tint * glass * lit * bright * grad * 0.95;
           // unlit panes catch a little sky
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.05, 0.075), glass * (1.0 - lit) * 0.85);
           // floor slab shadow line between storeys
           float slab = 1.0 - smoothstep(0.0, 0.055, abs(fract(g.y) - 0.955));
           diffuseColor.rgb *= 1.0 - 0.4 * slab * vWall;
           // neon crown on the top edge + faint vertical wash
           float crown = smoothstep(0.985, 1.0, vFacade.y / max(vFacade.y + 1.0, 1.0)) * vWall;
           totalEmissiveRadiance += mix(uNeonA, uNeonB, vSeed) * crown * 0.35;
           totalEmissiveRadiance += uNeonA * 0.02 * vWall * (1.0 - glass);`,
        );
    };
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.userData.tag = 'towers';
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    items.forEach((it, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.rot);
      pos.set(it.x, it.y, it.z);
      scl.set(it.w, it.h, it.dp);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    g.add(mesh);
    this.towers = this.towers || [];
    this.towers.push({ mesh, uniforms });
  }

  _buildSigns(g, d) {
    const samples = this._samplesOf(d);
    const rng = this.rng;
    const placements = [];
    for (let i = 20; i < samples.length - 20; i += Math.round(34 + rng() * 26)) {
      const s = samples[i];
      const side = rng() > 0.5 ? 1 : -1;
      const off = s.halfWidth + 6.5 + rng() * 3;
      const scale = 3.2 + rng() * 5.4;
      placements.push({
        x: s.p.x + s.right.x * side * off,
        y: s.p.y + 4.5 + rng() * 22,
        z: s.p.z + s.right.z * side * off,
        rot: s.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
        scale,
        sign: Math.floor(rng() * 16),
        flick: rng(),
      });
    }
    if (!placements.length) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    const count = placements.length;
    const signs = new Float32Array(count * 2);
    const flicks = new Float32Array(count);
    placements.forEach((p, i) => {
      signs[i * 2] = (p.sign % 4) * 0.25;
      signs[i * 2 + 1] = 1 - (Math.floor(p.sign / 4) + 1) * 0.25;
      flicks[i] = p.flick;
    });
    geo.setAttribute('aSign', new THREE.InstancedBufferAttribute(signs, 2));
    geo.setAttribute('aFlick', new THREE.InstancedBufferAttribute(flicks, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.signAtlas },
        uTime: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: signVert,
      fragmentShader: signFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    placements.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
      pos.set(p.x, p.y, p.z);
      scl.set(p.scale * 1.6, p.scale, 1);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    g.add(mesh);
    this.signs = this.signs || [];
    this.signs.push({ mesh, mat });
  }

  _buildLamps(g, d) {
    const samples = this._samplesOf(d);
    const poleGeo = new THREE.CylinderGeometry(0.16, 0.22, 9, 6);
    poleGeo.translate(0, 4.5, 0);
    const headGeo = new THREE.BoxGeometry(1.5, 0.26, 0.7);
    headGeo.translate(0.6, 9, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x14171f, metalness: 0.7, roughness: 0.4 });
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(d.data.neon[1]).multiplyScalar(2.2), toneMapped: false });
    const lamps = [];
    for (let i = 10; i < samples.length - 10; i += 22) {
      const s = samples[i];
      const side = Math.floor(i / 22) % 2 === 0 ? 1 : -1;
      lamps.push({
        x: s.p.x + s.right.x * side * (s.halfWidth + 1.4),
        y: s.p.y,
        z: s.p.z + s.right.z * side * (s.halfWidth + 1.4),
        rot: s.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
      });
    }
    if (!lamps.length) return;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);
    lamps.forEach((l, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.rot);
      pos.set(l.x, l.y, l.z);
      m.compose(pos, q, scl);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    poles.frustumCulled = false;
    heads.frustumCulled = false;
    g.add(poles, heads);

    // fake light pools on the tarmac: additive discs that read as wet light spill
    const poolGeo = new THREE.PlaneGeometry(11, 11);
    const poolMat = new THREE.MeshBasicMaterial({
      map: radialTexture(new THREE.Color(d.data.neon[1]).multiplyScalar(0.9)),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.18,
    });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
    const qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    lamps.forEach((l, i) => {
      pos.set(l.x - Math.sin(l.rot) * 3, l.y + 0.06, l.z - Math.cos(l.rot) * 3);
      m.compose(pos, qFlat, new THREE.Vector3(1, 1, 1));
      pools.setMatrixAt(i, m);
    });
    pools.instanceMatrix.needsUpdate = true;
    pools.frustumCulled = false;
    g.add(pools);
  }

  _buildTunnel(g, d) {
    const samples = this._samplesOf(d);
    const from = Math.round(60 / 2);
    const to = samples.length - Math.round(90 / 2);
    const wall = [];
    const ceil = [];
    const glow = [];
    const H = 8.5;
    for (let i = from; i < to - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      for (const side of [-1, 1]) {
        const aBase = a.p.clone().addScaledVector(a.right, side * (a.halfWidth + 0.7));
        const bBase = b.p.clone().addScaledVector(b.right, side * (b.halfWidth + 0.7));
        const aTop = aBase.clone().setY(aBase.y + H);
        const bTop = bBase.clone().setY(bBase.y + H);
        wall.push(
          aBase.x, aBase.y, aBase.z, 0, a.s / 6,
          bBase.x, bBase.y, bBase.z, 0, b.s / 6,
          bTop.x, bTop.y, bTop.z, 1, b.s / 6,
          aBase.x, aBase.y, aBase.z, 0, a.s / 6,
          bTop.x, bTop.y, bTop.z, 1, b.s / 6,
          aTop.x, aTop.y, aTop.z, 1, a.s / 6,
        );
        // ceiling strip lights
        if (i % 8 === 0) {
          const c = a.p.clone().addScaledVector(a.right, side * (a.halfWidth * 0.55)).setY(a.p.y + H - 0.35);
          const half = a.halfWidth * 0.4;
          const n = a.right.clone();
          glow.push(
            c.x - n.x * half, c.y, c.z - n.z * half, 0, 0,
            c.x + n.x * half, c.y, c.z + n.z * half, 1, 0,
            c.x + n.x * half, c.y - 0.5, c.z + n.z * half, 1, 1,
            c.x - n.x * half, c.y, c.z - n.z * half, 0, 0,
            c.x + n.x * half, c.y - 0.5, c.z + n.z * half, 1, 1,
            c.x - n.x * half, c.y - 0.5, c.z - n.z * half, 0, 1,
          );
        }
      }
      const aL = a.p.clone().addScaledVector(a.right, -(a.halfWidth + 0.7)).setY(a.p.y + H);
      const aR = a.p.clone().addScaledVector(a.right, a.halfWidth + 0.7).setY(a.p.y + H);
      const bL = b.p.clone().addScaledVector(b.right, -(b.halfWidth + 0.7)).setY(b.p.y + H);
      const bR = b.p.clone().addScaledVector(b.right, b.halfWidth + 0.7).setY(b.p.y + H);
      ceil.push(
        aL.x, aL.y, aL.z, 0, a.s / 8,
        aR.x, aR.y, aR.z, 1, a.s / 8,
        bR.x, bR.y, bR.z, 1, b.s / 8,
        aL.x, aL.y, aL.z, 0, a.s / 8,
        bR.x, bR.y, bR.z, 1, b.s / 8,
        bL.x, bL.y, bL.z, 0, b.s / 8,
      );
    }
    const mk = (arr, mat) => {
      const geo = geometryFromInterleaved(arr);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.tag = 'tunnel' + (arr === wall ? ':wall' : arr === ceil ? ':ceil' : ':glow');
      mesh.frustumCulled = false;
      g.add(mesh);
      return mesh;
    };
    mk(
      wall,
      new THREE.MeshStandardMaterial({
        color: 0x0c0a14,
        roughness: 0.42,
        metalness: 0.55,
        envMapIntensity: 0.8,
      }),
      true,
    );
    mk(ceil, new THREE.MeshStandardMaterial({ color: 0x08060f, roughness: 0.7, metalness: 0.3 }), true);
    mk(
      glow,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(d.data.neon[0]).multiplyScalar(2.4),
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
      false,
    );
  }

  _buildBridge(g, d) {
    const samples = this._samplesOf(d);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.6, metalness: 0.5 });
    for (let i = 30; i < samples.length - 30; i += 26) {
      const s = samples[i];
      const h = s.p.y + 8;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, h, 8), pillarMat);
      p.position.set(s.p.x, s.p.y - h / 2, s.p.z);
      p.castShadow = true;
      g.add(p);
      // splayed top
      const cap = new THREE.Mesh(new THREE.BoxGeometry(s.halfWidth * 2.3, 1.1, 2.4), pillarMat);
      cap.position.set(s.p.x, s.p.y - 0.7, s.p.z);
      cap.rotation.y = s.heading;
      g.add(cap);
    }
    // cable-stayed mast every ~300 m
    for (let i = 60; i < samples.length - 60; i += 150) {
      const s = samples[i];
      const mastH = 62;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, mastH, 8), pillarMat);
      const side = new THREE.Vector3(s.right.x, 0, s.right.z);
      const base = new THREE.Vector3(s.p.x, s.p.y, s.p.z).addScaledVector(side, s.halfWidth + 5);
      mast.position.set(base.x, base.y + mastH / 2, base.z);
      g.add(mast);
      const cableMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(d.data.neon[0]),
        transparent: true,
        opacity: 0.4,
      });
      const pts = [];
      for (let k = -6; k <= 6; k++) {
        const t = samples[clamp(i + k * 4, 0, samples.length - 1)];
        pts.push(base.x, base.y + mastH, base.z, t.p.x, t.p.y + 0.6, t.p.z);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.add(new THREE.LineSegments(cg, cableMat));
    }
  }

  _buildCathedral(g, d) {
    // decorative huge side buttresses so the district reads as a cathedral nave
    const samples = this._samplesOf(d);
    const mat = new THREE.MeshStandardMaterial({ color: 0x14111c, roughness: 0.75, metalness: 0.25 });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(d.data.neon[0]).multiplyScalar(1.7),
      toneMapped: false,
    });
    for (let i = 40; i < samples.length - 40; i += 42) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, 34, 5.5), mat);
        b.position.set(
          s.p.x + s.right.x * side * (s.halfWidth + 3.4),
          s.p.y + 17,
          s.p.z + s.right.z * side * (s.halfWidth + 3.4),
        );
        b.rotation.y = s.heading;
        b.castShadow = true;
        g.add(b);
        const v = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 20), glowMat);
        v.position.copy(b.position).addScaledVector(s.right, side * -1.7);
        v.rotation.y = s.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        v.position.y += 3;
        g.add(v);
      }
    }
  }

  _buildCanal(g, d) {
    // quay walls + mooring posts along the water
    const samples = this._samplesOf(d);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.8, metalness: 0.2 });
    for (let i = 20; i < samples.length - 20; i += 30) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(2.4, 5, 2.4), mat);
        p.position.set(
          s.p.x + s.right.x * side * (s.halfWidth + 3.2),
          s.p.y - 2.4,
          s.p.z + s.right.z * side * (s.halfWidth + 3.2),
        );
        p.rotation.y = s.heading;
        g.add(p);
      }
    }
  }

  _buildFoundry(g, d) {
    const samples = this._samplesOf(d);
    const mat = new THREE.MeshStandardMaterial({ color: 0x120f0c, roughness: 0.8, metalness: 0.4 });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff7a22).multiplyScalar(2.0),
      toneMapped: false,
    });
    for (let i = 30; i < samples.length - 30; i += 36) {
      const s = samples[i];
      const side = i % 72 < 36 ? 1 : -1;
      // chimney
      const h = 30 + (i % 5) * 9;
      const chim = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.4, h, 10), mat);
      chim.position.set(
        s.p.x + s.right.x * side * (s.halfWidth + 16),
        s.p.y + h / 2,
        s.p.z + s.right.z * side * (s.halfWidth + 16),
      );
      g.add(chim);
      // molten furnace window at road level
      const win = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.2), glowMat);
      win.position.set(
        s.p.x + s.right.x * side * (s.halfWidth + 6),
        s.p.y + 2.6,
        s.p.z + s.right.z * side * (s.halfWidth + 6),
      );
      win.rotation.y = s.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      g.add(win);
    }
  }

  applyTheme(district) {
    // keep per-district animated uniforms in sync (sign flicker uses time only)
    return district.data;
  }

  update(time, playerS, cameraPos) {
    this.cityUniforms?.forEach((u) => (u.uTime.value = time));
    this.signs?.forEach((s) => (s.mat.uniforms.uTime.value = time));
    this.groups.forEach((g) => {
      const visible = playerS > g.startS - 900 && playerS < g.endS + 900;
      if (g.group.visible !== visible) g.group.visible = visible;
    });
  }
}

function radialTexture(color) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  const col = color.getStyle();
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, col.replace('rgb', 'rgba').replace(')', ',0.35)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
