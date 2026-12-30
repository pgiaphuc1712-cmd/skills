// Procedural highway world — no hand-authored map data.
//  * Closed-loop centreline from a star-shaped radial function (never self-
//    intersects), arc-length sampled, with gentle hills in elevation.
//  * DISPLACED terrain: ridged + fbm heightfield with a domain warp (erosion-
//    style ridges), flattened smoothly onto the road so cliffs rise beside it.
//  * Road ribbon with a procedurally drawn asphalt + lane-marking texture,
//    instanced guardrail posts + rail strips, instanced sodium street lamps
//    with glow points, and instanced neon sign boards.
import * as THREE from 'three';
import { fbm, ridged, clamp01, canvasTexture, softSpriteTexture, mulberry32 } from './util.js';

export const LANE_W = 3.7;          // lane width (m)
export const LANES = 4;
export const ROAD_HALF = (LANES * LANE_W) / 2 + 2.2;   // asphalt + shoulders
export const RAIL_OFF = ROAD_HALF + 0.9;   // guardrail lateral offset
const SAMPLES = 8000;

// Closed loop, star-shaped about the origin.
function radial(th) {
  return 1 + 0.13 * Math.sin(3 * th + 0.7) + 0.07 * Math.sin(5 * th + 2.1) + 0.035 * Math.sin(9 * th + 1.3);
}
function centrePoint(th) {
  const r = radial(th);
  return [1900 * r * Math.cos(th), 1250 * r * Math.sin(th)];
}
function roadY(s, L) {
  const u = s / L;
  return 4 + 5 * Math.sin(u * Math.PI * 2 * 7) * 0.6 + 6 * Math.sin(u * Math.PI * 2 * 3 + 1.0);
}

export class Highway {
  constructor(seed = 11) {
    this.seed = seed;
    const N = SAMPLES;
    const xs = new Float32Array(N + 1), zs = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const [x, z] = centrePoint((i / N) * Math.PI * 2);
      xs[i] = x; zs[i] = z;
    }
    const ss = new Float32Array(N + 1);
    for (let i = 1; i <= N; i++) ss[i] = ss[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    this.L = ss[N];
    this.N = N; this.xs = xs; this.zs = zs; this.ss = ss;
    this.ys = new Float32Array(N + 1);
    this.hd = new Float32Array(N + 1);   // heading of the tangent (atan2(tx, tz))
    for (let i = 0; i <= N; i++) {
      this.ys[i] = roadY(ss[i], this.L);
      const j0 = Math.max(0, i - 1), j1 = Math.min(N, i + 1);
      this.hd[i] = Math.atan2(xs[j1] - xs[j0], zs[j1] - zs[j0]);
    }
    this._hint = 0;
    this._out = { s: 0, x: 0, z: 0, y: 0, hd: 0, lat: 0, idx: 0 };
  }

