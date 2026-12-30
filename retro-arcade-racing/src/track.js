// Sunset Coast GP track + island world.
// Procedural pipeline: closed Catmull-Rom circuit spline -> arc-length samples ->
// island heightfield (fBm + ridged mountains) -> thermal erosion simulation ->
// track flattening blend (the terrain grows around the road profile) ->
// ribbon road, curbs, gantry, and thousands of GPU-instanced props.
// Also: wave-shader ocean, adaptively-tessellated distant mountain ring with
// vertex displacement, light-shaft cards, POM rocks and translucent leaves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32, fbm, ridged, clamp, clamp01, lerp, smoothstep,
  makeNoiseTexture, canvasTexture, TAU,
} from './util.js';
import { SUN_DIR, shaftTexture } from './sky.js';

export const WORLD_SIZE = 1700;
const GRID_N = 288;                 // heightfield cells (289^2 verts, ~5.9 m spacing)
const TRACK_N = 2600;               // spline samples
const ROAD_HALF = 5.6;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// Road shoulder drop profile (metres below road-bed height at |d|).
export function shoulderDrop(d) {
  const a = Math.abs(d);
  if (a <= 6.5) return 0;
  if (a < 13) return (a - 6.5) * 0.07;
  return 0.455 + (a - 13) * 0.09;
}

