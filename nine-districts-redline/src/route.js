// Route generation: a deterministic, hand-tuned city circuit built from a
// curvature schedule per district, plus all of the road geometry that the
// player actually drives on.

import * as THREE from 'three';
import { DISTRICTS } from './config.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STEP = 2; // metres between samples
const GAP_LENGTH = 130; // finale gap, metres
const GAP_DROP = 6; // landing platform height below the ramp lip
const RAMP_LENGTH = 34;
const RAMP_RISE = 3.4;

export class Route {
  constructor(seed = 20260421) {
    this.seed = seed;
    this.samples = [];
    this.districts = [];
    this._build();
  }

  _build() {
    const rng = mulberry32(this.seed);
    const s = this.samples;
    let x = 0;
    let z = 0;
    let y = 0;
    let heading = 0;
    let dist = 0;

    const push = (sx, sz, sy, sh, sd, halfWidth, district, flags) => {
      const dir = new THREE.Vector3(Math.sin(sh), 0, Math.cos(sh));
      const right = new THREE.Vector3(dir.z, 0, -dir.x);
      s.push({
        p: new THREE.Vector3(sx, sy, sz),
        dir,
        right,
        heading: sh,
        s: sd,
        halfWidth,
        district,
        bank: flags.bank || 0,
        gap: flags.gap || false,
        ramp: flags.ramp || false,
      });
    };

    DISTRICTS.forEach((d, di) => {
      const startS = dist;
      // curvature schedule
      const amp1 = 0.0034 + rng() * 0.0032;
      const amp2 = 0.0016 + rng() * 0.0024;
      const f1 = 1.4 + rng() * 1.9;
      const f2 = 3.2 + rng() * 2.6;
      const p1 = rng() * Math.PI * 2;
      const p2 = rng() * Math.PI * 2;
      const bias = (rng() * 2 - 1) * 0.0022;
      const isFinale = di === DISTRICTS.length - 1;
      const driveLength = d.length - (isFinale ? GAP_LENGTH + RAMP_LENGTH + 120 : 0);

      const baseHeading = heading;
      for (let t = 0; t < driveLength; t += STEP) {
        const u = t / d.length;
        // seal approach + district entry are straight so the seal reads clean
        const eIn = Math.min(1, t / 45);
        const eOut = Math.min(1, (driveLength - t) / 90);
        const ease = smoothstep(eIn) * smoothstep(eOut);
        let k =
          (Math.sin(u * f1 * Math.PI * 2 + p1) * amp1 +
            Math.sin(u * f2 * Math.PI * 2 + p2) * amp2 +
            bias) *
          ease;
        k = clamp(k, -0.0085, 0.0085);
        // keep the route generally heading +Z so it can never fold into itself
        const nextHeading = heading + k * STEP;
        if (Math.abs(nextHeading) > 1.02) {
          k = 0;
        }
        heading += k * STEP;
        x += Math.sin(heading) * STEP;
        z += Math.cos(heading) * STEP;
        // smooth, slope-continuous climb between the district's two heights
        y = lerp(d.height0, d.height1, smoothstep(t / driveLength));
        const bank = -k * 240; // visual banking into the corner
        dist += STEP;
        push(x, z, y, heading, dist, d.width / 2, di, { bank });
      }

      if (isFinale) {
        // ---- ramp + gap + landing platform ----
        const rampH = d.height1;
        // flat run-up
        for (let t = 0; t < 120; t += STEP) {
          x += Math.sin(heading) * STEP;
          z += Math.cos(heading) * STEP;
          dist += STEP;
          push(x, z, rampH, heading, dist, d.width / 2, di, {});
        }
        // the ramp itself
        for (let t = 0; t < RAMP_LENGTH; t += STEP) {
          const r = t / RAMP_LENGTH;
          x += Math.sin(heading) * STEP;
          z += Math.cos(heading) * STEP;
          dist += STEP;
          push(x, z, rampH + RAMP_RISE * r * r, heading, dist, d.width / 2, di, { ramp: true });
        }
        const lipY = rampH + RAMP_RISE;
        // the void
        for (let t = 0; t < GAP_LENGTH; t += STEP) {
          x += Math.sin(heading) * STEP;
          z += Math.cos(heading) * STEP;
          dist += STEP;
          push(x, z, lipY - GAP_DROP, heading, dist, d.width / 2, di, { gap: true });
        }
        // landing platform + finishing straight
        for (let t = 0; t < 420; t += STEP) {
          x += Math.sin(heading) * STEP;
          z += Math.cos(heading) * STEP;
          dist += STEP;
          push(x, z, lipY - GAP_DROP, heading, dist, d.width / 2, di, {});
        }
      }

      this.districts.push({
        index: di,
        data: d,
        startS,
        endS: dist,
        driveLength,
        meta: { baseHeading },
      });
    });

    this.length = dist;
    // cumulative bounds used by the spatial query
    this.finishS = this.districts[this.districts.length - 1].endS - 180;
    this.rampS = this.districts[this.districts.length - 1].endS - GAP_LENGTH - 420;
  }

