import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PERIOD, U, after, lerp, patch, prepare, rng, smooth, wrap } from "./shared";
import { WATER_Y, heightAt } from "./noise";
import { canvasTexture, foliage, leafTexture, roadMaterial, solid, sway, terrainMaterials } from "./surfaces";

const X_MIN = -140; // objects recycle once they are this far behind

export type Spot = { s: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number };
type Lod = { parts: { geometry: T.BufferGeometry; material: T.Material; extra?: (m: T.Material) => void }[]; max: number; cast?: boolean };

/**
 * GPU-instanced scatter with per-instance level of detail: every frame each instance is wrapped along the
 * road, culled, and written into the LOD bucket matching its distance (a light form of virtualised geometry).
 */
export class Scatter {
  private meshes: T.InstancedMesh[][] = [];
  private base: Float32Array;
  density = 1;
  lodScale = 1;
  triangles = 0;
  private tris: number[] = [];

  constructor(parent: T.Object3D, private lods: Lod[], private spots: Spot[], private cull = true) {
    for (const l of lods) {
      let t = 0;
      this.meshes.push(
        l.parts.map((p) => {
          const im = new T.InstancedMesh(p.geometry, p.material, spots.length);
          im.instanceMatrix.setUsage(T.DynamicDrawUsage);
          prepare(im, { cast: !!l.cast, extra: p.extra });
          im.count = 0;
          parent.add(im);
          t += (p.geometry.index?.count ?? p.geometry.attributes.position.count) / 3;
          return im;
        })
      );
      this.tris.push(t);
    }
    this.base = new Float32Array(spots.length * 16);
    const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
    spots.forEach((p, i) => {
      m.compose(new T.Vector3(0, p.y, p.z), q.setFromAxisAngle(up, p.rot), new T.Vector3(p.sx, p.sy, p.sz));
      m.toArray(this.base, i * 16);
    });
  }

  update(scroll: number, camX: number) {
    const n = this.lods.map(() => 0);
    const limit = this.spots.length * this.density;
    for (let i = 0; i < this.spots.length; i++) {
      if (i >= limit) break;
      const p = this.spots[i];
      const x = wrap(p.s - scroll, X_MIN, PERIOD);
      if (this.cull && (x < camX - 45 || x > 620)) continue;
      const dx = x - camX, d = Math.sqrt(dx * dx + p.z * p.z) / (p.sy * this.lodScale);
      let l = 0;
      while (l < this.lods.length && d > this.lods[l].max) l++;
      if (l === this.lods.length) continue;
      const o = n[l]++ * 16;
      for (const im of this.meshes[l]) {
        const a = im.instanceMatrix.array as Float32Array;
        for (let k = 0; k < 16; k++) a[o + k] = this.base[i * 16 + k];
        a[o + 12] = x;
      }
    }
    this.triangles = 0;
    this.meshes.forEach((list, l) => {
      this.triangles += n[l] * this.tris[l];
      for (const im of list) {
        im.count = n[l];
        im.instanceMatrix.needsUpdate = true;
      }
    });
  }
}

const spot = (s: number, y: number, z: number, rot = 0, sx = 1, sy = sx, sz = sx): Spot => ({ s, y, z, rot, sx, sy, sz });
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
const merge = (g: T.BufferGeometry[]) => mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q)))!;

