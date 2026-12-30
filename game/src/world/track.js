import * as THREE from 'three';

// Arc-length parameterised centreline. Lateral offset is positive to the RIGHT of travel
// (right = forward x up, matching three.js camera conventions).
export class Track {
  constructor(points, { closed = false, step = 2 } = {}) {
    this.closed = closed;
    this.pts = points;          // THREE.Vector3[] at roughly uniform spacing
    this.n = points.length;
    this.cum = new Float32Array(this.n);
    for (let i = 1; i < this.n; i++) this.cum[i] = this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]);
    this.length = this.cum[this.n - 1] + (closed ? this.pts[this.n - 1].distanceTo(this.pts[0]) : 0);
    this.step = this.length / (this.n - 1);
  }
  wrap(s) { if (!this.closed) return Math.max(0, Math.min(this.length, s)); const L = this.length; return ((s % L) + L) % L; }
  indexAt(s) { return Math.min(this.n - 1, Math.max(0, Math.round(this.wrap(s) / this.step))); }
  pointAt(s, out = new THREE.Vector3()) {
    const t = this.wrap(s) / this.step;
    const i = Math.min(this.n - 2, Math.floor(t)), f = t - i;
    return out.copy(this.pts[i]).lerp(this.pts[i + 1], f);
  }
  tangentAt(s, out = new THREE.Vector3()) {
    const a = this.indexAt(s - 3), b = this.indexAt(s + 3);
    out.subVectors(this.pts[b], this.pts[a]);
    out.y = 0;
    return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 0, 1);
  }
  headingAt(s) { const t = this.tangentAt(s); return Math.atan2(t.z, t.x); }
  // right-hand lateral unit vector in XZ
  rightAt(s, out = new THREE.Vector3()) { const t = this.tangentAt(s); return out.set(-t.z, 0, t.x); }
  // nearest sample to a world point, using a hint index for speed on looping tracks
  nearest(x, z, hintS = null) {
    let best = -1, bd = Infinity;
    let lo = 0, hi = this.n - 1;
    if (hintS !== null && this.closed) { /* full search keeps it robust on loops */ }
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[i];
      const dx = p.x - x, dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    const i = best;
    const a = this.pts[Math.max(0, i - 1)], b = this.pts[Math.min(this.n - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const px = this.pts[i].x, pz = this.pts[i].z;
    const lat = (x - px) * -tz + (z - pz) * tx;       // dot with right = (-tz, tx)
    const along = (x - px) * tx + (z - pz) * tz;
    return { s: this.cum[i] + along, lat, dist: Math.sqrt(bd), index: i };
  }
}

// Closed highway ring around the city with gentle sweepers.
export function makeHighway() {
  const ctrl = [];
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const r = 1250 + 260 * Math.sin(3 * a + 0.4) + 140 * Math.cos(5 * a) + 90 * Math.sin(2 * a + 1.1);
    ctrl.push(new THREE.Vector3(Math.cos(a) * r * 1.25, 0, Math.sin(a) * r));
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  const pts = curve.getSpacedPoints(4800);
  return new Track(pts, { closed: true });
}

// Canyon: descending winding road along +X. Road height and centreline are analytic in x.
export const CANYON = {
  x0: -1500, x1: 1500, step: 2,
  roadY: x => 250 - 0.082 * (x + 1500),       // ~8 % average downhill, 0..250 m
  centreZ: x => 150 * Math.sin(x / 230) + 70 * Math.sin(x / 97 + 1.3) - 40,
  halfWidth: 4.6,
  cliffU: 8.0,                                 // lateral distance to sheer drop (right side)
};
export function makeCanyon() {
  const pts = [];
  for (let x = CANYON.x0; x <= CANYON.x1; x += CANYON.step) pts.push(new THREE.Vector3(x, CANYON.roadY(x), CANYON.centreZ(x)));
  return new Track(pts, { closed: false });
}