  districtAt(s) {
    for (let i = this.districts.length - 1; i >= 0; i--) {
      if (s >= this.districts[i].startS) return this.districts[i];
    }
    return this.districts[0];
  }

  sampleAt(s) {
    const i = clamp(Math.round(s / STEP), 0, this.samples.length - 1);
    return this.samples[i];
  }

  // nearest sample to a world point; `hint` is the previous index so the search
  // stays local and cheap (a full scan is only used for respawns)
  nearest(x, z, hint = -1) {
    const s = this.samples;
    let best = -1;
    let bestD = Infinity;
    if (hint >= 0) {
      const from = Math.max(0, hint - 26);
      const to = Math.min(s.length - 1, hint + 46);
      for (let i = from; i <= to; i++) {
        const dx = x - s[i].p.x;
        const dz = z - s[i].p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) {
          bestD = d2;
          best = i;
        }
      }
      // if we somehow left the neighbourhood, fall through to a coarse scan
      if (bestD < 90 * 90) return this._describe(best, x, z);
    }
    for (let i = 0; i < s.length; i += 4) {
      const dx = x - s[i].p.x;
      const dz = z - s[i].p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
    const from = Math.max(0, best - 6);
    const to = Math.min(s.length - 1, best + 6);
    for (let i = from; i <= to; i++) {
      const dx = x - s[i].p.x;
      const dz = z - s[i].p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
    return this._describe(best, x, z);
  }

  _describe(i, x, z) {
    const smp = this.samples[i];
    const dx = x - smp.p.x;
    const dz = z - smp.p.z;
    const lateral = dx * smp.right.x + dz * smp.right.z;
    return { index: i, sample: smp, lateral, s: smp.s, distance: Math.hypot(dx, dz) };
  }

  // ---------------- geometry ----------------

  build(scene, quality) {
    this.group = new THREE.Group();
    this.group.name = 'route';
    scene.add(this.group);

    this.districts.forEach((d) => this._buildDistrictRoad(d));

    // start podium markings + finish line
    this._buildFinishGate();
  }

  _buildDistrictRoad(d) {
    const di = d.index;
    const data = d.data;
    const samples = this.samples.filter((s) => s.district === di);
    const surface = [];
    const kerb = [];
    const rail = [];
    const neon = [];

    const vRepeat = 6; // metres of road per texture tile

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (a.gap || b.gap) {
        // nothing to draw in the void; still draw the ramp lip face
        continue;
      }
      const aw = a.halfWidth;
      const bw = b.halfWidth;
      const bankA = a.ramp ? 0 : a.bank;
      const upA = new THREE.Vector3(0, 1, 0);
      const rightA = a.right.clone().applyAxisAngle(a.dir, bankA).multiplyScalar(aw);
      const rightB = b.right.clone().applyAxisAngle(b.dir, b.bank).multiplyScalar(bw);
      const upB = upA;

      const aL = a.p.clone().addScaledVector(rightA, -1);
      const aR = a.p.clone().addScaledVector(rightA, 1);
      const bL = b.p.clone().addScaledVector(rightB, -1);
      const bR = b.p.clone().addScaledVector(rightB, 1);

      const va = a.s / vRepeat;
      const vb = b.s / vRepeat;
      // road: two triangles, uv across the width
      surface.push(
        aL.x, aL.y, aL.z, 0, va,
        aR.x, aR.y, aR.z, 1, va,
        bR.x, bR.y, bR.z, 1, vb,
        aL.x, aL.y, aL.z, 0, va,
        bR.x, bR.y, bR.z, 1, vb,
        bL.x, bL.y, bL.z, 0, vb,
      );

      // kerbs: raised strips at both edges
      const kerbW = 1.15;
      const kerbH = 0.16;
      for (const side of [-1, 1]) {
        const aIn = a.p.clone().addScaledVector(a.right, side * (aw - kerbW));
        const aOut = a.p.clone().addScaledVector(a.right, side * aw).setY(a.p.y + kerbH);
        const bIn = b.p.clone().addScaledVector(b.right, side * (bw - kerbW));
        const bOut = b.p.clone().addScaledVector(b.right, side * bw).setY(b.p.y + kerbH);
        const vk = a.s / 4;
        kerb.push(
          aIn.x, aIn.y, aIn.z, 0, vk,
          aOut.x, aOut.y, aOut.z, 1, vk,
          bOut.x, bOut.y, bOut.z, 1, vk,
          aIn.x, aIn.y, aIn.z, 0, vk,
          bOut.x, bOut.y, bOut.z, 1, vk,
          bIn.x, bIn.y, bIn.z, 0, vk,
        );

        // low barrier wall outside the kerb
        const wallH = 0.95;
        const aBase = a.p.clone().addScaledVector(a.right, side * (aw + 0.45));
        const bBase = b.p.clone().addScaledVector(b.right, side * (bw + 0.45));
        const aTop = aBase.clone().setY(aBase.y + wallH);
        const bTop = bBase.clone().setY(bBase.y + wallH);
        rail.push(
          aBase.x, aBase.y, aBase.z, 0, va,
          bBase.x, bBase.y, bBase.z, 0, vb,
          bTop.x, bTop.y, bTop.z, 1, vb,
          aBase.x, aBase.y, aBase.z, 0, va,
          bTop.x, bTop.y, bTop.z, 1, vb,
          aTop.x, aTop.y, aTop.z, 1, va,
        );
        // emissive strip along the top of the barrier
        const aGlow = aTop.clone().setY(aTop.y + 0.02);
        const bGlow = bTop.clone().setY(bTop.y + 0.02);
        neon.push(
          aGlow.x, aGlow.y, aGlow.z, 0, va,
          bGlow.x, bGlow.y, bGlow.z, 0, vb,
          aGlow.x, aGlow.y - 0.22, aGlow.z, 1, va,
          bGlow.x, bGlow.y - 0.22, bGlow.z, 1, vb,
          bGlow.x, bGlow.y, bGlow.z, 0, vb,
          bGlow.x, bGlow.y - 0.22, bGlow.z, 1, vb,
        );
      }
    }

    const mkMesh = (arr, material) => {
      const g = geometryFromInterleaved(arr);
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    };

    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTexture(data, this.districts.length),
      roughnessMap: roadRoughnessTexture(),
      roughness: 0.34,
      metalness: 0.3,
      color: 0xffffff,
      envMapIntensity: 1.55,
    });
    mkMesh(surface, roadMat);

    const kerbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(data.neon[1]).multiplyScalar(0.16),
      roughness: 0.78,
      metalness: 0.12,
      emissive: new THREE.Color(data.neon[0]).multiplyScalar(0.03),
    });
    mkMesh(kerb, kerbMat);

    const railMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e26,
      roughness: 0.55,
      metalness: 0.5,
    });
    mkMesh(rail, railMat);

    const neonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(data.neon[0]).multiplyScalar(1.6),
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    mkMesh(neon, neonMat);

    const vergeMat = new THREE.MeshStandardMaterial({
      color: 0x0a0c11,
      roughness: 0.85,
      metalness: 0.0,
    });

    // ramp face under the lip so the jump reads as a launch ramp
    const rampSamples = samples.filter((s) => s.ramp);
    if (rampSamples.length) {
      const lip = rampSamples[rampSamples.length - 1];
      const g = new THREE.BoxGeometry(lip.halfWidth * 2 + 1, 1, RAMP_LENGTH);
      const m = new THREE.Mesh(
        g,
        new THREE.MeshStandardMaterial({
          color: 0x2a2f38,
          metalness: 0.6,
          roughness: 0.5,
          emissive: new THREE.Color(data.glow).multiplyScalar(0.25),
        }),
      );
      const first = rampSamples[0];
      m.position.copy(first.p).lerp(lip.p, 0.5);
      m.position.y -= 1.6;
      m.rotation.y = lip.heading;
      m.rotation.x = -Math.atan2(RAMP_RISE, RAMP_LENGTH);
      m.scale.y = RAMP_RISE;
      m.castShadow = true;
      this.group.add(m);
    }
  }

  _buildFinishGate() {
    const d = this.districts[this.districts.length - 1];
    const smp = this.sampleAt(this.finishS);
    const g = new THREE.Group();
    g.position.copy(smp.p);
    g.rotation.y = smp.heading;
    const w = smp.halfWidth * 2 + 2;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x0d0f14, metalness: 0.7, roughness: 0.35 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe6b0, toneMapped: false });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.1, 12, 1.1), postMat);
      post.position.set((side * w) / 2, 6, 0);
      post.castShadow = true;
      g.add(post);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 12, 0.16), glowMat);
      strip.position.set((side * w) / 2, 6, 0.6);
      g.add(strip);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 1.6, 1.2), postMat);
    beam.position.y = 11.4;
    g.add(beam);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(w - 1, 1.1), glowMat);
    banner.position.set(0, 11.4, 0.66);
    g.add(banner);
    this.finishGate = g;
    this.group.add(g);
  }
}


