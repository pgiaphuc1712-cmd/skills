// Arcade-plus vehicle model: planar bicycle model with a Pacejka-style magic-formula tyre,
// friction circle, load transfer, aero downforce, auto gearbox, turbo/supercharger lag,
// nitrous impulse and drift counter-steer assist.
// Conventions (ISO-like): body x forward, y left (positive), yaw rate r positive = turning left (CCW seen from above).
// World mapping (three.js XZ): forward = (cos psi, sin psi); left = (sin psi, -cos psi); psi decreases when turning left.

export const CLASS_TUNING = {
  // Tuner: low mass, high lateral grip, minimal drift slip, rapid turn-in, moderate top speed
  tuner:  { mu: 1.22, muRear: 1.14, driftRearFactor: 0.9,  steerMax: 0.60, steerRate: 7.5, clA: 1.0, cd: 0.29, cgH: 0.46, topMps: 82, turnIn: 1.0, label: 'TUNER' },
  // Muscle: high mass, massive low-end torque, low rear lateral grip -> power slides
  muscle: { mu: 1.04, muRear: 0.80, driftRearFactor: 0.55, steerMax: 0.50, steerRate: 4.0, clA: 0.8, cd: 0.36, cgH: 0.55, topMps: 78, turnIn: 0.7, label: 'MUSCLE' },
  // Exotic: medium mass, balanced grip / drift ratio, high aero efficiency, highest top speed
  exotic: { mu: 1.20, muRear: 1.16, driftRearFactor: 0.7,  steerMax: 0.52, steerRate: 5.2, clA: 2.0, cd: 0.31, cgH: 0.48, topMps: 108, turnIn: 0.85, label: 'EXOTIC' },
};

export const G = 9.81, RHO = 1.225, FRONT_AREA = 2.1;
export const SPEEDBREAKER_TIME = 0.4;
export const NITRO_FORCE = 6200;      // N of forward impulse while nitrous is active
export const NITRO_SECONDS = 4.0;     // total nitrous capacity per run

export function createState(x = 0, z = 0, psi = 0) {
  return { x, z, psi, vx: 0, vy: 0, r: 0, rpm: 800, gear: 1, boost: 0, shift: 0,
           nitroLeft: NITRO_SECONDS, speedbreaker: 0, throttleSmooth: 0, lastAx: 0, lastAy: 0,
           slipAngle: 0, wheelspin: 0, slipRear: 0, offsetAssist: 0, airborne: false };
}

// Pacejka-like simplified magic formula (returns normalized lateral force for slip angle a).
export function tyreMagic(a, B = 9.0, C = 1.35, E = -0.4) {
  const x = B * a;
  return Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
}

export function torqueCurve(spec, rpm) {
  const e = spec.engine;
  if (rpm >= e.redline) return 0;
  if (e.type === 'ev') {
    // flat electric torque to ~5000 rpm, then constant power taper
    const base = rpm < 5000 ? 1 : Math.max(0.25, 5000 / rpm);
    return e.peakTorque * base * (rpm < 40 ? 0.7 : 1);
  }
  const x = (rpm - e.peakRpm) / (e.redline * 0.55);
  const shape = Math.max(0.28, 1 - 0.62 * x * x);
  return e.peakTorque * shape;
}

