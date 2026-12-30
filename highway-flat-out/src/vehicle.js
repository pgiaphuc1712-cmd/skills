// Arcade vehicle model with three handling classes, nitrous, speedbreaker,
// drift scoring with auto counter-steer, and simple highway traffic.
//
// Frame convention: forward f = (sin h, cos h), right R = (cos h, -sin h),
// body velocity = vy * f + vx * R, yaw rate r = dh/dt (positive = turn right).
//   vy' = a_long + r * vx          vx' = -r * vy - grip * vx
// so a steady turn produces lateral slip automatically and grip sets how much.
import { clamp, clamp01 } from './util.js';
import { ROAD_HALF, LANE_W } from './track.js';

export const CLASSES = {
  TUNER:  { label: 'TUNER',  note: 'light, sharp turn-in, planted',  mass: 1250, grip: 1.55, accel: 9.0,  drag: 0.00026, steer: 1.05, rearLoss: 0.0,  driftGrip: 0.55 },
  MUSCLE: { label: 'MUSCLE', note: 'huge torque, loose rear on throttle', mass: 1780, grip: 1.10, accel: 12.0, drag: 0.00034, steer: 0.85, rearLoss: 0.55, driftGrip: 0.50 },
  EXOTIC: { label: 'EXOTIC', note: 'balanced grip-to-drift, top speed', mass: 1480, grip: 1.30, accel: 10.2, drag: 0.00020, steer: 0.95, rearLoss: 0.15, driftGrip: 0.70 },
};

// Handling class and power train per collection car (engine sound + behaviour).
export const CAR_CLASS = {
  lumen: 'TUNER', vane: 'TUNER', aeris: 'TUNER', sola: 'TUNER', vesper: 'TUNER',
  tidewater: 'MUSCLE', tamarack: 'MUSCLE', strata: 'MUSCLE',
  noctis: 'EXOTIC', forma: 'EXOTIC', regalia: 'EXOTIC',
};
export const POWERTRAIN = {
  tidewater: 'turbo', vesper: 'turbo', noctis: 'turbo', strata: 'turbo',
  tamarack: 'super', regalia: 'super',
  lumen: 'ev',
  vane: 'na', aeris: 'na', sola: 'na', forma: 'na',
};

export const WHEELBASE = 2.7;
export const NITRO_BOTTLES = 3;
export const NITRO_BURST = 2.2;      // seconds per bottle
export const SB_MAX = 6.0;           // speedbreaker seconds

export class CarPhys {
  constructor(id, topKmh, handlingOverride = null) {
    this.id = id;
    this.cls = CLASSES[handlingOverride || CAR_CLASS[id] || 'EXOTIC'];
    this.clsKey = handlingOverride || CAR_CLASS[id] || 'EXOTIC';
    this.powertrain = POWERTRAIN[id] || 'na';
    this.topMS = topKmh / 3.6;
    this.x = 0; this.z = 0; this.y = 0; this.h = 0;
    this.vx = 0; this.vy = 0; this.r = 0;
    this.s = 0; this.lat = 0; this.offroad = false;
    this.steerAng = 0;           // visual steering wheel angle (rad)
    this.nitroCharges = NITRO_BOTTLES; this.nitroT = 0;
    this.sbLeft = SB_MAX; this.sbActive = false;
    this.driftMode = false;
    this.score = 0; this.driftScore = 0; this.drifting = false;
    this.topSpeed = 0; this.distance = 0;
    this.gripNow = this.cls.grip;
    this.rpm = 0.2; this.gear = 1;
  }

  get speedMS() { return Math.hypot(this.vx, this.vy); }
  get kmh() { return this.speedMS * 3.6; }
  get beta() { return Math.atan2(this.vx, Math.max(0.1, this.vy)); }