// ---------- Procedural trees ----------
function tree(seed: number, pine: boolean, detail: number) {
  const r = rng(seed);
  const wood: T.BufferGeometry[] = [];
  const P: number[] = [], N: number[] = [], UV: number[] = [];
  const H = pine ? 11 : 8.5;
  const branch = (a: T.Vector3, b: T.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a), g = new T.CylinderGeometry(r1, r0, d.length(), detail === 0 ? 7 : 4, 1, true);
    g.translate(0, d.length() / 2, 0);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
    g.translate(a.x, a.y, a.z);
    wood.push(g);
  };
  const card = (c: T.Vector3, size: number, centre: T.Vector3, flat: boolean) => {
    const a = new T.Vector3(r() - 0.5, flat ? (r() - 0.5) * 0.25 : r() - 0.5, r() - 0.5).normalize();
    const b = new T.Vector3(r() - 0.5, flat ? (r() - 0.5) * 0.25 : r() - 0.5, r() - 0.5).cross(a).normalize();
    const n = c.clone().sub(centre).normalize().add(new T.Vector3(0, 0.35, 0)).normalize();
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      const p = c.clone().addScaledVector(a, x * size).addScaledVector(b, y * size);
      P.push(p.x, p.y, p.z);
      N.push(n.x, n.y, n.z);
      UV.push(x / 2 + 0.5, y / 2 + 0.5);
    }
  };
  branch(new T.Vector3(0, -0.4, 0), new T.Vector3(0, H * (pine ? 0.95 : 0.55), 0), pine ? 0.24 : 0.3, pine ? 0.04 : 0.16);
  if (pine) {
    const tiers = [13, 8, 5][detail];
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers, y = H * (0.16 + 0.82 * f), rad = (1 - f) * 2.7 + 0.45;
      const cnt = [11, 7, 5][detail];
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * 6.283 + t * 2.4 + r();
        const c = new T.Vector3(Math.cos(a) * rad * 0.62, y - rad * 0.18 + r() * 0.3, Math.sin(a) * rad * 0.62);
        card(c, rad * [0.46, 0.58, 0.72][detail], new T.Vector3(0, y - 1, 0), true);
      }
    }
    // pointed tip: a few narrowing sprigs
    for (let t = 0; t < 4; t++)
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + t, y = H * 0.93 + t * 0.27, rad = 0.34 - t * 0.075;
        card(new T.Vector3(Math.cos(a) * rad * 0.4, y, Math.sin(a) * rad * 0.4), rad, new T.Vector3(0, y - 1, 0), true);
      }
  } else {
    const crown = new T.Vector3(0, H * 0.72, 0);
    const clumps: T.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + r(), y = H * (0.55 + 0.42 * (i / 9) + r() * 0.08), rad = H * 0.27 * (1 - (i / 9) * 0.5);
      const e = new T.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad);
      clumps.push(e);
      if (detail < 2) branch(new T.Vector3(0, H * (0.32 + 0.025 * i), 0), e, 0.11, 0.03);
    }
    clumps.push(new T.Vector3(0, H * 0.92, 0));
    for (const c of clumps) {
      const cnt = [34, 11, 3][detail];
      for (let i = 0; i < cnt; i++) {
        const q = c.clone().add(new T.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(H * 0.27));
        card(q, [0.5, 0.82, 1.45][detail], crown, false);
      }
    }
  }
  const leaves = new T.BufferGeometry();
  leaves.setAttribute("position", new T.Float32BufferAttribute(P, 3));
  leaves.setAttribute("normal", new T.Float32BufferAttribute(N, 3));
  leaves.setAttribute("uv", new T.Float32BufferAttribute(UV, 2));
  return { wood: merge(wood), leaves };
}