// One physics substep. input: {throttle, brake, steer(-1..1, +1 left), handbrake, nitro, drift, speedbreaker}
export function step(s, spec, input, dt, tune = CLASS_TUNING[spec.cls]) {
  const e = spec.engine;
  const m = spec.mass;
  const L = spec.wheelbase;
  const a = L * (1 - tune.cgH);      // CG to front axle
  const b = L * tune.cgH;            // CG to rear axle
  const Iz = m * 1.85;
  const sb = input.speedbreaker ? 1 : 0;
  s.speedbreaker = sb;
  const vxE = Math.max(Math.abs(s.vx), 0.8);
  const v = s.vx;

  // ----- steering with rate limit and speed-sensitive lock
  const steerLock = tune.steerMax * (1 - 0.35 * Math.min(1, Math.abs(v) / 60));
  let steerInput = input.steer * steerLock;
  // Drift counter-steer assist: steer toward rear slide to catch the slide
  let assist = 0;
  if (input.drift) {
    const alphaR0 = Math.atan2(s.vy - b * s.r, vxE);
    assist = Math.max(-0.45, Math.min(0.45, 1.1 * alphaR0));
  }
  s.offsetAssist = assist;
  s.steerAng = (s.steerAng ?? 0) + (steerInput + assist - (s.steerAng ?? 0)) * Math.min(1, tune.steerRate * dt * (sb ? 2 : 1));
  const delta = s.steerAng;

  // ----- gearbox
  if (e.type !== 'ev') {
    if (s.rpm > e.redline * 0.93 && s.gear < e.gears.length && s.shift <= 0) { s.gear++; s.shift = 0.32; }
    if (s.rpm < e.redline * 0.36 && s.gear > 1 && s.shift <= 0) { s.gear--; s.shift = 0.2; }
  }
  s.shift = Math.max(0, s.shift - dt);
  const ratio = e.type === 'ev' ? e.gears[0] * e.finalDrive : e.gears[s.gear - 1] * e.finalDrive;
  const wheelR = spec.wheelR;
  s.rpm = Math.max(e.idle, Math.abs(v) / wheelR * ratio * 60 / (2 * Math.PI));
  if (e.type === 'ev') s.rpm = Math.min(e.redline, s.rpm + 300 * Math.abs(input.throttle));

  // ----- forced induction
  if (e.type === 'turbo') {
    const target = Math.min(1, Math.max(0, (s.rpm - 1900) / 2000)) * (input.throttle > 0.2 ? 1 : 0.25);
    s.boost += (target - s.boost) * (1 - Math.exp(-dt / 0.45));   // turbo lag
  } else if (e.type === 'super') {
    s.boost += (Math.min(1, s.rpm / 2000) - s.boost) * (1 - Math.exp(-dt / 0.05));
  } else s.boost = 0;
  const boostGain = e.type === 'turbo' ? 1 + 0.26 * s.boost : e.type === 'super' ? 1 + 0.2 * s.boost : 1;

  // ----- traction force
  s.throttleSmooth += (input.throttle - s.throttleSmooth) * Math.min(1, dt * 12);
  const torque = torqueCurve(spec, s.rpm) * boostGain * (s.powerMul ?? 1);
  let Fd = s.throttleSmooth * torque * ratio / wheelR;
  if (input.nitro && s.nitroLeft > 0) {
    s.nitroLeft = Math.max(0, s.nitroLeft - dt);
    Fd += NITRO_FORCE * (0.6 + 0.4 * Math.min(1, Math.abs(v) / 40));
  }
  if (s.shift > 0) Fd *= 0.2;
  // soft top speed limit (aero + gearing)
  const vtop = tune.topMps * (spec.topScale ?? 1);
  Fd *= Math.max(0, 1 - Math.pow(Math.max(0, v) / vtop, 4));

  // ----- aero + loads
  const q = 0.5 * RHO * Math.max(0, v) * Math.max(0, v);
  const Fdown = q * tune.clA;
  const Fdrag = Math.sign(v) * 0.5 * RHO * tune.cd * FRONT_AREA * v * v * (s.dragMul ?? 1);
  const Frr = Math.sign(v) * 0.012 * m * G * (Math.abs(v) > 0.2 ? 1 : 0);
  const brakeF = input.brake * m * G * 0.95;

  const ax0 = s.lastAx, ay0 = s.lastAy;
  const wtMul = 1 + sb;                     // speedbreaker doubles weight transfer
  const wt = m * ax0 * tune.cgH * L / L * wtMul;   // longitudinal load transfer (N)
  const Nf = Math.max(300, m * G * b / L + Fdown * 0.45 - wt);
  const Nr = Math.max(300, m * G * a / L + Fdown * 0.55 + wt);

  // lateral load transfer lowers effective grip slightly (roll)
  const ltFrac = Math.min(0.25, Math.abs(ay0) * tune.cgH / 9.81 * 0.12 * wtMul);
  let muF = tune.mu * (1 - ltFrac) * (sb ? 2 : 1) ** 0.5 * (sb ? 1.4 : 1);   // steer grip doubled under speedbreaker (effective)
  let muR = tune.muRear * (1 - ltFrac);
  if (input.drift) muR *= tune.driftRearFactor;
  if (input.handbrake) muR *= 0.45;
  muF *= 1.0;

  // ----- tyre slip angles
  const alphaF = Math.atan2(s.vy + a * s.r, vxE) - delta;
  const alphaR = Math.atan2(s.vy - b * s.r, vxE);
  s.slipAngle = Math.atan2(s.vy, vxE);
  s.slipRear = alphaR;

  // friction-circle limited lateral forces
  const capF = muF * Nf, capR = muR * Nr;
  // rear longitudinal (driven) and brake distribution
  const FxRearReq = Fd - brakeF * 0.4;
  const FxRear = Math.max(-capR, Math.min(capR, FxRearReq));
  const wheelspinAmt = Math.max(0, Math.abs(FxRearReq) - capR);
  s.wheelspin = wheelspinAmt;
  const FyRCap = Math.sqrt(Math.max(0, capR * capR - FxRear * FxRear));
  let FyR = -tyreMagic(alphaR) * Math.min(capR, FyRCap * 1.0 + 1e-9);
  FyR = Math.max(-FyRCap, Math.min(FyRCap, FyR));
  const FxFrontBrake = -brakeF * 0.6;
  const FyFCap = Math.sqrt(Math.max(0, capF * capF - FxFrontBrake * FxFrontBrake));
  let FyF = -tyreMagic(alphaF) * capF;
  FyF = Math.max(-FyFCap, Math.min(FyFCap, FyF));

  // rotate front forces by steering angle
  const cd = Math.cos(delta), sd = Math.sin(delta);
  const FxF = FxFrontBrake * cd - FyF * sd;
  const FyFb = FxFrontBrake * sd + FyF * cd;

  const Fx = FxRear + FxF - Fdrag - Frr;
  const Fy = FyR + FyFb;
  const Mz = a * FyFb - b * FyR;

  s.lastAx = Fx / m;
  s.lastAy = Fy / m;
  s.vx += (Fx / m + s.r * s.vy) * dt;
  s.vy += (Fy / m - s.r * s.vx) * dt;
  s.r += (Mz / Iz) * dt;
  // yaw damping for arcade stability (softer on exotic)
  s.r *= 1 - Math.min(0.9, dt * (tune.clA > 1.5 ? 1.4 : 0.9));
  // anti-spin catch: only engages past ~50 deg of body slip, pulls yaw toward the kinematic steady-state
  if (Math.abs(s.slipAngle) > 0.9) {
    const rKin = vxE * Math.tan(Math.max(-0.7, Math.min(0.7, delta))) / L;
    s.r += (rKin - s.r) * Math.min(1, dt * 2.5);
  }
  // low-speed stabilisation: rolling car does not spin up on rest
  if (Math.abs(v) < 0.3 && input.throttle < 0.01 && input.brake < 0.01) { s.vx *= 0.9; s.vy *= 0.9; s.r *= 0.9; }

  // integrate pose (psi decreases for left turns)
  const psi = s.psi;
  const cx = Math.cos(psi), sx = Math.sin(psi);
  s.x += (s.vx * cx + s.vy * sx) * dt;
  s.z += (s.vx * sx - s.vy * cx) * dt;
  s.psi -= s.r * dt;

  s.drifting = Math.abs(s.slipAngle) > 0.17 && Math.abs(v) > 12;
  s.gripLoss = Math.min(1, Math.abs(alphaR) / 0.35);
  return s;
}

// Advance the car by one frame. Speedbreaker scales world time and applies to the car too.
export function advance(s, spec, input, frameDt, tune) {
  const timeScale = input.speedbreaker ? SPEEDBREAKER_TIME : 1;
  const total = frameDt * timeScale;
  const n = Math.max(1, Math.ceil(total / (1 / 240)));
  const h = total / n;
  for (let i = 0; i < n; i++) step(s, spec, input, h, tune);
  return s;
}

export const mps2mph = v => v * 2.23694;
export const mph2mps = v => v / 2.23694;
