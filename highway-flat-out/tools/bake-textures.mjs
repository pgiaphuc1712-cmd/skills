// Bakes tileable PBR texture maps (asphalt albedo/normal/roughness, grass albedo)
// as PNG files in .tex/ using only Node built-ins. build.py embeds them.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = new URL('../.tex/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// ---- PNG encoder -----------------------------------------------------------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(w, h, ch, pix) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = ch === 3 ? 2 : 0;
  const stride = w * ch, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(pix.buffer, pix.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- tileable noise (lattice wraps at `per`) -------------------------------
function hash(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vnoise(x, y, per, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const x0 = ((xi % per) + per) % per, y0 = ((yi % per) + per) % per;
  const x1 = (x0 + 1) % per, y1 = (y0 + 1) % per;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// u,v in [0,1); base lattice `per`; each octave doubles frequency (stays tileable)
function fbm(u, v, per, oct, s) {
  let sum = 0, amp = 0.5, tot = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u * per * f, v * per * f, per * f, s + i * 17);
    tot += amp; amp *= 0.5; f *= 2;
  }
  return sum / tot;
}
const clamp8 = (x) => (x < 0 ? 0 : x > 1 ? 255 : Math.round(x * 255));

// ---- asphalt --------------------------------------------------------------
function bakeAsphalt(N) {
  const H = new Float32Array(N * N), alb = new Uint8Array(N * N * 3), rough = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const base = fbm(u, v, 6, 5, 1);                 // broad mottling
    const fine = vnoise(u * 256, v * 256, 256, 7);   // fine grain
    const agg = vnoise(u * 96, v * 96, 96, 11);      // aggregate chips
    const crack = Math.abs(fbm(u, v, 4, 3, 23) - 0.5); // crack-like valleys
    H[i] = base * 0.5 + fine * 0.3 + agg * 0.2 - (crack < 0.02 ? 0.35 * (0.02 - crack) / 0.02 : 0);
    const chip = agg > 0.78 ? 0.16 : 0;
    const g = 0.085 + base * 0.05 + fine * 0.035 + chip - (crack < 0.02 ? 0.02 : 0);
    // lane paint: road ribbon spans 19.2 m (u 0..1 across), tile = 14 m along (v)
    const m = (u - 0.5) * 19.2;
    let paint = 0;
    for (const L of [-7.4, 7.4]) if (Math.abs(m - L) < 0.11) paint = 1;               // solid edge lines
    for (const L of [-3.7, 0, 3.7]) if (Math.abs(m - L) < 0.09 && v < 0.42) paint = 1; // dashed lane lines
    const gg = paint ? 0.6 + fine * 0.1 : g;
    alb[i * 3] = clamp8(gg * 1.02); alb[i * 3 + 1] = clamp8(gg); alb[i * 3 + 2] = clamp8(gg * 1.06);
    rough[i] = clamp8(0.62 + fbm(u, v, 8, 4, 31) * 0.3 + (chip ? -0.1 : 0));
  }
  const nrm = new Uint8Array(N * N * 3), k = 3.2 * N / 1024;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const hl = H[y * N + ((x - 1 + N) % N)], hr = H[y * N + ((x + 1) % N)];
    const hu = H[((y - 1 + N) % N) * N + x], hd = H[((y + 1) % N) * N + x];
    let nx = -(hr - hl) * k, ny = -(hd - hu) * k, nz = 1;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    nrm[i * 3] = clamp8(nx * 0.5 + 0.5); nrm[i * 3 + 1] = clamp8(ny * 0.5 + 0.5); nrm[i * 3 + 2] = clamp8(nz * 0.5 + 0.5);
  }
  return { alb, nrm, rough };
}

// ---- grass / dirt ----------------------------------------------------------
function bakeGrass(N) {
  const alb = new Uint8Array(N * N * 3);
  const dark = [0.13, 0.17, 0.07], lite = [0.27, 0.30, 0.13], dirt = [0.22, 0.19, 0.12];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const t = fbm(u, v, 8, 5, 41);
    const blade = vnoise(u * 512, v * 512, 512, 43);
    const d = Math.max(0, fbm(u, v, 5, 3, 47) - 0.55) * 2.2; // dirt patches
    for (let c = 0; c < 3; c++) {
      const g = dark[c] + (lite[c] - dark[c]) * t + (blade - 0.5) * 0.06;
      alb[i * 3 + c] = clamp8(g + (dirt[c] - g) * Math.min(1, d));
    }
  }
  return { alb };
}

const t0 = Date.now();
const A = bakeAsphalt(2048);
writeFileSync(OUT + 'asphalt_albedo.png', png(2048, 2048, 3, A.alb));
writeFileSync(OUT + 'asphalt_normal.png', png(2048, 2048, 3, A.nrm));
const R = new Uint8Array(1024 * 1024);
for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) R[y * 1024 + x] = A.rough[(y * 2) * 2048 + x * 2];
writeFileSync(OUT + 'asphalt_rough.png', png(1024, 1024, 3, (() => { const o = new Uint8Array(1024 * 1024 * 3); for (let i = 0; i < R.length; i++) { o[i*3]=o[i*3+1]=o[i*3+2]=R[i]; } return o; })()));
const G = bakeGrass(2048);
writeFileSync(OUT + 'grass_albedo.png', png(2048, 2048, 3, G.alb));
console.log('baked in', Date.now() - t0, 'ms');
