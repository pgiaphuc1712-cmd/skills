import * as T from "three";
import { PERIOD, clamp, lerp, rng, smooth } from "./shared";

/** Lattice noise that tiles after `period` cells, returning value and analytic derivatives. */
function lattice(seed: number) {
  const r = rng(seed);
  const tab = new Float32Array(512 * 512);
  for (let i = 0; i < tab.length; i++) tab[i] = r();
  return (x: number, y: number, px: number, py: number, out: number[]) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const i0 = ((i % px) + px) % px, i1 = (i0 + 1) % px, j0 = ((j % py) + py) % py, j1 = (j0 + 1) % py;
    const a = tab[j0 * 512 + i0], b = tab[j0 * 512 + i1], c = tab[j1 * 512 + i0], d = tab[j1 * 512 + i1];
    out[0] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    out[1] = 6 * fx * (1 - fx) * (b - a + (a - b - c + d) * v);
    out[2] = 6 * fy * (1 - fy) * (c - a + (a - b - c + d) * u);
  };
}

/** RGBA tileable noise: R,G = slope of B, B = fine height, A = soft clouds. */
export function makeNoise2D() {
  const n = 512, noise = lattice(11), o = [0, 0, 0];
  const h = new Float32Array(n * n), c = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let a = 0, amp = 0.5, f = 8;
      for (let k = 0; k < 6; k++) {
        noise((x / n) * f, (y / n) * f, f, f, o);
        a += o[0] * amp;
        amp *= 0.55;
        f *= 2;
      }
      h[y * n + x] = a;
      let b = 0;
      amp = 0.55;
      f = 4;
      for (let k = 0; k < 4; k++) {
        noise((x / n) * f + 7, (y / n) * f + 3, f, f, o);
        b += o[0] * amp;
        amp *= 0.5;
        f *= 2;
      }
      c[y * n + x] = b;
    }
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      data[i * 4] = clamp(0.5 + (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * 4) * 255;
      data[i * 4 + 1] = clamp(0.5 + (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * 4) * 255;
      data[i * 4 + 2] = clamp((h[i] - 0.55) * 1.7 + 0.5) * 255;
      data[i * 4 + 3] = clamp((c[i] - 0.52) * 1.6 + 0.5) * 255;
    }
  const t = new T.DataTexture(data, n, n);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** 64³ Perlin-Worley style volume for the raymarched clouds. */
export function makeNoise3D() {
  const n = 64, r = rng(5);
  const tab = new Float32Array(32 * 32 * 32);
  for (let i = 0; i < tab.length; i++) tab[i] = r();
  const value = (x: number, y: number, z: number, p: number) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    const u = smooth(0, 1, x - i), v = smooth(0, 1, y - j), w = smooth(0, 1, z - k);
    const at = (a: number, b: number, c: number) => tab[((c % p) * 32 + (b % p)) * 32 + (a % p)];
    return lerp(
      lerp(lerp(at(i, j, k), at(i + 1, j, k), u), lerp(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
      lerp(lerp(at(i, j, k + 1), at(i + 1, j, k + 1), u), lerp(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v),
      w
    );
  };
  const cells = 5;
  const pts = Array.from({ length: cells ** 3 }, () => [r(), r(), r()]);
  const worley = (x: number, y: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let best = 9;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const p = pts[((((k + c + cells) % cells) * cells + ((j + b + cells) % cells)) * cells) + ((i + a + cells) % cells)];
          const dx = i + a + p[0] - x, dy = j + b + p[1] - y, dz = k + c + p[2] - z;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < best) best = d;
        }
    return Math.sqrt(best);
  };
  const data = new Uint8Array(n * n * n);
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const fbm =
          value((x / n) * 4, (y / n) * 4, (z / n) * 4, 4) * 0.55 +
          value((x / n) * 8, (y / n) * 8, (z / n) * 8, 8) * 0.3 +
          value((x / n) * 16, (y / n) * 16, (z / n) * 16, 16) * 0.15;
        const w = 1 - worley((x / n) * cells, (y / n) * cells, (z / n) * cells);
        data[(z * n + y) * n + x] = clamp((fbm - 0.5) * 1.3 + w * 0.65 + 0.1) * 255;
      }
  const t = new T.Data3DTexture(data, n, n, n);
  t.format = T.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export const HN = 512;
export const WATER_Y = -1.3;
const heights = new Float32Array(HN * HN);

/**
 * Terrain with "erosion noise": each octave is damped where the accumulated slope is steep,
 * which carves ridges and smooth valley floors. Tiles along the road every PERIOD metres.
 */
export function makeHeightfield() {
  const noise = lattice(23), o = [0, 0, 0];
  for (let j = 0; j < HN; j++) {
    const z = ((j + 0.5) / HN) * PERIOD - PERIOD / 2;
    for (let i = 0; i < HN; i++) {
      const s = ((i + 0.5) / HN) * PERIOD;
      let h = 0, amp = 0.55, dx = 0, dz = 0, f = 5;
      for (let k = 0; k < 7; k++) {
        noise((s / PERIOD) * f, (z / PERIOD) * f + 11, f, 512, o);
        dx += o[1];
        dz += o[2];
        h += (amp * o[0]) / (1 + (dx * dx + dz * dz) * 0.55);
        amp *= 0.5;
        f *= 2;
      }
      const az = Math.abs(z);
      const rise = smooth(34, 210, az);
      let y = (h - 0.22) * (z < 0 ? 95 : 75) * rise;
      y += (h - 0.4) * 5 * smooth(25, 45, az);
      // lake on the right-hand side
      const lake = z > 0 ? smooth(30, 48, z) * (1 - smooth(190, 250, z)) * smooth(110, 190, s) * (1 - smooth(520, 600, s)) : 0;
      y = lerp(y, -4.5 + h * 1.5, lake);
      // flat city plain on the left
      const city = z < 0 ? smooth(380, 430, s) * (1 - smooth(690, 740, s)) * (1 - smooth(230, 290, az)) : 0;
      y = lerp(y, -0.2, city * smooth(22, 40, az));
      // road corridor and drainage ditch
      y = lerp(-0.12, y, smooth(22, 30, az));
      y -= 0.45 * Math.exp(-(((az - 23) / 2.2) ** 2));
      if (az < 19.5) y = -0.12;
      heights[j * HN + i] = y;
    }
  }
  const half = new Uint16Array(HN * HN);
  for (let i = 0; i < heights.length; i++) half[i] = T.DataUtils.toHalfFloat(heights[i]);
  const t = new T.DataTexture(half, HN, HN, T.RedFormat, T.HalfFloatType);
  t.wrapS = T.RepeatWrapping;
  t.wrapT = T.ClampToEdgeWrapping;
  t.magFilter = t.minFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function heightAt(s: number, z: number) {
  const x = (s / PERIOD) * HN - 0.5, y = ((z + PERIOD / 2) / PERIOD) * HN - 0.5;
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = ((i % HN) + HN) % HN, b = (a + 1) % HN;
  const c = clamp(j, 0, HN - 1), d = clamp(j + 1, 0, HN - 1);
  return lerp(lerp(heights[c * HN + a], heights[c * HN + b], u), lerp(heights[d * HN + a], heights[d * HN + b], u), v);
}

export const GLSL_HEIGHT = `
uniform sampler2D tHeight;
float terrainH(vec2 w){ return texture2D(tHeight, vec2(w.x/${PERIOD.toFixed(1)}, (w.y+${(PERIOD / 2).toFixed(1)})/${PERIOD.toFixed(1)})).r; }
`;