  // one fixed substep. input: {throttle, brake, steer(-1..1, +right), nitro, sb}
  step(dt, input) {
    const c = this.cls;
    const sbOn = input.sb && this.sbLeft > 0;
    this.sbActive = sbOn;
    this.sbLeft = clamp(this.sbLeft + (sbOn ? -dt : dt * 0.12), 0, SB_MAX);
    // world time slows to 0.4x while speedbreaker is held
    const td = dt * (sbOn ? 0.4 : 1);

    // nitrous: start a burst from a bottle
    if (input.nitro && this.nitroT <= 0 && this.nitroCharges > 0 && this.vy > 8) {
      this.nitroCharges--; this.nitroT = NITRO_BURST;
      this.onNitroStart?.();
    }
    if (this.nitroT > 0) this.nitroT -= td;
    const nitro = this.nitroT > 0;

    const vy = this.vy, vx = this.vx;
    const speed = Math.hypot(vx, vy);
    // downforce: lateral grip rises with speed (high aero efficiency)
    let g = c.grip * (1 + 0.55 * Math.min(1, (speed / 40) ** 2));
    if (c.clsKey === 'EXOTIC') g *= 1.1;
    if (this.offroad) g *= 0.55;
    if (sbOn) g *= 2.0;                       // speedbreaker doubles grip
    // power oversteer: muscle rear lets go under throttle
    if (c.rearLoss > 0 && input.throttle > 0.5 && speed < 60) g *= 1 - c.rearLoss * input.throttle * 0.6;
    const beta = Math.atan2(vx, Math.max(0.1, vy));
    if (this.driftMode && Math.abs(beta) > 0.12 && speed > 12) g *= c.driftGrip;
    this.gripNow = g;

    // steering: bicycle-style yaw target, countersteer assist in drift mode
    let steer = clamp(input.steer, -1, 1);
    if (this.driftMode && Math.abs(beta) > 0.08 && speed > 12) steer += clamp(vx * 0.12, -0.35, 0.35);
    steer = clamp(steer, -1, 1);
    const delta = steer * 0.55 * (1 - 0.42 * Math.min(1, speed / 55)) * c.steer;
    const rt = (vy * Math.tan(delta)) / WHEELBASE;
    const yawLag = clamp01(td * 9);
    this.r += (rt - this.r) * yawLag;
    this.steerAng += (steer * 0.6 - this.steerAng) * clamp01(td * 12);

    // longitudinal: engine (power falls off near top speed), brakes, drag, rolling
    const topNow = this.topMS * (nitro ? 1.12 : 1) * (this.offroad ? 0.8 : 1);
    let a = 0;
    if (input.throttle > 0) {
      const f = Math.max(0, 1 - (Math.max(0, vy) / topNow) ** 2.1);
      a += input.throttle * c.accel * (c.accel / 10.0) * f * (c.clsKey === 'MUSCLE' && vy < 25 ? 1.12 : 1);
    }
    if (nitro) a += 14 * (c.clsKey === 'MUSCLE' ? 0.8 : 1);
    if (input.brake > 0) a -= input.brake * 13 * (sbOn ? 1.25 : 1);   // speedbreaker adds bite
    a -= c.drag * vy * Math.abs(vy) * 1.0;
    a -= 0.12 * Math.sign(vy);
    // engine braking when off throttle
    if (input.throttle <= 0 && input.brake <= 0) a -= 0.9;
    // grip: lateral velocity bleeds off, and rotation moves velocity between axes
    const ay = a + this.r * vx;
    const ax = -this.r * vy - g * vx;
    this.vy += ay * td;
    this.vx += ax * td;
    if (this.vy < -6) this.vy = -6;           // no real reverse at speed
    this.speedAbs = Math.hypot(this.vx, this.vy);
    this.drifting = Math.abs(beta) > 0.14 && this.speedAbs > 12;

    // rpm + gear for the engine model (cosmetic, drives audio and HUD)
    const ratio = clamp01(this.speedMS / this.topMS);
    this.gear = Math.min(6, 1 + Math.floor(ratio * 6 + 0.001));
    this.rpm = clamp01(0.18 + (ratio * 6 % 1) * 0.72 + input.throttle * 0.1);
  }

  // integrate position (world units)
  move(dt) {
    const f = [Math.sin(this.h), Math.cos(this.h)], R = [Math.cos(this.h), -Math.sin(this.h)];
    const wx = this.vy * f[0] + this.vx * R[0], wz = this.vy * f[1] + this.vx * R[1];
    this.x += wx * dt; this.z += wz * dt;
    this.h += this.r * dt;
    this.distance += Math.hypot(wx, wz) * dt;
    this.topSpeed = Math.max(this.topSpeed, this.speedMS);
  }
}

// ----------------------------------------------------------- traffic
export class TrafficCar {
  constructor(track, lane, speed, s0, model) {
    this.track = track;
    this.lane = lane;               // lateral lane index 0..3
    this.s = s0;
    this.v = speed;                  // m/s
    this.baseV = speed;
    this.model = model;             // car id (for the body)
    this.x = 0; this.z = 0; this.h = 0; this.y = 0;
    this.hit = 0;
    this.lateralOffset = (lane - (LANES_HALF)) * LANE_W;
  }
  step(dt) {
    // slow in front of player-set speed only through the simple IDM-ish rule (see main)
    this.s += this.v * dt;
    const p = this.track.at(this.s, this._p || (this._p = {}));
    const nx = -Math.cos(p.hd), nz = Math.sin(p.hd);
    this.x = p.x + nx * this.lateralOffset;
    this.z = p.z + nz * this.lateralOffset;
    this.y = p.y + 0.25;
    this.h = p.hd;
    this.v += (this.baseV - this.v) * Math.min(1, dt * 0.4);
  }
}
const LANES_HALF = 1.5;
export { ROAD_HALF };
