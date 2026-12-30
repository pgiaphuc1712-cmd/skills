import * as THREE from 'three';
import { fbm, ridged, smoothstep, clamp, vnoise } from '../util.js';
import { CANYON } from './track.js';

// Height functions (metres). Both are displacement sources for the streamed terrain chunks.
export function highwayHeight(x, z) {
  const r = Math.hypot(x, z * 0.8);
  const ring = smoothstep(3300, 4600, r);
  const hills = ring * (ridged(x * 0.00042, z * 0.00042, 6) * 520 + fbm(x * 0.0009, z * 0.0009, 4) * 90 - 40);
  return hills + (1 - ring) * fbm(x * 0.02, z * 0.02, 2) * 0.35;
}

export function canyonHeight(x, z) {
  const xi = clamp(Math.round((x - CANYON.x0) / CANYON.step), 0, (CANYON.x1 - CANYON.x0) / CANYON.step);
  const xs = CANYON.x0 + xi * CANYON.step;
  const roadY = CANYON.roadY(xs);
  const cz = CANYON.centreZ(xs);
  const u = z - cz;                               // + right = cliff side
  const n = fbm(x * 0.01, z * 0.01, 4);
  let h;
  if (u < -CANYON.cliffU - 1) {                   // left rising wall
    const d = -u - CANYON.cliffU - 1;
    h = roadY + Math.min(230, d * 0.95) + ridged(x * 0.004, z * 0.004, 5) * 120 * smoothstep(0, 40, d) + n * 10;
  } else if (u <= CANYON.cliffU) {
    h = roadY + 0.2 * (u / CANYON.cliffU) * (u / CANYON.cliffU) + n * 0.25;   // road bed + crown
  } else {                                        // sheer drop to the river gorge
    const d = u - CANYON.cliffU;
    h = roadY - 6 - 150 * smoothstep(0, 5, d) - 14 * smoothstep(20, 60, d) + n * 8 * smoothstep(5, 25, d);
    h += ridged(x * 0.006, z * 0.006, 4) * 14 * smoothstep(40, 90, d);
  }
  // distant massif beyond the canyon (keeps the horizon filled)
  const far = smoothstep(700, 1100, Math.abs(z)) * 520;
  return h + far;
}
export const CANYON_RIVER_OFFSET = 26;          // river centreline lateral offset (right)

// Streams square terrain chunks around the camera. Each chunk has three LOD levels
// (adaptive tessellation by distance) that are built lazily within a per-frame budget.
export class TerrainStreamer {
  constructor({ scene, material, heightFn, colorFn, chunk = 200, radius = 2600, lods = [64, 24, 10], lodDist = [500, 1100] }) {
    this.scene = scene; this.material = material; this.heightFn = heightFn; this.colorFn = colorFn;
    this.chunk = chunk; this.radius = radius; this.lods = lods; this.lodDist = lodDist;
    this.chunks = new Map();      // key -> {mesh, geos:[], lod, cx, cz}
    this.queue = [];
    this.budget = 3;
    this.lastCam = null;
    this.stats = { chunks: 0, verts: 0 };
  }
  key(ix, iz) { return ix + ',' + iz; }
  buildGeo(ix, iz, segs) {
    const C = this.chunk, x0 = ix * C, z0 = iz * C;
    const g = new THREE.PlaneGeometry(C, C, segs, segs);
    g.rotateX(-Math.PI / 2);
    g.translate(x0 + C / 2, 0, z0 + C / 2);
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
    const uv = g.attributes.uv;
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = this.heightFn(x, z);
      pos.setY(i, y);
      const c = this.colorFn(x, z, y, tmp);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      uv.setXY(i, x / 60, z / 60);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  update(camX, camZ, forceAll = false) {
    const C = this.chunk, R = this.radius;
    const ix0 = Math.floor((camX - R) / C), ix1 = Math.floor((camX + R) / C);
    const iz0 = Math.floor((camZ - R) / C), iz1 = Math.floor((camZ + R) / C);
    const wanted = new Set();
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const cx = ix * C + C / 2, cz = iz * C + C / 2;
      const d = Math.hypot(cx - camX, cz - camZ);
      if (d > R) continue;
      const k = this.key(ix, iz);
      wanted.add(k);
      if (!this.chunks.has(k)) this.queue.push({ ix, iz, k, d });
    }
    // drop far chunks
    for (const [k, c] of this.chunks) {
      if (!wanted.has(k)) { this.scene.remove(c.mesh); c.geos.forEach(g => g && g.dispose()); this.chunks.delete(k); }
    }
    // build queue, nearest first, within budget
    this.queue.sort((a, b) => Math.hypot(a.ix * C - camX, a.iz * C - camZ) - Math.hypot(b.ix * C - camX, b.iz * C - camZ));
    let budget = forceAll ? 1e9 : this.budget;
    while (budget-- > 0 && this.queue.length) {
      const q = this.queue.shift();
      if (this.chunks.has(q.k)) continue;
      const mesh = new THREE.Mesh(undefined, this.material);
      mesh.receiveShadow = true; mesh.castShadow = false;
      const geos = [null, null, null];
      const c = { mesh, geos, lod: -1, ix: q.ix, iz: q.iz };
      this.chunks.set(q.k, c);
      this.scene.add(mesh);
      this.setLod(c, camX, camZ);
    }
    // LOD switch for existing chunks
    for (const c of this.chunks.values()) this.setLod(c, camX, camZ);
    this.stats.chunks = this.chunks.size;
  }
  setLod(c, camX, camZ) {
    const C = this.chunk;
    const d = Math.hypot(c.ix * C + C / 2 - camX, c.iz * C + C / 2 - camZ);
    const lod = d < this.lodDist[0] ? 0 : d < this.lodDist[1] ? 1 : 2;
    if (lod === c.lod) return;
    c.lod = lod;
    if (!c.geos[lod]) c.geos[lod] = this.buildGeo(c.ix, c.iz, this.lods[lod]);
    c.mesh.geometry = c.geos[lod];
  }
  // approximate ground height for physics and falls (uses the same analytic function)
  heightAt(x, z) { return this.heightFn(x, z); }
}