// Road strips are built as interleaved [x,y,z,u,v] tuples; split them properly.
export function geometryFromInterleaved(arr) {
  const n = Math.floor(arr.length / 5);
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = arr[i * 5];
    pos[i * 3 + 1] = arr[i * 5 + 1];
    pos[i * 3 + 2] = arr[i * 5 + 2];
    uv[i * 2] = arr[i * 5 + 3];
    uv[i * 2 + 1] = arr[i * 5 + 4];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// densely pack a road surface texture: asphalt, painted edges, dashed centre
function roadTexture(data, districtCount) {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0b0d11';
  ctx.fillRect(0, 0, w, h);
  // asphalt noise
  for (let i = 0; i < 22000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const v = 12 + Math.random() * 26;
    ctx.fillStyle = `rgba(${v + 8},${v + 9},${v + 12},${0.25 + Math.random() * 0.4})`;
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  // long wet streaks (fake reflections stripes)
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * w;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, `rgba(${120 + Math.random() * 80},${140 + Math.random() * 80},${180 + Math.random() * 60},0.05)`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 1 + Math.random() * 3, h);
  }
  const accent = new THREE.Color(data.neon[1]).getStyle();
  // edge lines
  ctx.fillStyle = 'rgba(232,238,248,0.72)';
  ctx.fillRect(w * 0.045, 0, 4, h);
  ctx.fillRect(w * 0.955 - 4, 0, 4, h);
  // coloured inner edge (district identity)
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(w * 0.045 + 7, 0, 2, h);
  ctx.fillRect(w * 0.955 - 9, 0, 2, h);
  ctx.globalAlpha = 1;
  // darker polished tyre paths
  for (const u of [0.27, 0.4, 0.6, 0.73]) {
    const g2 = ctx.createLinearGradient(w * (u - 0.05), 0, w * (u + 0.05), 0);
    g2.addColorStop(0, 'rgba(0,0,0,0)');
    g2.addColorStop(0.5, 'rgba(0,0,0,0.5)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(w * (u - 0.05), 0, w * 0.1, h);
  }
  // lane dashes
  ctx.fillStyle = 'rgba(226,232,242,0.42)';
  for (const u of [0.34, 0.66]) {
    for (let y = 12; y < h; y += 74) ctx.fillRect(w * u - 2, y, 4, 40);
  }
  // dashed centre line
  ctx.fillStyle = 'rgba(228,234,244,0.5)';
  for (let y = 0; y < h; y += 64) ctx.fillRect(w / 2 - 2, y, 4, 34);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roadRoughnessTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5a5a5a';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    ctx.fillStyle = `rgba(${20 + Math.random() * 60},${20 + Math.random() * 60},${20 + Math.random() * 60},0.5)`;
    ctx.fillRect(x, 0, 1 + Math.random() * 4, 256);
  }
  // puddles = dark = smooth
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 8 + Math.random() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(20,20,20,0.95)');
    g.addColorStop(1, 'rgba(140,140,140,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
export function lerp(a, b, t) {
  return a + (b - a) * t;
}
export function smoothstep(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}
