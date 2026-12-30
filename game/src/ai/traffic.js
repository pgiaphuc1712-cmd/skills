import * as THREE from 'three';
import { BoxCars } from './cars.js';
import { mulberry32, clamp } from '../util.js';

// Ambient highway traffic on the loop (Intelligent-Driver-Model style following, lane changes avoided).
const PALETTE = [0xd8dce4, 0x1b1f2a, 0x9aa3b2, 0x6b1f2a, 0x2a4a6b, 0xe7e1d2, 0x3a3f4a, 0xb37a2e];
export class Traffic {
  constructor(scene, track, capacity, seed = 7) {
    this.track = track;
    this.rnd = mulberry32(seed);
    this.cars = [];
    this.box = new BoxCars(scene, capacity, { color: 0xffffff });
    this.capacity = capacity;
    for (let i = 0; i < capacity; i++) {
      const lane = (this.rnd() < 0.5 ? -1 : 1) * (1.85 + (this.rnd() < 0.5 ? 0 : 3.7));
      this.cars.push({ s: this.rnd() * track.length, v: 22 + this.rnd() * 8, lane, col: new THREE.Color(PALETTE[i % PALETTE.length]), dead: false, hit: 0 });
    }
    this.box.setCount(capacity);
    this.active = capacity;
  }
  setActive(n) { this.active = Math.min(n, this.capacity); this.box.setCount(this.active); }
  update(dt, playerS, playerPos) {
    const L = this.track.length;
    let nearest = Infinity;
    const sorted = this.cars.slice(0, this.active).sort((a, b) => a.s - b.s);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      // leader in same lane (approx: same lane sign)
      let gap = Infinity, lv = 0;
      for (let j = 0; j < sorted.length; j++) {
        if (j === i) continue;
        const o = sorted[j];
        if (Math.sign(o.lane) !== Math.sign(c.lane)) continue;
        let d = o.s - c.s; if (d < 0) d += L;
        if (d < gap) { gap = d; lv = o.v; }
      }
      // Intelligent Driver Model: free-road term + interaction term with the leader in the same lane
      const v0 = 30 + (c.lane > 0 ? 0 : 0), s0 = 8, T = 1.4, a = 1.2, b = 1.8;
      const gapEff = Math.max(gap - 4.6, 0.5);
      const dv = c.v - lv;
      const sStar = s0 + Math.max(0, c.v * T + (c.v * dv) / (2 * Math.sqrt(a * b)));
      const acc = a * (1 - Math.pow(c.v / v0, 4) - Math.pow(sStar / gapEff, 2));
      c.v = clamp(c.v + acc * dt, 3, 38);
      c.s = (c.s + c.v * dt) % L;
    }
    // place instances (world)
    let n = 0;
    for (let i = 0; i < this.active; i++) {
      const c = this.cars[i];
      const p = this.track.pointAt(c.s);
      const t = this.track.tangentAt(c.s);
      const r = this.track.rightAt(c.s);
      const x = p.x + r.x * c.lane, z = p.z + r.z * c.lane;
      const heading = Math.atan2(t.x, t.z);
      this.box.place(n, x, 0.02, z, heading, c.col);
      const d = Math.hypot(x - playerPos.x, z - playerPos.z);
      if (d < nearest) nearest = d;
      n++;
    }
    this.box.commit();
    return nearest;
  }
  // returns list of cars within radius of point (world)
  nearbyWorld(x, z, r) {
    const out = [];
    for (let i = 0; i < this.active; i++) {
      const c = this.cars[i];
      const p = this.track.pointAt(c.s); const rt = this.track.rightAt(c.s);
      const cx = p.x + rt.x * c.lane, cz = p.z + rt.z * c.lane;
      if (Math.hypot(cx - x, cz - z) < r) out.push({ idx: i, x: cx, z: cz, s: c.s, car: c });
    }
    return out;
  }
  dispose() { this.box.dispose(); }
}
