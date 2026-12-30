// Shared helpers: seeded RNG, tileable value-noise / fBm / ridged noise,
// canvas textures. Everything procedural — the game ships no texture files.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export const deg = (r) => (r * 180) / Math.PI;

// Deterministic PRNG (mulberry32) — same world every load.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer lattice hash -> [0,1). Deterministic across platforms.
function hash2(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t) { return t * t * (3 - 2 * t); }

// Plain (non-tiling) value noise.
export function valueNoise(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fade(fx), v = fade(fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm(x, y, octaves = 4, seed = 0) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * f, y * f, seed + i * 101);
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / norm; // 0..1
}

// Ridged multifractal — sharp mountain crests.
export function ridged(x, y, octaves = 4, seed = 0) {
  let sum = 0, amp = 0.55, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise(x * f, y * f, seed + i * 77) * 2 - 1);
    sum += amp * n * n; norm += amp; amp *= 0.52; f *= 2.11;
  }
  return sum / norm;
}

// Tileable variant: lattice wraps every `period` cells (period must grow with octaves).
function valueNoiseTiled(x, y, period, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fade(fx), v = fade(fy);
  const W = (a) => ((a % period) + period) % period;
  const a = hash2(W(ix), W(iy), seed), b = hash2(W(ix + 1), W(iy), seed);
  const c = hash2(W(ix), W(iy + 1), seed), d = hash2(W(ix + 1), W(iy + 1), seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
export function fbmTiled(u, v, baseCells, octaves = 4, seed = 0) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const cells = baseCells * (1 << i);
    sum += amp * valueNoiseTiled(u * cells, v * cells, cells, seed + i * 101);
    norm += amp; amp *= 0.5;
  }
  return sum / norm;
}

// RGBA noise texture for GPU shaders (clouds / displacement / POM height).
// R = broad fBm, G = finer fBm offset domain, B = ridged, A = detail fBm.
export function makeNoiseTexture(size = 256, seed = 7) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, i = (y * size + x) * 4;
      data[i] = clamp01(fbmTiled(u, v, 4, 4, seed) * 1.15 - 0.06) * 255;
      data[i + 1] = clamp01(fbmTiled(u + 0.31, v + 0.17, 8, 4, seed + 5)) * 255;
      data[i + 2] = clamp01(Math.pow(1 - Math.abs(fbmTiled(u + 0.73, v + 0.41, 6, 4, seed + 9) * 2 - 1), 1.5)) * 255;
      data[i + 3] = clamp01(fbmTiled(u + 0.53, v + 0.83, 16, 3, seed + 13)) * 255;
    }
  }
  return data;
}

// ---------- canvas texture helpers (filled in once DOM exists) ----------
export function canvasTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE_Texture(c);
  if (opts.srgb !== false) t.colorSpace = THREE_SRGB;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE_RepeatWrapping; }
  if (opts.aniso) t.anisotropy = opts.aniso;
  return t;
}
// indirection so util.js needs no three import at module top for pure-logic tests
let THREE_Texture = null, THREE_SRGB = null, THREE_RepeatWrapping = null;
export function bindThree(THREE) {
  THREE_Texture = THREE.CanvasTexture;
  THREE_SRGB = THREE.SRGBColorSpace;
  THREE_RepeatWrapping = THREE.RepeatWrapping;
}

// Soft radial sprite (smoke / glow). RGBA white with alpha falloff + blotches.
export function softSpriteTexture(size = 128, seed = 3) {
  const rnd = mulberry32(seed);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = size * (0.3 + rnd() * 0.4), y = size * (0.3 + rnd() * 0.4);
    const r = size * (0.12 + rnd() * 0.22);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  const t = new THREE_Texture(c);
  return t;
}