function dataTexture(data, size) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class TrackWorld {
  constructor() {
    this.group = new THREE.Group();
    this.leafMats = [];
    this.boostPads = [];
    this.oceanUniforms = null;
    this.boostTex = null;
    this.noiseTex = null;
  }

  // ---- spline + samples -------------------------------------------------
  buildSamples() {
    // Circuit "Cala del Sol" — blocked out from real corner types (level-design
    // skill): 500 m start straight -> T1 medium left -> north chute -> T2 Faro
    // hairpin (~60 km/h) -> uphill esses -> T3 sweeper -> infield straight ->
    // T4 stadium left (blind crest) -> T5/T6 south bowl -> final kink.
    // Validated with the same curvature/braking model the AI uses.
    const pts = [
      [468, 5, 380], [474, 5, 170], [470, 6, -80],      // start/finish straight
      [438, 9, -205], [340, 13, -270],                  // T1 medium left
      [180, 20, -300], [20, 26, -315], [-140, 34, -300],// north chute, climbing
      [-235, 40, -252], [-266, 44, -222], [-244, 46, -196], [-208, 47, -192], // T2 Faro hairpin
      [-110, 50, -230], [-30, 52, -195], [40, 54, -235], [110, 55, -190],     // uphill esses
      [170, 56, -120], [195, 57, -20], [185, 58, 90],   // T3 sweeper + infield straight
      [150, 58, 170], [240, 55, 215],                   // T4 stadium left (crest)
      [330, 48, 250], [360, 40, 340],                   // T5 right
      [330, 30, 420], [430, 18, 455],                   // T6 south bowl + final kink
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    this.length = curve.getLength();
    const N = TRACK_N;
    this.N = N;
    this.spacing = this.length / N;
    const spaced = curve.getSpacedPoints(N); // N+1, last == first (closed)
    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.lx = new Float32Array(N); this.lz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = spaced[i];
      this.px[i] = p.x; this.py[i] = p.y; this.pz[i] = p.z;
    }
    for (let i = 0; i < N; i++) {
      const a = spaced[(i - 1 + N) % N], b = spaced[(i + 1) % N];
      let tx = b.x - a.x, tz = b.z - a.z;
      const il = 1 / Math.hypot(tx, tz);
      tx *= il; tz *= il;
      this.tx[i] = tx; this.tz[i] = tz;
      this.lx[i] = tz; this.lz[i] = -tx; // left = up x tangent
    }
    // corner speed targets from curvature, then brake/acceliled profile passes
    const v = new Float32Array(N).fill(72);
    for (let i = 0; i < N; i++) {
      for (const ahead of [10, 26]) {
        const j = (i + ahead) % N;
        const dot = clamp(this.tx[i] * this.tx[j] + this.tz[i] * this.tz[j], -1, 1);
        const ang = Math.acos(dot);
        const arc = ahead * this.spacing;
        const radius = arc / Math.max(ang, 1e-4);
        const vv = clamp(Math.sqrt(12.5 * radius), 12, 72);
        if (vv < v[i]) v[i] = vv;
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const lim = Math.sqrt(v[j] * v[j] + 2 * 6.5 * this.spacing);
        if (lim < v[i]) v[i] = lim;
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const lim = Math.sqrt(v[i] * v[i] + 2 * 4.0 * this.spacing);
        if (lim < v[j]) v[j] = lim;
      }
    }
    this.curveSpeed = v;
    // spatial hash of track segments (every 2nd sample) for distance queries
    this.segBuckets = new Map();
    this.segCell = 28;
    const addSeg = (ax, az, bx, bz, ai) => {
      const seg = { ax, az, bx, bz, ai };
      const x0 = Math.floor(Math.min(ax, bx) / this.segCell), x1 = Math.floor(Math.max(ax, bx) / this.segCell);
      const z0 = Math.floor(Math.min(az, bz) / this.segCell), z1 = Math.floor(Math.max(az, bz) / this.segCell);
      for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
        const k = ix * 4096 + iz;
        if (!this.segBuckets.has(k)) this.segBuckets.set(k, []);
        this.segBuckets.get(k).push(seg);
      }
    };
    for (let i = 0; i < N; i += 2) {
      const j = (i + 2) % N;
      addSeg(this.px[i], this.pz[i], this.px[j], this.pz[j], i);
    }
  }

  // Nearest track segment to (x,z): {d (abs), s (m), py, idxF}
  distToTrack(x, z) {
    const cx = Math.floor(x / this.segCell), cz = Math.floor(z / this.segCell);
    let best = 1e12, bs = 0, bpy = 0, bidx = 0;
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const arr = this.segBuckets.get(ix * 4096 + iz);
      if (!arr) continue;
      for (const s of arr) {
        const abx = s.bx - s.ax, abz = s.bz - s.az;
        const len2 = abx * abx + abz * abz || 1e-6;
        let t = ((x - s.ax) * abx + (z - s.az) * abz) / len2;
        t = clamp01(t);
        const dx = x - (s.ax + abx * t), dz = z - (s.az + abz * t);
        const d2 = dx * dx + dz * dz;
        if (d2 < best) {
          best = d2;
          bidx = s.ai + t * 2;
          bs = bidx * this.spacing;
          const j = (s.ai + 2) % this.N;
          bpy = lerp(this.py[s.ai], this.py[j], t);
        }
      }
    }
    return { d: Math.sqrt(best), s: bs % this.length, py: bpy, idxF: bidx };
  }

  sampleAt(sMeters) {
    const L = this.length, N = this.N;
    const f = (((sMeters % L) + L) % L) / L * N;
    const i0 = Math.floor(f) % N, i1 = (i0 + 1) % N, t = f - Math.floor(f);
    let tx = lerp(this.tx[i0], this.tx[i1], t), tz = lerp(this.tz[i0], this.tz[i1], t);
    const il = 1 / Math.hypot(tx, tz); tx *= il; tz *= il;
    return {
      x: lerp(this.px[i0], this.px[i1], t), y: lerp(this.py[i0], this.py[i1], t),
      z: lerp(this.pz[i0], this.pz[i1], t), tx, tz, lx: tz, lz: -tx,
      speed: lerp(this.curveSpeed[i0], this.curveSpeed[i1], t),
    };
  }

  // Car-side nearest-sample search in a window around hint index.
  // Returns fractional index (wrapped), arc-length s (wrapped), signed lateral d (+ = left).
  nearestTo(x, z, hintIdx) {
    const N = this.N;
    let bi = Math.round(hintIdx) % N; if (bi < 0) bi += N;
    let best = 1e12, bestI = bi;
    for (let k = -110; k <= 110; k++) {
      const i = (((bi + k) % N) + N) % N;
      const dx = x - this.px[i], dz = z - this.pz[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bestI = i; }
    }
    // refine on segment bestI -> bestI+1 (choose direction by hint continuity)
    const i = bestI, j = (i + 1) % N;
    const ax = this.px[i], az = this.pz[i];
    const abx = this.px[j] - ax, abz = this.pz[j] - az;
    const len2 = abx * abx + abz * abz || 1e-6;
    let t = clamp01(((x - ax) * abx + (z - az) * abz) / len2);
    // if car is closer to previous segment, allow t<0 projection on prev segment
    let idxF = i + t;
    if (t < 0.25) {
      const ip = (((i - 1) % N) + N) % N;
      const axp = this.px[ip], azp = this.pz[ip];
      const abxp = ax - axp, abzp = az - azp;
      const tp = clamp01(((x - axp) * abxp + (z - azp) * abzp) / (abxp * abxp + abzp * abzp || 1e-6));
      const dxp = x - (axp + abxp * tp), dzp = z - (azp + abzp * tp);
      if (dxp * dxp + dzp * dzp < best) { idxF = ip + tp; }
    }
    const iw = Math.floor(idxF), fw = idxF - iw;
    const i0 = ((iw % N) + N) % N, i1 = (i0 + 1) % N;
    const qx = lerp(this.px[i0], this.px[i1], fw), qz = lerp(this.pz[i0], this.pz[i1], fw);
    let tx = lerp(this.tx[i0], this.tx[i1], fw), tz = lerp(this.tz[i0], this.tz[i1], fw);
    const il = 1 / Math.hypot(tx, tz); tx *= il; tz *= il;
    const lx = tz, lz = -tx;
    const d = (x - qx) * lx + (z - qz) * lz;
    return { idxF, s: ((((idxF * this.spacing) % this.length) + this.length) % this.length), d, tx, tz, lx, lz, qx, qz };
  }

  profileY(sMeters) { return this.sampleAt(sMeters).y; }

  // ---- heightfield -------------------------------------------------------
  naturalHeight(x, z) {
    const d = Math.hypot(x / 850, z / 790);
    let h = -7 + 16 * smoothstep(1.12, 0.62, d);
    h += (fbm(x * 0.0016 + 3.1, z * 0.0016 - 1.7, 4) - 0.35) * 20 * smoothstep(0.3, 0.9, d);
    const west = smoothstep(220, -320, x), north = smoothstep(120, -280, z);
    const mMask = clamp01(west * 0.95 + north * 0.65) * smoothstep(1.06, 0.7, d);
    const ridge = ridged(x * 0.00105 + 9.3, z * 0.00105 - 4.2, 4);
    h += ridge * ridge * 155 * mMask;
    const east = ridged(x * 0.002 - 5, z * 0.002 + 8, 3);
    h += east * east * 42 * smoothstep(360, 650, x) * smoothstep(0.35, 0.95, d);
    const plain = smoothstep(120, 380, z) * smoothstep(1.12, 0.78, d);
    h = lerp(h, 2.4 + fbm(x * 0.004, z * 0.004, 3) * 3.2, plain * 0.85);
    return h;
  }

  buildHeightfield() {
    const GN = GRID_N, W = WORLD_SIZE, step = W / GN;
    const n = GN + 1;
    const H = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        H[iz * n + ix] = this.naturalHeight(-W / 2 + ix * step, -W / 2 + iz * step);
      }
    }
    // Thermal erosion: talus-angle relaxation passes (erosion noise shaping).
    const talus = 1.45;
    for (let iter = 0; iter < 16; iter++) {
      const delta = new Float32Array(n * n);
      for (let iz = 1; iz < GN; iz++) for (let ix = 1; ix < GN; ix++) {
        const i = iz * n + ix, h = H[i];
        let maxD = 0, maxJ = -1;
        const nb = [i - 1, i + 1, i - n, i + n];
        for (const j of nb) {
          const dd = h - H[j];
          if (dd > maxD) { maxD = dd; maxJ = j; }
        }
        if (maxJ >= 0 && maxD > talus) {
          const move = (maxD - talus) * 0.22;
          delta[i] -= move; delta[maxJ] += move;
        }
      }
      for (let i = 0; i < n * n; i++) H[i] += delta[i];
    }
    // Flatten toward road profile near the circuit.
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const x = -W / 2 + ix * step, z = -W / 2 + iz * step;
        const q = this.distToTrack(x, z);
        if (q.d < 32) {
          const target = q.py - shoulderDrop(q.d);
          H[iz * n + ix] = lerp(H[iz * n + ix], target, smoothstep(32, 13, q.d));
        }
      }
    }
    this.H = H; this.GN = GN; this.gridStep = step;
  }

  heightAt(x, z) {
    const GN = this.GN, n = GN + 1, step = this.gridStep, W = WORLD_SIZE;
    const fx = clamp((x + W / 2) / step, 0, GN - 0.001);
    const fz = clamp((z + W / 2) / step, 0, GN - 0.001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const i00 = iz * n + ix;
    const h00 = this.H[i00], h10 = this.H[i00 + 1], h01 = this.H[i00 + n], h11 = this.H[i00 + n + 1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  groundY(x, z) {
    const q = this.distToTrack(x, z);
    let y = this.heightAt(x, z);
    if (q.d < 30) {
      const target = q.py - shoulderDrop(q.d);
      y = lerp(y, target, smoothstep(30, 13, q.d));
    }
    return y;
  }

  // Surface height for a car at arc position s, signed lateral d.
  surfaceY(x, z, sMeters, d) {
    const ad = Math.abs(d);
    if (ad >= 30) return this.heightAt(x, z);
    const yt = this.profileY(sMeters) - shoulderDrop(ad);
    return lerp(this.heightAt(x, z), yt, clamp01(1 - smoothstep(16, 30, ad)));
  }

  // ---- shader patches ------------------------------------------------------
  patchLeaves(mat, glowHex, strength) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunView = { value: new THREE.Vector3(0, 1, 0) };
      shader.uniforms.uLeafGlow = { value: new THREE.Color(glowHex) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLeafViewPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvLeafViewPos = -mvPosition.xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLeafViewPos;\nuniform vec3 uSunView;\nuniform vec3 uLeafGlow;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 Vv = normalize(vLeafViewPos);
            float trans = pow(clamp(dot(Vv, -uSunView), 0.0, 1.0), 2.5);
            totalEmissiveRadiance += uLeafGlow * trans * ${strength.toFixed(3)};
          }`);
      mat.userData.shader = shader;
    };
    mat.customProgramCacheKey = () => 'leaf-' + glowHex + '-' + strength;
    this.leafMats.push(mat);
  }

  patchPOM(mat, heightTex, scale = 0.055) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHeightMap = { value: heightTex };
      shader.uniforms.uPOMScale = { value: scale };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uHeightMap;\nuniform float uPOMScale;')
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 Vv = normalize(vViewPosition);
          vec3 q0 = dFdx(vViewPosition);
          vec3 q1 = dFdy(vViewPosition);
          vec3 Nn = normalize(cross(q0, q1));
          if (dot(Nn, Vv) < 0.0) Nn = -Nn;
          vec2 s0 = dFdx(vMapUv);
          vec2 s1 = dFdy(vMapUv);
          vec3 R1 = cross(q1, Nn);
          vec3 R2 = cross(Nn, q0);
          vec3 Tn = normalize(R1 * s1.y - R2 * s0.y + vec3(1e-5));
          vec3 Bn = normalize(cross(Nn, Tn));
          vec3 Vts = normalize(vec3(dot(Tn, Vv), dot(Bn, Vv), dot(Nn, Vv)));
          vec2 deltaUv = Vts.xy / max(Vts.z, 0.18) * uPOMScale;
          float stepsLeft = 6.0;
          float depth = 0.0;
          float shade = 1.0;
          for (int i = 0; i < 6; i++) {
            vec2 uv2 = vMapUv - deltaUv * (depth + 1.0 / stepsLeft);
            float hh = texture2D(uHeightMap, uv2).r;
            float nd = depth + 1.0 / stepsLeft;
            if (hh > nd) { shade = 1.0 - nd * 0.45; break; }
            depth = nd;
            shade = 1.0 - nd * 0.3;
          }
          diffuseColor.rgb *= shade;
        }`);
    };
    mat.customProgramCacheKey = () => 'pom-' + scale;
  }

  patchDisplace(mat, noiseTex, freq, amp) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDispNoise = { value: noiseTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uDispNoise;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            float dn = texture2D(uDispNoise, position.xz * ${freq.toFixed(5)}).b;
            float dn2 = texture2D(uDispNoise, position.xz * ${(freq * 3.1).toFixed(5)}).r;
            float fade = smoothstep(900.0, 1900.0, length(position.xz));
            transformed += normal * ((dn - 0.5) * ${(amp * 0.7).toFixed(1)} + (dn2 - 0.5) * ${(amp * 0.3).toFixed(1)}) * fade;
          }`);
    };
    mat.customProgramCacheKey = () => 'disp-' + freq + '-' + amp;
  }

  // ---- meshes -------------------------------------------------------------
  buildTerrain() {
    const GN = this.GN, n = GN + 1, W = WORLD_SIZE, step = this.gridStep;
    const pos = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix;
      pos[i * 3] = -W / 2 + ix * step;
      pos[i * 3 + 1] = this.H[i];
      pos[i * 3 + 2] = -W / 2 + iz * step;
      uv[i * 2] = (ix / GN) * 120; uv[i * 2 + 1] = (iz / GN) * 120;
    }
    const idx = [];
    for (let iz = 0; iz < GN; iz++) for (let ix = 0; ix < GN; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal');
    const col = new Float32Array(n * n * 3);
    const cSand = [0.86, 0.74, 0.52], cGrassA = [0.30, 0.66, 0.28], cGrassB = [0.45, 0.75, 0.32];
    const cDry = [0.72, 0.74, 0.38], cRockA = [0.55, 0.49, 0.44], cRockB = [0.42, 0.37, 0.33];
    const cSnow = [0.95, 0.97, 1.0], cWet = [0.52, 0.47, 0.35];
    for (let i = 0; i < n * n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const ny = nrm.getY(i);
      const patch = fbm(x * 0.006 + 40, z * 0.006 - 17, 3);
      let r = lerp(cGrassA[0], cGrassB[0], patch), g = lerp(cGrassA[1], cGrassB[1], patch), b = lerp(cGrassA[2], cGrassB[2], patch);
      const dry = smoothstep(0.60, 0.74, fbm(x * 0.0035 - 21, z * 0.0035 + 9, 3)) * 0.7;
      r = lerp(r, cDry[0], dry); g = lerp(g, cDry[1], dry); b = lerp(b, cDry[2], dry);
      const sandMix = smoothstep(3.4, 1.7, y);
      r = lerp(r, cSand[0], sandMix); g = lerp(g, cSand[1], sandMix); b = lerp(b, cSand[2], sandMix);
      const strata = 0.5 + 0.5 * Math.sin(y * 0.85 + fbm(x * 0.01, z * 0.01, 2) * 4.0);
      const rr = lerp(cRockA[0], cRockB[0], strata), rg = lerp(cRockA[1], cRockB[1], strata), rb = lerp(cRockA[2], cRockB[2], strata);
      const rockMix = smoothstep(0.80, 0.58, ny);
      r = lerp(r, rr, rockMix); g = lerp(g, rg, rockMix); b = lerp(b, rb, rockMix);
      const snowMix = smoothstep(102, 128, y) * smoothstep(0.92, 0.72, ny);
      r = lerp(r, cSnow[0], snowMix); g = lerp(g, cSnow[1], snowMix); b = lerp(b, cSnow[2], snowMix);
      const wetMix = smoothstep(0.4, -2.5, y);
      r = lerp(r, cWet[0], wetMix); g = lerp(g, cWet[1], wetMix); b = lerp(b, cWet[2], wetMix);
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const detailTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rnd = mulberry32(99);
      ctx.fillStyle = '#d8d8d8'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) {
        const v = 175 + Math.floor(rnd() * 80);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
      }
      for (let i = 0; i < 60; i++) {
        const v = 190 + Math.floor(rnd() * 50);
        ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
        ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, 4 + rnd() * 12, 0, TAU); ctx.fill();
      }
    }, { repeat: true });
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detailTex, roughness: 0.97, metalness: 0, envMapIntensity: 0.22 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  buildRoad() {
    const N = this.N, stepI = 2, rows = Math.ceil(N / stepI) + 1;
    const OFF = [-9.4, -6.6, -5.6, -2.8, 0, 2.8, 5.6, 6.6, 9.4];
    const lift = (o) => {
      const a = Math.abs(o);
      if (a <= 5.6) return 0.04 + 0.06 * (1 - (o / 6.6) * (o / 6.6));
      if (a <= 6.6) return 0.105;
      return 0.02 - (a - 6.6) * 0.05;
    };
    const cols = OFF.length;
    const pos = [], uvA = [], idx = [];
    for (let r = 0; r < rows; r++) {
      const i = (r * stepI) % N;
      const s = r * stepI * this.spacing;
      const py = this.py[i];
      for (let c = 0; c < cols; c++) {
        const o = OFF[c];
        pos.push(this.px[i] + this.lx[i] * o, py - shoulderDrop(o) + lift(o), this.pz[i] + this.lz[i] * o);
        uvA.push((o + 9.4) / 18.8, s / 9);
      }
      if (r < rows - 1) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
          idx.push(a, cc, b, b, cc, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const asphaltTex = canvasTexture(512, 512, (ctx, w, h) => {
      const rnd = mulberry32(4242);
      ctx.fillStyle = '#454a51'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 15000; i++) {
        const v = 55 + Math.floor(rnd() * 55);
        ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
        ctx.fillRect(rnd() * w, rnd() * h, 1.6, 1.6);
      }
      ctx.fillStyle = 'rgba(28,30,34,0.30)';
      ctx.fillRect(w * 0.22, 0, w * 0.17, h); ctx.fillRect(w * 0.61, 0, w * 0.17, h);
      ctx.fillStyle = '#e8e6da';
      ctx.fillRect(w * 0.045, 0, w * 0.016, h); ctx.fillRect(w * 0.939, 0, w * 0.016, h);
      ctx.fillStyle = '#e9c33a';
      ctx.fillRect(w * 0.492, h * 0.08, w * 0.016, h * 0.38);
    }, { repeat: true, aniso: 8 });
    asphaltTex.wrapT = THREE.RepeatWrapping;
    const roadMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.93, metalness: 0, envMapIntensity: 0.18, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const road = new THREE.Mesh(geo, roadMat);
    road.receiveShadow = true;
    this.group.add(road);

    // Red/white curbs — only through real corners (radius < ~170 m), extended
    // ~24 m into entry/exit. Straights keep clean grass shoulders.
    const curbMask = new Uint8Array(rows);
    for (let r = 0; r < rows; r++) {
      const i = (r * stepI) % N;
      if (this.curveSpeed[i] < 46) {
        for (let k = -10; k <= 10; k++) curbMask[(r + k + rows) % rows] = 1;
      }
    }
    for (const side of [-1, 1]) {
      const cpos = [], ccol = [], cidx = [];
      const oIn = side * 5.55, oOut = side * 6.55;
      for (let r = 0; r < rows; r++) {
        const i = (r * stepI) % N;
        const s = r * stepI * this.spacing;
        const py = this.py[i];
        const segRed = Math.floor(s / 3) % 2 === 0;
        const cc = segRed ? [0.85, 0.23, 0.18] : [0.95, 0.93, 0.88];
        cpos.push(this.px[i] + this.lx[i] * oIn, py + 0.10, this.pz[i] + this.lz[i] * oIn);
        cpos.push(this.px[i] + this.lx[i] * oOut, py + 0.125, this.pz[i] + this.lz[i] * oOut);
        ccol.push(...cc, ...cc);
        if (r < rows - 1 && curbMask[r] && curbMask[r + 1]) {
          const a = r * 2, b = a + 1, c2 = a + 2, d = a + 3;
          if (side > 0) cidx.push(a, c2, b, b, c2, d); else cidx.push(a, b, c2, b, d, c2);
        }
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
      cg.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3));
      cg.setIndex(cidx);
      cg.computeVertexNormals();
      const curb = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, envMapIntensity: 0.25 }));
      curb.receiveShadow = true;
      this.group.add(curb);
    }

    // Start line
    const s0 = this.sampleAt(0);
    const checkTex = canvasTexture(512, 128, (ctx, w, h) => {
      const cw = w / 10, ch = h / 2;
      for (let y = 0; y < 2; y++) for (let x = 0; x < 10; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#15161a' : '#f4f1e8';
        ctx.fillRect(x * cw, y * ch, cw, ch);
      }
    });
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_HALF * 2, 2.4).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3 })
    );
    line.position.set(s0.x, s0.y + 0.14, s0.z);
    line.rotation.y = Math.atan2(s0.tx, s0.tz);
    line.receiveShadow = true;
    this.group.add(line);

    // Boost pads (scrolling chevrons)
    this.boostTex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#ffb133'; ctx.lineWidth = 30; ctx.lineCap = 'round';
      for (const yy of [52, 140, 228]) {
        ctx.beginPath();
        ctx.moveTo(38, yy); ctx.lineTo(w / 2, yy - 44); ctx.lineTo(w - 38, yy);
        ctx.stroke();
      }
    }, { repeat: true });
    const padMat = new THREE.MeshBasicMaterial({ map: this.boostTex, transparent: true, depthWrite: false, opacity: 0.95 });
    const padGeo = new THREE.PlaneGeometry(3.6, 5.2).rotateX(-Math.PI / 2);
    // place pads on the three longest fast stretches (never inside a braking
    // zone) — found from the validated speed profile
    const findRuns = (thr) => {
      let i0 = 0; while (i0 < N && this.curveSpeed[i0] > thr) i0++;
      const runs = []; let rs = -1;
      for (let k = 0; k < N; k++) {
        const fast = this.curveSpeed[(i0 + k) % N] > thr;
        if (fast && rs < 0) rs = k;
        if (!fast && rs >= 0) { runs.push({ start: (i0 + rs) % N, len: k - rs }); rs = -1; }
      }
      if (rs >= 0) runs.push({ start: (i0 + rs) % N, len: N - rs });
      return runs.sort((a, b) => b.len - a.len);
    };
    const runs = findRuns(55);
    if (runs.length < 3) runs.push(...findRuns(45).filter((r) => !runs.some((q) => Math.abs(q.start - r.start) < 100)));
    const padSpots = runs.slice(0, 3).map((r, k) => ({
      s: ((r.start + r.len * 0.55) % N) * this.spacing, d: k % 2 ? 2.6 : -2.6,
    }));
    if (!padSpots.length) padSpots.push({ s: 0.2 * this.length, d: -2.6 });
    for (const { s, d } of padSpots) {
      const sm = this.sampleAt(s);
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(sm.x + sm.lx * d, sm.y + 0.17, sm.z + sm.lz * d);
      pad.rotation.y = Math.atan2(sm.tx, sm.tz);
      pad.renderOrder = 3;
      this.group.add(pad);
      this.boostPads.push({ s, d, mesh: pad });
    }

    // Start gantry
    const gantry = new THREE.Group();
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.85, roughness: 0.42 });
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.4, 0.7), trussMat);
      tower.position.set(side * 7.8, 3.7, 0);
      tower.castShadow = true;
      gantry.add(tower);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.55, 0.55), trussMat);
    beam.position.y = 7.5; beam.castShadow = true;
    gantry.add(beam);
    const bannerTex = canvasTexture(1024, 160, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, '#ff7a29'); g.addColorStop(0.55, '#ff3d7e'); g.addColorStop(1, '#7a3cff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = 'italic 900 74px system-ui, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('SUNSET COAST GRAND PRIX', w / 2, h / 2 + 4);
      for (let i = 0; i < 32; i++) {
        ctx.fillStyle = i % 2 ? '#141519' : '#f5f2ea';
        ctx.fillRect(i * (w / 32), 0, w / 32, 12);
        ctx.fillRect(i * (w / 32), h - 12, w / 32, 12);
      }
    });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(15.8, 1.7, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x22242a, roughness: 0.6 }));
    banner.position.y = 6.45; banner.castShadow = true;
    gantry.add(banner);
    for (const zz of [0.1, -0.1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(15.8, 1.7),
        new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.55 }));
      face.position.set(0, 6.45, zz);
      if (zz < 0) face.rotation.y = Math.PI;
      gantry.add(face);
    }
    gantry.position.set(s0.x, s0.y - 0.3, s0.z);
    gantry.rotation.y = Math.atan2(s0.tx, s0.tz);
    this.group.add(gantry);

    // 100 m / 50 m braking boards before the slowest corner complexes,
    // standing on the outside of the turn, facing oncoming traffic.
    const boardTex = (label) => canvasTexture(128, 96, (ctx, w, h) => {
      ctx.fillStyle = '#f5f2ea'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#15161a'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#15161a';
      ctx.font = '900 56px system-ui, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2 + 2);
    });
    const bTexs = [boardTex('100'), boardTex('50')];
    const bPoleGeo = new THREE.CylinderGeometry(0.06, 0.08, 1.5, 6); bPoleGeo.translate(0, 0.75, 0);
    const bPanelGeo = new THREE.PlaneGeometry(1.5, 1.1);
    const entries = [];
    for (let i = 0; i < N && entries.length < 4; i++) {
      const ip = (i - 1 + N) % N;
      if (this.curveSpeed[i] < 26 && this.curveSpeed[ip] >= 26) {
        if (entries.some((e) => Math.min(Math.abs(e - i), N - Math.abs(e - i)) < 120)) continue;
        entries.push(i);
      }
    }
    for (const i of entries) {
      const j = (i + 30) % N;
      const crossY = this.tx[i] * this.tz[j] - this.tz[i] * this.tx[j];
      const dOut = (crossY > 0 ? -1 : 1) * 7.4;
      const sEntry = i * this.spacing;
      [100, 50].forEach((dist, k) => {
        const sm = this.sampleAt(sEntry - dist);
        const x = sm.x + sm.lx * dOut, z = sm.z + sm.lz * dOut;
        const gy = this.groundY(x, z);
        const grp = new THREE.Group();
        const pole = new THREE.Mesh(bPoleGeo, trussMat); pole.castShadow = true;
        const panel = new THREE.Mesh(bPanelGeo, new THREE.MeshStandardMaterial({ map: bTexs[k], roughness: 0.6 }));
        panel.position.y = 1.6; panel.castShadow = true;
        grp.add(pole, panel);
        grp.position.set(x, gy, z);
        const back = this.sampleAt(sEntry - dist - 25);
        grp.lookAt(back.x, gy, back.z);
        this.group.add(grp);
      });
    }
  }

  // ---- instanced props ------------------------------------------------------
  scatterAlongTrack(rng, count, dMin, dMax, accept) {
    const out = [];
    let guard = count * 30;
    while (out.length < count && guard-- > 0) {
      const i = Math.floor(rng() * this.N);
      const side = rng() < 0.5 ? -1 : 1;
      const d = dMin + rng() * (dMax - dMin);
      const x = this.px[i] + this.lx[i] * side * d;
      const z = this.pz[i] + this.lz[i] * side * d;
      if (this.distToTrack(x, z).d < dMin - 1.5) continue;
      if (accept && !accept(x, z, this.heightAt(x, z))) continue;
      out.push([x, z]);
    }
    return out;
  }

  scatterWorld(rng, count, accept) {
    const out = [];
    let guard = count * 40;
    while (out.length < count && guard-- > 0) {
      const a = rng() * TAU, r = Math.sqrt(rng()) * 800;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = this.heightAt(x, z);
      if (!accept(x, z, h)) continue;
      if (this.distToTrack(x, z).d < 13) continue;
      out.push([x, z]);
    }
    return out;
  }

  buildProps() {
    const rng = mulberry32(20263);
    const dummy = new THREE.Object3D();
    const noiseTex = dataTexture(makeNoiseTexture(256, 31), 256);
    this.noiseTex = noiseTex;

    // --- palms (instanced trunk + instanced frond crowns, leaf translucency)
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.27, 7.5, 6, 5);
    trunkGeo.translate(0, 3.75, 0);
    {
      const p = trunkGeo.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        p.setX(i, p.getX(i) + Math.pow(y / 7.5, 2) * 1.1);
      }
      trunkGeo.computeVertexNormals();
    }
    const frondTex = canvasTexture(256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#2f7d33'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(4, h / 2); ctx.lineTo(w - 4, h / 2); ctx.stroke();
      for (let i = 0; i < 26; i++) {
        const x = 16 + (i / 26) * (w - 40);
        const len = 20 + 34 * Math.sin((i / 26) * Math.PI);
        ctx.strokeStyle = i % 2 ? '#3f9c41' : '#57b84e'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + 14, h / 2 - len); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + 14, h / 2 + len); ctx.stroke();
      }
    });
    const crownParts = [];
    for (let k = 0; k < 6; k++) {
      const f = new THREE.PlaneGeometry(3.6, 1.15, 4, 1);
      f.translate(1.7, 0, 0); f.rotateZ(-0.55); f.rotateY((k / 6) * TAU + 0.4);
      crownParts.push(f);
    }
    const crownGeo = mergeGeometries(crownParts);
    const crownMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.3 });
    this.patchLeaves(crownMat, 0x9fe870, 0.55);
    const palmSpots = [
      ...this.scatterAlongTrack(rng, 130, 12, 40, (x, z, h) => h > 0.5 && h < 26),
      ...this.scatterWorld(rng, 110, (x, z, h) => h > 0.8 && h < 15),
    ];
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a6a4f, roughness: 0.95 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, palmSpots.length);
    palmSpots.forEach(([x, z], i) => {
      const s = 0.8 + rng() * 0.55;
      dummy.position.set(x, this.groundY(x, z) - 0.15, z);
      dummy.rotation.set((rng() - 0.5) * 0.12, rng() * TAU, (rng() - 0.5) * 0.12);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      // crown offset follows the bent trunk tip (approx: +x local 1.1*s, y 7.5*s)
      const tip = new THREE.Vector3(1.1 * s, 7.45 * s, 0).applyEuler(dummy.rotation).add(dummy.position);
      dummy.position.copy(tip);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    });
    trunks.castShadow = crowns.castShadow = true;
    this.group.add(trunks, crowns);

    // --- pines (instanced merged cones) on the mountain slopes
    const pineParts = [];
    const cone1 = new THREE.ConeGeometry(1.55, 3.4, 7); cone1.translate(0, 3.1, 0); pineParts.push(cone1);
    const cone2 = new THREE.ConeGeometry(1.18, 2.7, 7); cone2.translate(0, 4.8, 0); pineParts.push(cone2);
    const cone3 = new THREE.ConeGeometry(0.78, 2.1, 7); cone3.translate(0, 6.3, 0); pineParts.push(cone3);
    const pineTrunk = new THREE.CylinderGeometry(0.13, 0.2, 1.8, 6); pineTrunk.translate(0, 0.9, 0); pineParts.push(pineTrunk);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x2e6b34, roughness: 0.95, flatShading: true, envMapIntensity: 0.25 });
    this.patchLeaves(pineMat, 0x7fd95e, 0.3);
    const pineSpots = this.scatterWorld(rng, 320, (x, z, h) => h > 20 && h < 130);
    const pines = new THREE.InstancedMesh(mergeGeometries(pineParts), pineMat, pineSpots.length);
    pineSpots.forEach(([x, z], i) => {
      dummy.position.set(x, this.groundY(x, z) - 0.2, z);
      dummy.rotation.set(0, rng() * TAU, 0);
      dummy.scale.setScalar(0.9 + rng() * 1.3);
      dummy.updateMatrix();
      pines.setMatrixAt(i, dummy.matrix);
    });
    pines.castShadow = true;
    this.group.add(pines);

    // --- rocks (instanced, parallax-occlusion-mapped material)
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    {
      const p = rockGeo.getAttribute('position');
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.set(p.getX(i), p.getY(i), p.getZ(i));
        const n = 0.72 + 0.5 * fbm(v.x * 1.6 + 5, v.y * 1.6 - v.z, 3);
        v.multiplyScalar(n);
        p.setXYZ(i, v.x, v.y * 0.78, v.z);
      }
      rockGeo.computeVertexNormals();
    }
    const rockTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rnd2 = mulberry32(77);
      ctx.fillStyle = '#8d8178'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const v = 105 + Math.floor(rnd2() * 90);
        ctx.fillStyle = `rgba(${v},${v - 8},${v - 22},0.55)`;
        ctx.fillRect(rnd2() * w, rnd2() * h, 2 + rnd2() * 7, 2 + rnd2() * 5);
      }
      ctx.strokeStyle = 'rgba(70,60,52,0.6)';
      for (let i = 0; i < 26; i++) {
        ctx.beginPath();
        let x = rnd2() * w, y = rnd2() * h;
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (rnd2() - 0.5) * 46; y += (rnd2() - 0.5) * 46; ctx.lineTo(x, y); }
        ctx.stroke();
      }
    }, { repeat: true });
    const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xb8aa9c, roughness: 0.96, envMapIntensity: 0.2 });
    this.patchPOM(rockMat, noiseTex, 0.09);
    const rockSpots = [
      ...this.scatterAlongTrack(rng, 110, 10.5, 34, (x, z, h) => h > 4),
      ...this.scatterWorld(rng, 90, (x, z, h) => h > 1 && h < 90),
    ];
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
    rockSpots.forEach(([x, z], i) => {
      dummy.position.set(x, this.groundY(x, z) + 0.1, z);
      dummy.rotation.set(rng() * 0.4, rng() * TAU, rng() * 0.4);
      dummy.scale.set(0.8 + rng() * 2.6, 0.6 + rng() * 1.5, 0.8 + rng() * 2.6);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    });
    rocks.castShadow = rocks.receiveShadow = true;
    this.group.add(rocks);

    // --- tire stacks at corners (instanced, per-instance paint)
    const tireGeo = new THREE.TorusGeometry(0.52, 0.21, 8, 16);
    tireGeo.rotateX(Math.PI / 2);
    const tireSpots = [];
    for (let i = 0; i < this.N; i += 9) {
      if (this.curveSpeed[i] < 34 && rng() < 0.75) {
        const side = rng() < 0.62 ? 1 : -1; // mostly outside of the turn (left side here)
        const d = side * (8.7 + rng() * 1.2);
        tireSpots.push([this.px[i] + this.lx[i] * d, this.pz[i] + this.lz[i] * d, i]);
      }
    }
    const tireMat = new THREE.MeshStandardMaterial({ roughness: 0.85, envMapIntensity: 0.3 });
    const tires = new THREE.InstancedMesh(tireGeo, tireMat, tireSpots.length * 3);
    const tireColors = [new THREE.Color(0xd63a2e), new THREE.Color(0xf2ede2), new THREE.Color(0x1f7fd0), new THREE.Color(0x22242a)];
    let ti = 0;
    tireSpots.forEach(([x, z], k) => {
      const gy = this.groundY(x, z);
      const baseCol = tireColors[k % tireColors.length];
      for (let lvl = 0; lvl < 3; lvl++) {
        dummy.position.set(x, gy + 0.24 + lvl * 0.46, z);
        dummy.rotation.set(0, rng() * TAU, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        tires.setMatrixAt(ti, dummy.matrix);
        tires.setColorAt(ti, lvl === 1 ? tireColors[(k + 1) % 4] : baseCol);
        ti++;
      }
    });
    tires.castShadow = true;
    this.group.add(tires);

    // --- traffic cones near the hairpin apexes
    const coneTex = canvasTexture(64, 128, (ctx, w, h) => {
      ctx.fillStyle = '#f26419'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f5f2ea'; ctx.fillRect(0, h * 0.38, w, h * 0.22);
    });
    const coneGeo = new THREE.ConeGeometry(0.3, 0.74, 10);
    coneGeo.translate(0, 0.37, 0);
    const coneMat = new THREE.MeshStandardMaterial({ map: coneTex, roughness: 0.7 });
    const coneSpots = [];
    for (let i = 0; i < this.N; i += 5) {
      if (this.curveSpeed[i] < 30 && rng() < 0.55) {
        const side = rng() < 0.5 ? -1 : 1;
        const d = side * 6.9;
        coneSpots.push([this.px[i] + this.lx[i] * d, this.pz[i] + this.lz[i] * d]);
      }
    }
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, Math.max(coneSpots.length, 1));
    coneSpots.forEach(([x, z], i) => {
      dummy.position.set(x, this.groundY(x, z), z);
      dummy.rotation.set((rng() - 0.5) * 0.15, rng() * TAU, (rng() - 0.5) * 0.15);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);
    });
    cones.count = coneSpots.length;
    cones.castShadow = true;
    this.group.add(cones);

    // --- billboards with retro ads
    const ads = [
      ['TURBO COLA', '#ff3d5e', '#ffb133', 'FIZZ HARDER!'],
      ['VOLTA TIRES', '#123a8f', '#37c8ff', 'GRIP THE SKY'],
      ['CLEARCOAT', '#0d8a6a', '#b8ffd9', 'SHOWROOM SHINE'],
      ['APEX OILS', '#3a2a7a', '#ff9a3c', 'RUN HOT. RUN LONG.'],
      ['SUNSET GP', '#c22e7a', '#ffd23c', '3 LAPS • BEACH SIDE'],
      ['NITROX', '#8f1d1d', '#ffc46b', '100% BOOST'],
      ['PALM MOTEL', '#0f7a8a', '#aef2ff', 'STAY LUXURY'],
    ];
    const adTexs = ads.map(([title, c1, c2, sub]) => canvasTexture(512, 192, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, c1); g.addColorStop(1, c2);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.arc(w * 0.82, h * 0.18, 70, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'italic 900 62px system-ui, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, w / 2, h * 0.52);
      ctx.font = '700 30px system-ui, Arial, sans-serif';
      ctx.fillText(sub, w / 2, h * 0.78);
    }));
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 4.4, 8); poleGeo.translate(0, 2.2, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.7, roughness: 0.5 });
    const panelGeo = new THREE.BoxGeometry(6.4, 2.3, 0.22); panelGeo.translate(0, 5.1, 0);
    let boardIdx = 0;
    for (let i = 60; i < this.N && boardIdx < 14; i += 210) {
      const side = boardIdx % 2 ? -1 : 1;
      const d = side * (13.5 + rng() * 3);
      const x = this.px[i] + this.lx[i] * d, z = this.pz[i] + this.lz[i] * d;
      const gy = this.groundY(x, z);
      const grp = new THREE.Group();
      const pole = new THREE.Mesh(poleGeo, poleMat); pole.castShadow = true;
      grp.add(pole);
      const tex = adTexs[boardIdx % adTexs.length];
      const panel = new THREE.Mesh(panelGeo, new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6 }));
      panel.castShadow = true;
      grp.add(panel);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.15),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, envMapIntensity: 0.5 }));
      face.position.set(0, 5.1, 0.13);
      grp.add(face);
      const face2 = face.clone();
      face2.position.z = -0.13; face2.rotation.y = Math.PI;
      grp.add(face2);
      grp.position.set(x, gy, z);
      // face the track (panel front toward road centre)
      const tp = this.sampleAt(i * this.spacing);
      grp.lookAt(tp.x, gy, tp.z);
      this.group.add(grp);
      boardIdx++;
    }

    // --- flags (instanced poles + wave-shader instanced flags)
    const flagSpots = [];
    for (let i = 20; i < this.N && flagSpots.length < 26; i += 260) {
      const side = (flagSpots.length % 2) ? -1 : 1;
      const d = side * 9.6;
      flagSpots.push([this.px[i] + this.lx[i] * d, this.pz[i] + this.lz[i] * d, Math.atan2(this.tx[i], this.tz[i])]);
    }
    const poleI = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.05, 0.07, 5.6, 6).translate(0, 2.8, 0),
      new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.85, roughness: 0.35 }),
      flagSpots.length);
    const flagGeo = new THREE.PlaneGeometry(1.8, 0.95, 10, 2);
    flagGeo.translate(0.95, 0, 0);
    const flagMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      side: THREE.DoubleSide,
      vertexShader: `
        #include <common>
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vC;
        varying float vShade;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING_COLOR
            vC = instanceColor;
          #else
            vC = vec3(1.0, 0.45, 0.15);
          #endif
          vec3 transformed = position;
          vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float ph = ip.x * 1.71 + ip.z * 2.33;
          float w1 = sin(uv.x * 6.0 - uTime * 6.5 + ph) * 0.17 * uv.x;
          float w2 = sin(uv.x * 11.0 - uTime * 10.0 + ph * 1.7) * 0.06 * uv.x;
          transformed.z += w1 + w2;
          transformed.y -= uv.x * uv.x * 0.22;
          vShade = 0.72 + 0.28 * cos(uv.x * 6.0 - uTime * 6.5 + ph);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vC;
        varying float vShade;
        void main() {
          vec3 col = vC * vShade;
          col *= 0.9 + 0.1 * sin(vUv.y * 20.0);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.flagUniforms = flagMat.uniforms;
    const flags = new THREE.InstancedMesh(flagGeo, flagMat, flagSpots.length);
    const flagCols = [0xff5533, 0xffc21c, 0x22b8ff, 0x3ee06f, 0xff3d8a, 0x8a5cff].map((c) => new THREE.Color(c));
    flagSpots.forEach(([x, z, yaw], i) => {
      const gy = this.groundY(x, z);
      dummy.position.set(x, gy, z); dummy.rotation.set(0, yaw, 0); dummy.scale.setScalar(1);
      dummy.updateMatrix(); poleI.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, gy + 5.05, z);
      dummy.rotation.set(0, yaw + (rng() - 0.5) * 0.9, 0);
      dummy.updateMatrix(); flags.setMatrixAt(i, dummy.matrix);
      flags.setColorAt(i, flagCols[i % flagCols.length]);
    });
    poleI.castShadow = true;
    this.group.add(poleI, flags);

    // --- village houses (instanced walls + hip roofs, pastel instance colours)
    const wallTex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#e8e0d0'; ctx.fillRect(0, 0, w, h);
      const rnd2 = mulberry32(55);
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = `rgba(160,145,120,${0.05 + rnd2() * 0.08})`;
        ctx.fillRect(rnd2() * w, rnd2() * h, 3, 3);
      }
      ctx.fillStyle = '#2c3e50';
      for (const [wx, wy] of [[28, 60], [140, 60], [84, 150]]) ctx.fillRect(wx, wy, 52, 62);
      ctx.fillStyle = '#ffca6a';
      for (const [wx, wy] of [[40, 74], [152, 74]]) ctx.fillRect(wx, wy, 26, 30);
    });
    const wallGeo = new THREE.BoxGeometry(5.4, 3.1, 4.6); wallGeo.translate(0, 1.55, 0);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9, envMapIntensity: 0.25 });
    const roofGeo = new THREE.ConeGeometry(4.1, 2.0, 4); roofGeo.translate(0, 1.0, 0); roofGeo.rotateY(Math.PI / 4);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xb3543e, roughness: 0.85, flatShading: true });
    const houseSpots = [];
    for (const [cx, cz, rad] of [[560, 300, 90], [-150, 565, 80], [60, 600, 70]]) {
      let guard = 400;
      while (houseSpots.filter((s) => Math.hypot(s[0] - cx, s[1] - cz) < rad).length < 13 && guard-- > 0) {
        const a = rng() * TAU, r = Math.sqrt(rng()) * rad;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const h = this.heightAt(x, z);
        if (h < 1.2 || h > 30) continue;
        if (this.distToTrack(x, z).d < 16) continue;
        houseSpots.push([x, z]);
      }
    }
    const walls = new THREE.InstancedMesh(wallGeo, wallMat, houseSpots.length);
    const roofs = new THREE.InstancedMesh(roofGeo, roofMat, houseSpots.length);
    const pastels = [0xffffff, 0xffd9c2, 0xc2e4ff, 0xffe9a8, 0xd8ffd0, 0xffc2dd, 0xd0ccff].map((c) => new THREE.Color(c));
    houseSpots.forEach(([x, z], i) => {
      const gy = this.heightAt(x, z);
      const s = 0.85 + rng() * 0.7, yaw = rng() * TAU;
      dummy.position.set(x, gy - 0.1, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(s, s, s);
      dummy.updateMatrix(); walls.setMatrixAt(i, dummy.matrix);
      walls.setColorAt(i, pastels[i % pastels.length]);
      dummy.position.set(x, gy - 0.1 + 3.05 * s, z);
      dummy.scale.set(s * 1.02, s, s * 0.92);
      dummy.updateMatrix(); roofs.setMatrixAt(i, dummy.matrix);
    });
    walls.castShadow = roofs.castShadow = true;
    walls.receiveShadow = true;
    this.group.add(walls, roofs);

    // --- beach umbrellas
    const umbParts = [];
    const umbCone = new THREE.ConeGeometry(1.5, 0.55, 8); umbCone.translate(0, 2.25, 0); umbParts.push(umbCone);
    const umbPole = new THREE.CylinderGeometry(0.035, 0.035, 2.3, 6); umbPole.translate(0, 1.1, 0); umbParts.push(umbPole);
    const umbMat = new THREE.MeshStandardMaterial({ roughness: 0.6, envMapIntensity: 0.4 });
    const umbSpots = this.scatterWorld(rng, 70, (x, z, h) => h > 0.4 && h < 3.2 && z > 120);
    const umbs = new THREE.InstancedMesh(mergeGeometries(umbParts), umbMat, Math.max(umbSpots.length, 1));
    const umbCols = [0xff5533, 0xffc21c, 0x22b8ff, 0xff3d8a, 0x3ee06f].map((c) => new THREE.Color(c));
    umbSpots.forEach(([x, z], i) => {
      dummy.position.set(x, this.heightAt(x, z), z);
      dummy.rotation.set((rng() - 0.5) * 0.3, rng() * TAU, (rng() - 0.5) * 0.3);
      dummy.scale.setScalar(0.9 + rng() * 0.4);
      dummy.updateMatrix();
      umbs.setMatrixAt(i, dummy.matrix);
      umbs.setColorAt(i, umbCols[i % umbCols.length]);
    });
    umbs.count = umbSpots.length;
    this.group.add(umbs);

    // --- streetlights along the circuit
    const lampParts = [];
    const lampPole = new THREE.CylinderGeometry(0.09, 0.14, 6, 7); lampPole.translate(0, 3, 0); lampParts.push(lampPole);
    const lampArm = new THREE.BoxGeometry(2.0, 0.12, 0.14); lampArm.translate(0.95, 5.95, 0); lampParts.push(lampArm);
    const lampHead = new THREE.BoxGeometry(0.55, 0.15, 0.26); lampHead.translate(1.85, 5.88, 0); lampParts.push(lampHead);
    const lampGeo = mergeGeometries(lampParts);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x707882, metalness: 0.75, roughness: 0.45 });
    const lampSpots = [];
    for (let i = 30; i < this.N; i += 46) {
      const side = (lampSpots.length % 2) ? -1 : 1;
      lampSpots.push([i, side]);
    }
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampSpots.length);
    lampSpots.forEach(([i, side], k) => {
      const d = side * 7.7;
      const x = this.px[i] + this.lx[i] * d, z = this.pz[i] + this.lz[i] * d;
      dummy.position.set(x, this.groundY(x, z), z);
      // arm (+x local) points toward road centre
      dummy.rotation.set(0, Math.atan2(-this.lx[i] * side, -this.lz[i] * side) - Math.PI / 2, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lamps.setMatrixAt(k, dummy.matrix);
    });
    lamps.castShadow = true;
    this.group.add(lamps);

    // --- grandstands: start straight + infield "stadium" straight
    const buildStand = (sAt) => {
      const crowdTex = canvasTexture(512, 128, (ctx, w, h) => {
        const rnd2 = mulberry32(8);
        ctx.fillStyle = '#3a3f4a'; ctx.fillRect(0, 0, w, h);
        const cols = ['#ff5a4e', '#ffc21c', '#4ec3ff', '#7ee06f', '#ff7ac2', '#f5f2ea', '#9a7aff'];
        for (let i = 0; i < 2600; i++) {
          ctx.fillStyle = cols[Math.floor(rnd2() * cols.length)];
          ctx.fillRect(rnd2() * w, rnd2() * h, 3.4, 4.6);
        }
      });
      const stand = new THREE.Group();
      const structMat = new THREE.MeshStandardMaterial({ color: 0x8f979f, metalness: 0.6, roughness: 0.5 });
      for (let lvl = 0; lvl < 3; lvl++) {
        const stepBox = new THREE.Mesh(new THREE.BoxGeometry(26, 1.1, 2.2), structMat);
        stepBox.position.set(0, 0.8 + lvl * 1.25, -lvl * 1.9);
        stepBox.castShadow = true;
        stand.add(stepBox);
        const crowd = new THREE.Mesh(new THREE.PlaneGeometry(25.4, 1.05),
          new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.9 }));
        crowd.position.set(0, 1.35 + lvl * 1.25, -lvl * 1.9 + 1.12);
        stand.add(crowd);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(27, 0.18, 7.5),
        new THREE.MeshStandardMaterial({ color: 0xd63a2e, roughness: 0.55 }));
      roof.position.set(0, 5.6, -1.8); roof.rotation.x = 0.16; roof.castShadow = true;
      stand.add(roof);
      const sm = this.sampleAt(sAt);
      const gx = sm.x - sm.lx * 17, gz = sm.z - sm.lz * 17;
      stand.position.set(gx, this.groundY(gx, gz), gz);
      stand.rotation.y = Math.atan2(sm.tx, sm.tz) - Math.PI / 2;
      this.group.add(stand);
    };
    buildStand(26);
    let bestI = 0, bestD = 1e12;
    for (let i = 0; i < this.N; i += 4) {
      const dx = this.px[i] - 190, dz = this.pz[i] - 35;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; bestI = i; }
    }
    buildStand(bestI * this.spacing);
  }

  // ---- ocean (vertex swells + fragment ripple normals + sun glints) ----------
  buildOcean() {
    const geo = new THREE.PlaneGeometry(5600, 5600, 120, 120);
    geo.rotateX(-Math.PI / 2);
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uCamPos: { value: new THREE.Vector3() },
      uNoise: { value: this.noiseTex },
      uFogColor: { value: new THREE.Color(0xf5ddb2) },
      uFogDensity: { value: 0.00042 },
    };
    this.oceanUniforms = uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorld;
        varying float vH;
        float waveH(vec2 p, float t) {
          float fade = 0.25 + 0.75 * smoothstep(720.0, 1250.0, length(p));
          float h = 0.0;
          h += sin(p.x * 0.021 + t * 0.9) * 0.32;
          h += sin(p.y * 0.017 - t * 0.7 + p.x * 0.006) * 0.26;
          h += sin((p.x + p.y) * 0.045 + t * 1.7) * 0.10;
          return h * fade;
        }
        void main() {
          vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
          float h = waveH(wp.xz, uTime);
          wp.y += h;
          vH = h;
          vWorld = wp;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uCamPos;
        uniform sampler2D uNoise;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorld;
        varying float vH;
        float nH(vec2 uv) { return texture2D(uNoise, uv).r * 0.65 + texture2D(uNoise, uv * 3.7 + 0.31).g * 0.35; }
        void main() {
          vec2 uv1 = vWorld.xz * 0.006 + vec2(uTime * 0.008, uTime * 0.004);
          vec2 uv2 = vWorld.xz * 0.021 - vec2(uTime * 0.011, uTime * 0.007);
          float e = 0.35;
          float hC = nH(uv1) * 0.7 + nH(uv2) * 0.3;
          float hX = nH(uv1 + vec2(e, 0.0)) * 0.7 + nH(uv2 + vec2(e, 0.0)) * 0.3;
          float hZ = nH(uv1 + vec2(0.0, e)) * 0.7 + nH(uv2 + vec2(0.0, e)) * 0.3;
          vec3 n = normalize(vec3(-(hX - hC) * 2.4, 1.0, -(hZ - hC) * 2.4));
          vec3 V = normalize(uCamPos - vWorld);
          float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0) * 0.72 + 0.10;
          vec3 deep = vec3(0.015, 0.30, 0.48);
          vec3 shallow = vec3(0.05, 0.62, 0.70);
          float r = length(vWorld.xz * vec2(0.85, 1.0));
          vec3 col = mix(shallow, deep, clamp(0.25 + vH * 0.5 + smoothstep(760.0, 1500.0, r) * 0.5, 0.0, 1.0));
          vec3 R = reflect(-V, n);
          vec3 skyRef = mix(vec3(0.98, 0.86, 0.64), vec3(0.22, 0.48, 0.92), clamp(R.y * 1.6, 0.0, 1.0));
          col = mix(col, skyRef, fres);
          float spec = pow(max(dot(R, uSunDir), 0.0), 260.0) * 3.2 + pow(max(dot(R, uSunDir), 0.0), 28.0) * 0.30;
          col += vec3(1.0, 0.88, 0.62) * spec;
          float foamEdge = 0.5 + 0.5 * sin(r * 0.32 - uTime * 1.4 + nH(vWorld.xz * 0.01) * 6.0);
          float foam = smoothstep(880.0, 790.0, r) * smoothstep(660.0, 780.0, r) * foamEdge;
          col = mix(col, vec3(0.97, 0.98, 0.96), foam * 0.55);
          float dist = length(uCamPos - vWorld);
          float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFogColor, clamp(f, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -0.35;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  // ---- distant mountain ring: adaptively tessellated + displaced -------------
  buildMountains() {
    const radii = [990, 1130, 1340, 1630, 2060, 2620];
    const SEG = 150;
    const pos = [], col = [], idx = [];
    const cLow = [0.45, 0.55, 0.62], cMid = [0.38, 0.48, 0.58], cSnow = [0.92, 0.95, 1.0];
    radii.forEach((r, ri) => {
      const grow = (ri / (radii.length - 1));
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        const peak = ridged(ca * 2.6 + 9, sa * 2.6 - 4, 4);
        const h = -6 + Math.pow(peak, 1.6) * (150 + grow * 210) + grow * 26;
        pos.push(ca * r, h, sa * r);
        const t = clamp01(h / 260);
        const c = t < 0.5
          ? [lerp(cLow[0], cMid[0], t * 2), lerp(cLow[1], cMid[1], t * 2), lerp(cLow[2], cMid[2], t * 2)]
          : [lerp(cMid[0], cSnow[0], (t - 0.5) * 2), lerp(cMid[1], cSnow[1], (t - 0.5) * 2), lerp(cMid[2], cSnow[2], (t - 0.5) * 2)];
        col.push(...c);
      }
    });
    for (let ri = 0; ri < radii.length - 1; ri++) {
      for (let i = 0; i < SEG; i++) {
        const a = ri * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals(); // note: displacement applied post-normal in shader
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, envMapIntensity: 0.15 });
    this.patchDisplace(mat, this.noiseTex, 0.0016, 42);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  // ---- volumetric-feel light shafts over the mountain pass -------------------
  buildShafts() {
    const geo = new THREE.PlaneGeometry(2.8, 30);
    const mat = new THREE.MeshBasicMaterial({
      map: shaftTexture(), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const rng = mulberry32(515);
    const spots = [];
    for (let i = 0; i < this.N && spots.length < 44; i += 55) {
      const s = this.sampleAt(i * this.spacing);
      if (s.y < 40) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const d = side * (10 + rng() * 7);
      spots.push([s.x + s.lx * d, s.z + s.lz * d, s.y]);
    }
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(spots.length, 1));
    const dummy = new THREE.Object3D();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN_DIR.clone().negate());
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(SUN_DIR.x, SUN_DIR.z) + Math.PI / 2);
    q.multiply(qYaw);
    spots.forEach(([x, z, y], i) => {
      dummy.position.set(x, y + 13, z);
      dummy.quaternion.copy(q);
      dummy.scale.set(0.8 + rng(), 0.8 + rng() * 0.7, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.renderOrder = 6;
    inst.frustumCulled = false;
    this.group.add(inst);
  }

  // ---- build sequence ---------------------------------------------------------
  async build(progress) {
    this.buildSamples();
    progress?.(0.08, 'Shaping circuit…');
    await nextFrame();
    this.buildHeightfield();
    progress?.(0.30, 'Eroding island terrain…');
    await nextFrame();
    this.buildTerrain();
    progress?.(0.45, 'Planting island…');
    await nextFrame();
    this.buildRoad();
    progress?.(0.62, 'Raising grandstands…');
    await nextFrame();
    this.buildProps();
    progress?.(0.80, 'Filling the ocean…');
    await nextFrame();
    this.buildOcean();
    this.buildMountains();
    this.buildShafts();
    progress?.(0.92, 'World ready');
    await nextFrame();
  }

  update(elapsed, camera) {
    if (this.boostTex) this.boostTex.offset.y = -(elapsed * 1.35) % 1;
    if (this.flagUniforms) this.flagUniforms.uTime.value = elapsed;
    if (this.oceanUniforms) {
      this.oceanUniforms.uTime.value = elapsed;
      if (camera) this.oceanUniforms.uCamPos.value.copy(camera.position);
    }
    if (camera) {
      const v = new THREE.Vector3();
      for (const m of this.leafMats) {
        const sh = m.userData.shader;
        if (sh) {
          v.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
          sh.uniforms.uSunView.value.copy(v);
        }
      }
    }
  }
}