// ---------- Procedural rocks: one source shape at several tessellation levels ----------
function rock(detail: number) {
  const g = new T.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as T.BufferAttribute;
  const v = new T.Vector3();
  const n = (x: number, y: number, z: number) => Math.sin(x * 2.1 + Math.sin(y * 3.3)) * Math.sin(y * 2.7 + Math.sin(z * 2.9)) * Math.sin(z * 2.3 + Math.sin(x * 3.1));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1, amp = 0.45, f = 1;
    for (let o = 0; o < 5; o++) {
      k += amp * (o < 2 ? n(v.x * f, v.y * f, v.z * f) : 0.5 - Math.abs(n(v.x * f, v.y * f, v.z * f)) * 1.6) * (o < 2 ? 1 : 0.6);
      amp *= 0.5;
      f *= 2.13;
    }
    p.setXYZ(i, v.x * k, v.y * k * 0.7, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

export class World {
  group = new T.Group();
  scatters: Scatter[] = [];
  grass: Scatter;
  private trees: Scatter[] = [];
  private landmarks: { obj: T.Object3D; s: number }[] = [];
  private patches: { mesh: T.Mesh; k: number; z0: number; w: number }[] = [];
  private grids: T.BufferGeometry[];
  lampMaterial = new T.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc27a, emissiveIntensity: 0 });
  buildingGlow = U.uNight;

  constructor() {
    const g = this.group;
    const r = rng(99);
    const add = (s: Scatter) => (this.scatters.push(s), s);

    // ----- road -----
    const roadGeo = new T.PlaneGeometry(1100, 39, 275, 1).rotateX(-Math.PI / 2).translate(410, 0, 0);
    g.add(prepare(new T.Mesh(roadGeo, roadMaterial())));

    // ----- adaptive terrain patches -----
    const grid = (nx: number) => {
      const pos: number[] = [], skirt: number[] = [], idx: number[] = [], nor: number[] = [];
      const n = nx + 2;
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const u = Math.min(1, Math.max(0, (i - 1) / nx)), v = Math.min(1, Math.max(0, (j - 1) / nx));
          pos.push(u, 0, v);
          nor.push(0, 1, 0);
          skirt.push(i === 0 || j === 0 || i === n || j === n ? 1 : 0);
        }
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const a = j * (n + 1) + i;
          idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
        }
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
      geo.setAttribute("skirt", new T.Float32BufferAttribute(skirt, 1));
      geo.setIndex(idx);
      // generous bounds: displacement and road curvature happen in the vertex shader
      geo.boundingSphere = new T.Sphere(new T.Vector3(0.5, 0, 0.5), 1.8);
      return geo;
    };
    this.grids = [grid(48), grid(24), grid(12), grid(6)];
    const terrain = terrainMaterials();
    for (let k = 0; k < 18; k++)
      for (const [z0, w] of [[19.3, 50], [69.3, 110], [179.3, 220], [-69.3, 50], [-179.3, 110], [-399.3, 220]]) {
        const mesh = prepare(new T.Mesh(this.grids[2], terrain.material), { extra: terrain.displace, cast: Math.abs(z0) < 80 });
        mesh.scale.set(50, 1, w);
        mesh.frustumCulled = true;
        g.add(mesh);
        this.patches.push({ mesh, k, z0, w });
      }

    // ----- water with Gerstner waves -----
    g.add(this.water());

    // ----- distant mountain ranges: ridged, eroded, with rock strata and snow caps -----
    const vn = (x: number, y: number) => {
      const h = (a: number, b: number) => {
        const t = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
        return t - Math.floor(t);
      };
      const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
      return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
    };
    const ridged = (x: number, y: number) => {
      let a = 0.55, sum = 0, prev = 1;
      for (let o = 0; o < 6; o++) {
        const n = (1 - Math.abs(vn(x, y) * 2 - 1)) ** 2;
        sum += n * a * prev;
        prev = n;
        x = x * 2.07 + 5.3;
        y = y * 2.07 + 1.7;
        a *= 0.52;
      }
      return sum;
    };
    for (const side of [-1, 1]) {
      const geo = new T.PlaneGeometry(3600, 300, 600, 56);
      const p = geo.attributes.position as T.BufferAttribute;
      const colors: number[] = [];
      const forest = new T.Color(0x24382a), stone = new T.Color(0x5a5752), snow = new T.Color(0xdfe5ee), c = new T.Color();
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), t = p.getY(i) / 300 + 0.5;
        const top = 70 + 190 * ridged(x / 330 + side * 9, 0.5) * (side < 0 ? 1 : 0.7);
        const detail = ridged(x / 110 + side * 3, t * 4);
        const y = Math.pow(t, 1.35) * top * (0.78 + 0.36 * detail) - 6;
        p.setXYZ(i, x + 300, y, side * (700 - t * 230 - detail * 55 * Math.sin(t * Math.PI)));
        const high = smooth(75, 125, y + detail * 55 - 25);
        c.copy(forest).lerp(stone, smooth(30, 80, y + (vn(x / 23, t * 30) - 0.5) * 50)).lerp(snow, high * smooth(0.25, 0.6, detail));
        c.multiplyScalar(0.7 + vn(x / 9, t * 60) * 0.55);
        colors.push(c.r, c.g, c.b);
      }
      geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = solid({ vertexColors: true, roughness: 1, side: T.DoubleSide }, "mountain");
      const mesh = new T.Mesh(geo, mat);
      mesh.frustumCulled = false;
      g.add(mesh);
    }

    // ----- trees -----
    const leafB = leafTexture(false), leafP = leafTexture(true);
    const bark = solid({ color: 0x4a382a, roughness: 0.95 }, "bark");
    const species = [
      { pine: false, mat: foliage(leafB, 0x6f8f2a, 1), seed: 3 },
      { pine: true, mat: foliage(leafP, 0x2f5530, 0.6), seed: 5 },
      { pine: false, mat: foliage(leafB, 0xa07a24, 1.2), seed: 9 },
    ];
    const lists: Spot[][] = species.map(() => []);
    for (let i = 0; i < 2600; i++) {
      const s = r() * PERIOD;
      const left = r() < 0.64;
      const z = left ? -(25 + r() ** 1.5 * 230) : 25 + (r() < 0.45 ? r() * 16 : r() * 250);
      const y = heightAt(s, z);
      if (y < WATER_Y + 0.5 || y > 34) continue;
      if (left && s > 395 && s < 725 && z < -38) continue; // city
      const clump = Math.sin(s * 0.047) * Math.sin(z * 0.053) + Math.sin(s * 0.019 + z * 0.031);
      if (clump < -0.2 && Math.abs(z) > 34) continue;
      const sc = 0.65 + r() * 0.75;
      const kind = r() < 0.5 ? 1 : r() < 0.82 ? 0 : 2;
      lists[kind].push(spot(s, y - 0.1, z, r() * 6.28, sc, sc * (0.85 + r() * 0.35), sc));
    }
    species.forEach((sp, k) => {
      const lod = (d: number, max: number, cast: boolean): Lod => {
        const t = tree(sp.seed, sp.pine, d);
        const wind = sway(0.012);
        return {
          max,
          cast,
          parts: [
            { geometry: t.wood, material: bark },
            { geometry: t.leaves, material: sp.mat, extra: wind },
          ],
        };
      };
      lists[k].sort(() => r() - 0.5);
      this.trees.push(add(new Scatter(g, [lod(0, 62, true), lod(1, 170, false), lod(2, 640, false)], lists[k])));
    });

    // ----- grass -----
    const bladeMap = canvasTexture(128, (c) => {
      for (let i = 0; i < 46; i++) {
        const x = 10 + r() * 108, h = 40 + r() * 85, bendX = (r() - 0.5) * 36, v = 120 + r() * 130;
        c.strokeStyle = `rgb(${v * 0.9},${v},${v * 0.55})`;
        c.lineWidth = 2 + r() * 2;
        c.beginPath();
        c.moveTo(x, 128);
        c.quadraticCurveTo(x, 128 - h * 0.6, x + bendX, 128 - h);
        c.stroke();
      }
    });
    const tuft = merge([0, 1, 2].map((i) => new T.PlaneGeometry(1.1, 0.7).translate(0, 0.33, 0).rotateY((i * Math.PI) / 3)));
    const tn = tuft.attributes.normal as T.BufferAttribute;
    for (let i = 0; i < tn.count; i++) tn.setXYZ(i, 0, 1, 0);
    const grassMat = foliage(bladeMap, 0x7d8c3c, 0.7);
    const grassSpots: Spot[] = [];
    for (let i = 0; i < 16000; i++) {
      const s = r() * PERIOD, z = (r() < 0.5 ? -1 : 1) * (19.8 + r() ** 1.6 * 24), y = heightAt(s, z);
      if (y < WATER_Y + 0.3) continue;
      const sc = 0.5 + r() * 0.9;
      grassSpots.push(spot(s, y - 0.04, z, r() * 3.14, sc));
    }
    this.grass = add(new Scatter(g, [{ max: 130, parts: [{ geometry: tuft, material: grassMat, extra: sway(0.18) }] }], grassSpots));

    // ----- rocks, LOD by screen size -----
    const rockMat = solid({ color: 0x6d665c, roughness: 0.9, flatShading: false }, "rock");
    const rocks: Spot[] = [];
    for (let i = 0; i < 520; i++) {
      const s = r() * PERIOD, z = (r() < 0.5 ? -1 : 1) * (21 + r() ** 1.7 * 120), y = heightAt(s, z);
      const sc = 0.25 + r() ** 3 * 2.6;
      if (sc > 1 && Math.abs(z) < 27) continue;
      rocks.push(spot(s, y + sc * 0.1, z, r() * 6.28, sc, sc * (0.6 + r() * 0.7), sc * (0.7 + r() * 0.6)));
    }
    add(new Scatter(g, [
      { max: 22, cast: true, parts: [{ geometry: rock(24), material: rockMat }] },
      { max: 60, cast: true, parts: [{ geometry: rock(9), material: rockMat }] },
      { max: 180, parts: [{ geometry: rock(3), material: rockMat }] },
      { max: 500, parts: [{ geometry: rock(1), material: rockMat }] },
    ], rocks));

    this.furniture(add, r);
    this.city(add, r);
  }

  private furniture(add: (s: Scatter) => Scatter, r: () => number) {
    const g = this.group;
    const concrete = solid({ color: 0xa7a49c, roughness: 0.8 }, "concrete");
    const steel = solid({ color: 0xb9bec4, roughness: 0.32, metalness: 0.9 }, "steel");
    const dark = solid({ color: 0x45484d, roughness: 0.55, metalness: 0.6 }, "pole");

    // jersey barrier on the median
    const prof = new T.Shape();
    [[-0.34, 0], [0.34, 0], [0.34, 0.08], [0.17, 0.33], [0.1, 0.92], [-0.1, 0.92], [-0.17, 0.33], [-0.34, 0.08]].forEach(([x, y], i) => (i ? prof.lineTo(x, y) : prof.moveTo(x, y)));
    const jersey = new T.ExtrudeGeometry(prof, { depth: 3.94, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-1.97, 0, 0);
    add(new Scatter(this.group, [{ max: 700, cast: true, parts: [{ geometry: jersey, material: concrete }] }], Array.from({ length: PERIOD / 4 }, (_, i) => spot(i * 4, 0, 0))));

    // W-beam guard rails
    const beam: T.BufferGeometry[] = [];
    for (const [y, x] of [[0.55, 0.03], [0.65, -0.02], [0.75, 0.03]]) beam.push(box(4, 0.1, 0.05, 0, y, x));
    const rail = merge(beam), post = box(0.1, 0.8, 0.12, 0, 0.4, 0.08);
    const rails: Spot[] = [];
    for (let i = 0; i < PERIOD / 4; i++) rails.push(spot(i * 4, 0, 18.5, 0), spot(i * 4, 0, -18.5, Math.PI));
    add(new Scatter(g, [
      { max: 80, cast: true, parts: [{ geometry: rail, material: steel }, { geometry: post, material: dark }] },
      { max: 420, parts: [{ geometry: rail, material: steel }, { geometry: post, material: dark }] },
    ], rails));

    // reflectors
    const refl = new T.MeshStandardMaterial({ color: 0x884400, emissive: 0xff9a22, emissiveIntensity: 0.5 });
    const refls: Spot[] = [];
    for (let i = 0; i < PERIOD / 8; i++) refls.push(spot(i * 8, 0.95, 0), spot(i * 8 + 4, 0.82, 18.45), spot(i * 8 + 4, 0.82, -18.45));
    add(new Scatter(g, [{ max: 350, parts: [{ geometry: box(0.08, 0.09, 0.09), material: refl }] }], refls));

    // street lamps on the median, every 40 m
    const pole = merge([
      new T.CylinderGeometry(0.09, 0.17, 9.4, 8).translate(0, 4.7, 0),
      box(0.12, 0.12, 8.4, 0, 9.35, 0),
      box(0.55, 0.16, 1, 0, 9.33, 4.3),
      box(0.55, 0.16, 1, 0, 9.33, -4.3),
    ]);
    const head = merge([box(0.4, 0.05, 0.8, 0, 9.23, 4.3), box(0.4, 0.05, 0.8, 0, 9.23, -4.3)]);
    add(new Scatter(g, [{ max: 650, cast: true, parts: [{ geometry: pole, material: dark }, { geometry: head, material: this.lampMaterial }] }], Array.from({ length: PERIOD / 40 }, (_, i) => spot(i * 40, 0, 0))));

    // utility poles on the right
    const upole = merge([new T.CylinderGeometry(0.12, 0.2, 11, 6).translate(0, 5.5, 0), box(0.1, 0.1, 2.2, 0, 10.4, 0), box(50, 0.025, 0.025, 25, 10.4, 0.9), box(50, 0.025, 0.025, 25, 10.4, -0.9)]);
    add(new Scatter(g, [{ max: 500, parts: [{ geometry: upole, material: solid({ color: 0x5b4634, roughness: 1 }, "wood") }] }], Array.from({ length: 16 }, (_, i) => spot(i * 50, heightAt(i * 50, -23), -23)), false));

    const sign = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = Math.round((512 * h) / w);
      draw(c.getContext("2d")!);
      const map = new T.CanvasTexture(c);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 8;
      return new T.MeshStandardMaterial({ map, roughness: 0.45, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.07 });
    };
    const place = (obj: T.Object3D, s: number) => {
      obj.traverse((o) => {
        if ((o as T.Mesh).isMesh) prepare(o as T.Mesh, { cast: true });
      });
      g.add(obj);
      this.landmarks.push({ obj, s });
    };
    const mesh = (geo: T.BufferGeometry, m: T.Material) => new T.Mesh(geo, m);

    // overhead gantries with motorway signs
    const names = [["NORTHGATE  42", "HARBOR CITY  87"], ["PINE VALLEY  12", "EAGLE PASS  35"], ["LAKESIDE  3", "AIRPORT  19"]];
    [90, 490].forEach((s, k) => {
      const grp = new T.Group();
      for (const z of [0.0, 19.4]) grp.add(mesh(box(0.3, 7.6, 0.3, 0, 3.8, z), steel));
      grp.add(mesh(merge([box(0.22, 0.22, 19.8, 0, 7.6, 9.7), box(0.22, 0.22, 19.8, 0, 6.7, 9.7)]), steel));
      names[k].forEach((text, i) => {
        const m = sign(6.4, 2.2, (c) => {
          c.fillStyle = "#0b5d3b";
          c.fillRect(0, 0, 512, 176);
          c.strokeStyle = "#fff";
          c.lineWidth = 6;
          c.strokeRect(8, 8, 496, 160);
          c.fillStyle = "#fff";
          c.font = "bold 48px system-ui, sans-serif";
          c.textAlign = "center";
          c.fillText(text, 256, 74);
          c.font = "bold 64px system-ui, sans-serif";
          c.fillText(i ? "↓    ↓" : "↓", 256, 146);
        });
        const p = mesh(new T.PlaneGeometry(6.4, 2.2).rotateY(-Math.PI / 2), m);
        p.position.set(-0.25, 7.5, 5 + i * 8.2);
        grp.add(p);
      });
      place(grp, s);
    });

    // concrete overpass
    {
      const grp = new T.Group();
      grp.add(mesh(merge([box(9, 1.1, 64, 0, 7.4, 0), box(0.35, 1.1, 64, -4.4, 8.4, 0), box(0.35, 1.1, 64, 4.4, 8.4, 0)]), concrete));
      const piers: T.BufferGeometry[] = [];
      for (const z of [-20.5, 0, 20.5]) for (const x of [-2.6, 2.6]) piers.push(new T.CylinderGeometry(0.45, 0.5, 7, 14).translate(x, 3.5, z));
      for (const z of [-29, 29]) piers.push(box(10, 7.6, 6, 0, 3.6, z));
      grp.add(mesh(merge(piers), concrete));
      place(grp, 300);
    }

    // billboards
    const ads = [["APEX TYRES", "grip beyond limits", "#b3121f"], ["NOVA FUEL", "next exit 2 km", "#1145a8"], ["VELOCITY", "drive the horizon", "#111827"], ["SLOW DOWN", "…just kidding", "#d97706"]];
    ads.forEach(([a, b, col], k) => {
      const grp = new T.Group();
      const m = sign(9, 4, (c) => {
        const gr = c.createLinearGradient(0, 0, 512, 228);
        gr.addColorStop(0, col);
        gr.addColorStop(1, "#0b0b10");
        c.fillStyle = gr;
        c.fillRect(0, 0, 512, 228);
        c.fillStyle = "#fff";
        c.textAlign = "center";
        c.font = "900 72px system-ui, sans-serif";
        c.fillText(a, 256, 118);
        c.font = "32px system-ui, sans-serif";
        c.fillText(b, 256, 176);
      });
      const s = 150 + k * 190 + r() * 40, z = k % 2 ? 26 : -27, y = heightAt(s, z);
      const p = mesh(new T.PlaneGeometry(9, 4).rotateY(-Math.PI / 2), m);
      p.position.set(-0.2, 7.5, 0);
      grp.add(p, mesh(merge([box(0.25, 7, 0.25, 0.1, 3.5, -3), box(0.25, 7, 0.25, 0.1, 3.5, 3), box(0.15, 4.2, 9.2, 0, 7.5, 0)]), dark));
      grp.position.set(0, y - 0.3, z);
      grp.rotation.y = k % 2 ? 0.22 : -0.22;
      place(grp, s);
    });
  }

  private city(add: (s: Scatter) => Scatter, r: () => number) {
    const mat = new T.MeshStandardMaterial({ color: 0x777d86, roughness: 0.25, metalness: 0.6 });
    patch(mat, "windows", (s) => {
      Object.assign(s.uniforms, { uNight: U.uNight });
      s.vertexShader = "varying vec3 vB; varying vec2 vSeed;\n" + after(
        s.vertexShader,
        "begin_vertex",
        `#ifdef USE_INSTANCING
          vB = position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vSeed = instanceMatrix[3].zz + length(instanceMatrix[1].xyz);
        #endif`
      );
      s.fragmentShader = "varying vec3 vB; varying vec2 vSeed; uniform float uNight;\n" + s.fragmentShader;
      s.fragmentShader = after(
        s.fragmentShader,
        "color_fragment",
        `vec2 cell = vec2(vB.x + vB.z, vB.y)/vec2(3.2,3.4); vec2 f = fract(cell);
         float win = step(0.14,f.x)*step(f.x,0.86)*step(0.25,f.y)*step(f.y,0.8);
         float rnd = fract(sin(dot(floor(cell)+vSeed, vec2(12.9898,78.233)))*43758.5453);
         diffuseColor.rgb = mix(diffuseColor.rgb*(0.6+0.5*fract(vSeed.x*0.37)), vec3(0.05,0.08,0.12), win);`
      );
      s.fragmentShader = after(s.fragmentShader, "roughnessmap_fragment", "roughnessFactor = mix(0.7, 0.08, win);");
      s.fragmentShader = after(
        s.fragmentShader,
        "emissivemap_fragment",
        "totalEmissiveRadiance += win*step(0.55,rnd)*uNight*mix(vec3(1.0,0.75,0.4), vec3(0.55,0.75,1.0), step(0.85,rnd))*(rnd*0.7);"
      );
    });
    const spots: Spot[] = [];
    for (let i = 0; i < 90; i++) {
      const s = 430 + r() * 250, z = -(55 + r() * 190);
      const h = 10 + r() ** 2 * 70 * Math.min(1, -z / 120);
      spots.push(spot(s, heightAt(s, z) - 1, z, 0, 8 + r() * 14, h, 8 + r() * 14));
    }
    const geo = box(1, 1, 1, 0, 0.5, 0);
    add(new Scatter(this.group, [{ max: 1e9, parts: [{ geometry: geo, material: mat }] }], spots, false));
  }

  private water() {
    const geo = new T.PlaneGeometry(1, 1, 220, 140).rotateX(-Math.PI / 2);
    const p = geo.attributes.position as T.BufferAttribute;
    // denser vertices near the road
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, v = p.getZ(i) + 0.5;
      p.setXYZ(i, -150 + u * 800, 0, 26 + v ** 1.6 * 230);
    }
    const mat = new T.MeshPhysicalMaterial({ color: 0x0b2a2e, roughness: 0.06, metalness: 0.0, ior: 1.33, clearcoat: 0.6, clearcoatRoughness: 0.05 });
    patch(mat, "gerstner", (s) => {
      Object.assign(s.uniforms, { uTime: U.uTime, uScroll: U.uScroll, uWind: U.uWind, tNoise: U.tNoise, uSnow: U.uSnow });
      s.vertexShader = "uniform float uTime,uScroll,uWind; varying vec3 vW; varying vec3 vWN;\n" + s.vertexShader;
      s.vertexShader = after(
        s.vertexShader,
        "begin_vertex",
        `{ vec2 q = vec2(position.x+uScroll, position.z); vec3 d = vec3(0.0); vec3 n = vec3(0.0,1.0,0.0);
           vec2 dirs[5]; dirs[0]=vec2(1.0,0.0); dirs[1]=vec2(0.6,0.8); dirs[2]=vec2(-0.45,0.89); dirs[3]=vec2(0.92,-0.39); dirs[4]=vec2(0.2,-0.98);
           // wavelengths divide the 800 m world period so the lake never jumps
           float waves[5]; waves[0]=40.0; waves[1]=64.0; waves[2]=100.0; waves[3]=160.0; waves[4]=232.0;
           for(int i=0;i<5;i++){
             float k = 6.2831853*waves[i]/800.0;
             vec2 D = dirs[i]; D.x = floor(D.x*waves[i]+0.5)/waves[i];
             float A = (0.04+uWind*0.16)/(k*2.2+0.6);
             float ph = k*dot(D,q) - sqrt(9.8*k)*uTime;
             d.xz += D*A*0.7*cos(ph); d.y += A*sin(ph);
             n.xz -= D*k*A*cos(ph); n.y -= 0.7*k*A*sin(ph);
           }
           transformed += d; vWN = normalize(n); vW = transformed; }`
      );
      s.fragmentShader = "uniform float uTime,uScroll,uWind,uSnow; uniform sampler2D tNoise; varying vec3 vW; varying vec3 vWN;\n" + s.fragmentShader;
      s.fragmentShader = after(
        s.fragmentShader,
        "normal_fragment_maps",
        `{ vec2 q = vec2(mod(vW.x+uScroll,800.0), vW.z);
           vec2 g = texture2D(tNoise, q/16.0 + uTime*vec2(0.02,0.012)).rg + texture2D(tNoise, q/5.0 - uTime*vec2(0.014,0.035)).rg - 1.0;
           vec3 nW = normalize(vWN + vec3(g.x,0.0,g.y)*(0.12+uWind*0.35));
           normal = normalize((viewMatrix*vec4(nW,0.0)).xyz); }`
      );
      s.fragmentShader = after(
        s.fragmentShader,
        "color_fragment",
        `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5,0.55,0.62), smoothstep(0.55,0.9,uSnow)*texture2D(tNoise, vec2(mod(vW.x+uScroll,800.0), vW.z)/40.0).a);`
      );
      // make the surface a reflector for the screen-space reflection pass
      s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "gl_FragColor = vec4(outgoingLight, 0.35);");
    });
    const mesh = prepare(new T.Mesh(geo, mat));
    mesh.position.y = WATER_Y;
    return mesh;
  }

  setQuality(q: { trees: number; grass: number; lod: number }) {
    for (const t of this.trees) {
      t.density = q.trees;
      t.lodScale = q.lod;
    }
    this.grass.density = q.grass;
  }

  update(scroll: number, camera: T.Camera) {
    const camX = camera.position.x;
    for (const s of this.scatters) s.update(scroll, camX);
    for (const l of this.landmarks) l.obj.position.x = wrap(l.s - scroll, X_MIN, PERIOD);
    // adaptive tessellation: grid resolution follows the distance to the camera
    const off = ((scroll % 50) + 50) % 50;
    for (const p of this.patches) {
      const x = -150 + p.k * 50 - off;
      p.mesh.position.set(x, 0, p.z0);
      const dx = Math.max(x - camX, 0, camX - x - 50);
      const dz = Math.max(p.z0 - camera.position.z, 0, camera.position.z - p.z0 - p.w);
      const d = Math.hypot(dx, dz) * (p.w > 60 ? (p.w > 120 ? 2.5 : 1.5) : 1);
      p.mesh.geometry = this.grids[d < 45 ? 0 : d < 120 ? 1 : d < 300 ? 2 : 3];
      p.mesh.visible = x + 50 > camX - 90;
    }
    this.lampMaterial.emissiveIntensity = U.uNight.value * 9;
  }
}