  // position at arc length s (metres), wrapping around the loop
  at(s, out = {}) {
    const L = this.L;
    s = ((s % L) + L) % L;
    let lo = 0, hi = this.N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.ss[m] <= s) lo = m; else hi = m; }
    const f = (s - this.ss[lo]) / Math.max(1e-6, this.ss[hi] - this.ss[lo]);
    out.x = this.xs[lo] + (this.xs[hi] - this.xs[lo]) * f;
    out.z = this.zs[lo] + (this.zs[hi] - this.zs[lo]) * f;
    out.y = this.ys[lo] + (this.ys[hi] - this.ys[lo]) * f;
    out.hd = this.hd[lo];
    out.s = s;
    return out;
  }

  // project a world point onto the centreline: arc length + signed lateral offset
  // (positive = left of travel). Uses a hint window for speed.
  project(x, z, hint = this._hint) {
    const N = this.N, xs = this.xs, zs = this.zs;
    let best = Infinity, bi = 0;
    const scan = (a, b) => {
      for (let i = a; i < b; i++) {
        const j = ((i % N) + N) % N;
        const dx = xs[j] - x, dz = zs[j] - z, d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = j; }
      }
    };
    const h = ((hint % N) + N) % N;
    scan(h - 400, h + 400);
    if (best > 900 * 900) scan(0, N);
    this._hint = bi;
    const o = this._out;
    const hd = this.hd[bi];
    // left normal of the tangent: (-tz, tx) with tangent (sin hd, cos hd)
    const nx = -Math.cos(hd), nz = Math.sin(hd);
    const lat = (x - xs[bi]) * nx + (z - zs[bi]) * nz;
    this.at(this.ss[bi], o);
    o.lat = lat; o.idx = bi;
    return o;
  }

  // ---- geometry builders ----------------------------------------------------
  // terrain: displaced grid; height = ridged/fbm mountains flattened to the road
  buildTerrain(size = 9000, cells = 300) {
    const seedOff = this.seed * 13.7;
    const geo = new THREE.PlaneGeometry(size, size, cells, cells);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
    // subsampled centreline for a cheap nearest-road query
    const step = 8, px = [], pz = [], py = [];
    for (let i = 0; i < this.N; i += step) { px.push(this.xs[i]); pz.push(this.zs[i]); py.push(this.ys[i]); }
    const P = px.length;
    const c = new THREE.Color();
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), z = pos.getZ(v);
      // nearest road sample (brute force over subsample, once at build time)
      let bd = Infinity, by = 0;
      for (let k = 0; k < P; k++) {
        const dx = px[k] - x, dz = pz[k] - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; by = py[k]; }
      }
      const dist = Math.sqrt(bd);
      // domain-warped erosion-style mountains
      const wx = x + fbm(x / 700 + seedOff, z / 700, 3, 3) * 260;
      const wz = z + fbm(x / 700, z / 700 + seedOff, 3, 4) * 260;
      const ridge = ridged(wx / 1100, wz / 1100, 5, 2);
      const hills = fbm(wx / 260, wz / 260, 4, 5);
      const raw = 18 + ridge * 170 + hills * 22;
      const m = clamp01((dist - 22) / 70);         // flatten zone next to the road
      const shoulder = clamp01((dist - 120) / 500); // mountains rise away from the road
      let h = by + (raw * (0.18 + 0.82 * shoulder)) * m;
      h = Math.max(h, by - 2.5 + 0.0);
      pos.setY(v, h);
      // vertex colour: dry dirt near road, grey rock on steep high ground, dark grass low
      const slope = clamp01((h - by) / 80);
      const rock = clamp01((ridge - 0.45) * 2.4 + slope * 0.4);
      c.setRGB(0.36, 0.30, 0.24).lerp(new THREE.Color(0.22, 0.2, 0.18), rock);
      if (dist < 40) c.lerp(new THREE.Color(0.42, 0.36, 0.27), 0.7);
      col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  buildRoad() {
    const N = this.N, half = ROAD_HALF, step = 2;
    const verts = [], uvs = [], idx = [];
    let rowCount = 0;
    for (let i = 0; i <= N; i += step) {
      const hd = this.hd[i];
      const nx = -Math.cos(hd), nz = Math.sin(hd);
      const x = this.xs[i], z = this.zs[i], y = this.ys[i] + 0.03;
      const s = this.ss[i];
      for (const side of [1, -1]) {
        verts.push(x + nx * half * side, y, z + nz * half * side);
        uvs.push(side > 0 ? 1 : 0, s / 14);   // u = lateral, v = along road
      }
      if (rowCount > 0) {
        const a = (rowCount - 1) * 2, b = rowCount * 2;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      rowCount++;
    }
    // close the loop with the first row's seam (uv continuity via wrap)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // asphalt + lane markings, repeating every 14 m along the road
  static roadTexture(seed = 5) {
    const rnd = mulberry32(seed);
    return canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#1b1d21'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const v = 20 + rnd() * 30 | 0;
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.25 + rnd() * 0.4})`;
        ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
      }
      // patches / oil stains / cracks
      for (let i = 0; i < 40; i++) {
        const g = ctx.createRadialGradient(rnd() * w, rnd() * h, 1, 0, 0, 1);
        ctx.fillStyle = `rgba(8,8,10,${0.15 + rnd() * 0.2})`;
        ctx.beginPath(); ctx.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 26, 4 + rnd() * 14, rnd() * 3, 0, 6.3); ctx.fill();
      }
      const pxPerM = w / (ROAD_HALF * 2);                  // lateral scale
      const X = (m) => (m + ROAD_HALF) * pxPerM;
      // solid edge lines (at +/-7.4 m) and dashed lane dividers (+/-3.7 m, 0)
      ctx.fillStyle = 'rgba(232,236,240,0.92)';
      for (const m of [-LANE_W * 2, LANE_W * 2]) ctx.fillRect(X(m) - 3, 0, 6, h);
      ctx.fillStyle = 'rgba(232,236,240,0.85)';
      for (const m of [-LANE_W, 0, LANE_W]) {
        for (let y = 0; y < h; y += 96) ctx.fillRect(X(m) - 2.5, y, 5, 56);
      }
      // rumble strips on the shoulders
      ctx.fillStyle = 'rgba(140,132,120,0.55)';
      for (const m of [-LANE_W * 2 - 0.6, LANE_W * 2 + 0.6]) {
        for (let y = 0; y < h; y += 24) ctx.fillRect(X(m) - 3, y, 6, 10);
      }
    }, { repeat: true });
  }

  // guardrail posts (instanced) and rail strips on both sides
  buildRails() {
    const N = this.N, postEvery = 4;
    const posts = [];
    for (let s = 0; s < this.L; s += postEvery) posts.push(s);
    const postGeo = new THREE.BoxGeometry(0.14, 0.9, 0.14);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.9, roughness: 0.35 });
    const inst = new THREE.InstancedMesh(postGeo, postMat, posts.length * 2);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    let k = 0;
    const p = {};
    for (const s of posts) {
      this.at(s, p);
      for (const side of [1, -1]) {
        const nx = -Math.cos(p.hd) * RAIL_OFF * side, nz = Math.sin(p.hd) * RAIL_OFF * side;
        q.setFromEuler(new THREE.Euler(0, p.hd, 0));
        m4.compose(new THREE.Vector3(p.x + nx, p.y + 0.45, p.z + nz), q, sc);
        inst.setMatrixAt(k++, m4);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    // rail strip as a ribbon at ~0.7 m height on each side
    const verts = [], idx = [];
    let row = 0;
    for (let i = 0; i <= N; i += 2) {
      const hd = this.hd[i];
      const nx = -Math.cos(hd), nz = Math.sin(hd);
      for (const side of [1, -1]) {
        const ox = nx * RAIL_OFF * side, oz = nz * RAIL_OFF * side;
        verts.push(this.xs[i] + ox, this.ys[i] + 0.62, this.zs[i] + oz);
        verts.push(this.xs[i] + ox, this.ys[i] + 0.9, this.zs[i] + oz);
      }
      if (row > 0) {
        const a = (row - 1) * 4, b = row * 4;
        // left rail: a..b pairs 0/1, right rail: 2/3
        for (const o of [0, 2]) {
          const A = a + o, B = b + o;
          idx.push(A, B, A + 1, B, B + 1, A + 1);
        }
      }
      row++;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    rg.setIndex(idx);
    rg.computeVertexNormals();
    const rail = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0xc2cad3, metalness: 1, roughness: 0.28, side: THREE.DoubleSide }));
    rail.castShadow = true;
    return { posts: inst, rail };
  }

  // sodium street lamps: poles + heads (instanced) and glow points
  buildLamps() {
    const every = 46, lamps = [];
    for (let s = 0; s < this.L; s += every) lamps.push(s);
    const n = lamps.length * 2;
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 9.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.5 }), n);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.18, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa548, emissiveIntensity: 3.0 }), n);
    // light cone: open cylinder, narrow at the lamp, wide at the road; alpha fades downward
    const coneTex = canvasTexture(4, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,190,110,0)');
      g.addColorStop(0.55, 'rgba(255,175,95,0.45)');
      g.addColorStop(1, 'rgba(255,160,80,1)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    const cones = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 3.4, 4.3, 24, 1, true),
      new THREE.MeshBasicMaterial({ map: coneTex, color: 0xffc890, transparent: true, opacity: 0.085,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true }), n);
    // warm pool of light on the asphalt under each head
    const poolTex = canvasTexture(128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,180,100,1)');
      g.addColorStop(0.5, 'rgba(255,150,70,0.35)');
      g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffb070, transparent: true, opacity: 0.2,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: true }), n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    const glowPos = new Float32Array(n * 3);
    let k = 0;
    const p = {};
    for (const s of lamps) {
      this.at(s, p);
      for (const side of [1, -1]) {
        const off = ROAD_HALF + 3.2;
        const px = p.x - Math.cos(p.hd) * off * side, pz = p.z + Math.sin(p.hd) * off * side;
        const py = p.y + 4.75;
        m4.compose(new THREE.Vector3(px, py, pz), q, sc); pole.setMatrixAt(k, m4);
        // head arm reaches over the road
        const hx = px + Math.cos(p.hd) * 0.7 * side, hz = pz - Math.sin(p.hd) * 0.7 * side;
        const hy = py + 4.6;
        m4.compose(new THREE.Vector3(hx, hy, hz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.hd, 0)), sc);
        head.setMatrixAt(k, m4);
        // cone: centre halfway between the head and the road
        m4.compose(new THREE.Vector3(hx, hy - 2.15, hz), q, sc); cones.setMatrixAt(k, m4);
        // pool: flat on the asphalt, under the head
        const gy = p.y + 0.42;
        m4.compose(new THREE.Vector3(hx + Math.cos(p.hd) * 0.0, gy, hz), q, sc); pools.setMatrixAt(k, m4);
        glowPos[k * 3] = hx; glowPos[k * 3 + 1] = hy - 0.15; glowPos[k * 3 + 2] = hz;
        k++;
      }
    }
    for (const im of [pole, head, cones, pools]) { im.instanceMatrix.needsUpdate = true; }
    cones.frustumCulled = false; pools.frustumCulled = false; head.frustumCulled = false;
    pole.castShadow = true;
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    const glow = new THREE.Points(gg, new THREE.PointsMaterial({
      size: 2.6, map: softSpriteTexture(128, 9), color: 0xffd0a0, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0.85,
    }));
    return { pole, head, glow, cones, pools };
  }

  buildSigns() {
    const rnd = mulberry32(this.seed * 7 + 3);
    const n = 70;
    const cols = [0x34f5ff, 0xff3ea5, 0xffb037, 0x7dff6b, 0xa97bff];
    const board = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.2, 1.6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }), n);
    const c = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    const p = {};
    for (let i = 0; i < n; i++) {
      const s = (i + rnd() * 0.5) * (this.L / n);
      this.at(s, p);
      const side = rnd() < 0.5 ? 1 : -1;
      const off = ROAD_HALF + 14 + rnd() * 14;
      const x = p.x - Math.cos(p.hd) * off * side, z = p.z + Math.sin(p.hd) * off * side;
      const y = p.y + 9 + rnd() * 6;
      // face the road: board normal toward the centreline
      q.setFromEuler(new THREE.Euler(0, p.hd + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI, 0));
      m4.compose(new THREE.Vector3(x, y, z), q, sc);
      board.setMatrixAt(i, m4);
      board.setColorAt(i, c.set(cols[(rnd() * cols.length) | 0]).multiplyScalar(0.9 + rnd() * 0.5));
    }
    board.instanceMatrix.needsUpdate = true;
    if (board.instanceColor) board.instanceColor.needsUpdate = true;
    return board;
  }
}

