// ai/driver.ts — Rival/traffic AI: lookahead steering, braking planning, avoidance, overtaking.
// Uses spline representation from ai/spline.ts. Pure: no three.js.

import type { TrackSpline, Vec2 } from "./spline";
import { queryClosest, sampleAtS } from "./spline";

export interface DriverParams {
  /** Max lateral accel the driver targets (fraction of tire limit). 0.85-0.95 realistic. */
  corneringAggression: number;
  /** Lookahead distance scale by speed (m per m/s). */
  lookaheadScale: number;
  /** Shorten lookahead in bends by this factor of curvature. */
  bendLookaheadDamp: number;
  /** Braking deceleration target (m/s²). */
  brakeDecel: number;
  /** Throttle ramp rate (per second) for smooth inputs. */
  throttleRampRate: number;
  /** Weave offset (m) so rivals don't take identical lines. */
  weaveOffset: number;
  /** Top speed the AI targets (m/s). */
  targetTopSpeed: number;
  /** Overtake speed advantage threshold (m/s). */
  overtakeThreshold: number;
}

export const DEFAULT_DRIVER_PARAMS: DriverParams = {
  corneringAggression: 0.90,
  lookaheadScale: 1.8,
  bendLookaheadDamp: 40,
  brakeDecel: 7,
  throttleRampRate: 2.5,
  weaveOffset: 0,
  targetTopSpeed: 55,      // ~200 km/h (tune per rival class)
  overtakeThreshold: 4,
};

export interface DriverState {
  splineS: number;         // arc length on spline
  lateralOffset: number;   // m from centerline (+ left)
  speedMps: number;
  throttle: number;        // 0..1
  brake: number;           // 0..1
  steerTarget: number;     // rad
  steerCurrent: number;    // rad (smoothed)
  overtakeMode: boolean;
  overtakeLane: number;    // -1 left, +1 right
}

export interface DriverInput {
  /** Other rivals' positions (x, y) to avoid. */
  rivals: Vec2[];
  /** Traffic positions to avoid. */
  traffic: Vec2[];
  /** Player position for catch-up (rubber-band), if any. */
  player?: { x: number; y: number; speedMps: number };
}

export function createDriverState(startS: number, speedMps: number, params: Partial<DriverParams> = {}): DriverState {
  return {
    splineS: startS,
    lateralOffset: params.weaveOffset ?? 0,
    speedMps,
    throttle: 0, brake: 0,
    steerTarget: 0, steerCurrent: 0,
    overtakeMode: false, overtakeLane: 0,
  };
}

/**
 * Advance driver AI by dt seconds.
 * Returns new DriverState (immutable step).
 */
export function stepDriver(
  prev: DriverState,
  spline: TrackSpline,
  params: DriverParams,
  input: DriverInput,
  dt: number,
): DriverState {
  // --- Lookahead distance by speed and curvature ---
  const baseLook = Math.max(8, prev.speedMps * params.lookaheadScale);
  const sp0 = sampleAtS(spline, prev.splineS);
  const curvaturePenalty = Math.abs(sp0.k) * params.bendLookaheadDamp;
  const lookahead = Math.max(6, baseLook * (1 - curvaturePenalty * 0.4));

  // --- Target point: ahead on spline + weave offset ---
  const target = sampleAtS(spline, prev.splineS + lookahead);
  const aimX = target.p.x + target.n.x * (params.weaveOffset + prev.lateralOffset);
  const aimY = target.p.y + target.n.y * (params.weaveOffset + prev.lateralOffset);

  // Current position from spline query
  const query = queryClosest(spline, { x: aimX, y: aimY });
  const currentPos = { x: sp0.p.x + sp0.n.x * prev.lateralOffset, y: sp0.p.y + sp0.n.y * prev.lateralOffset };
  const dx = aimX - currentPos.x, dy = aimY - currentPos.y;
  const heading = Math.atan2(prev.speedMps > 0.1 ? Math.sin(Math.atan2(dy, dx)) : sp0.t.y,
                             prev.speedMps > 0.1 ? Math.cos(Math.atan2(dy, dx)) : sp0.t.x);
  const yawToAim = Math.atan2(dy, dx);
  const yawCurrent = Math.atan2(sp0.t.y, sp0.t.x);
  let yawError = yawToAim - yawCurrent;
  while (yawError > Math.PI) yawError -= 2 * Math.PI;
  while (yawError < -Math.PI) yawError += 2 * Math.PI;

  const steerTarget = Math.max(-0.9, Math.min(0.9, yawError * 1.2));

  // --- Braking: plan for upcoming corner ---
  // Look ahead for max curvature and compute braking distance
  let maxCurv = Math.abs(sp0.k);
  for (let ds = 2; ds < Math.min(80, lookahead * 2); ds += 2) {
    const sp = sampleAtS(spline, prev.splineS + ds);
    maxCurv = Math.max(maxCurv, Math.abs(sp.k));
  }
  // Target cornering speed for max curvature: a_lat = v²·k ⇒ v = sqrt(a_lat_max / k)
  const aLatMax = 9.81 * params.corneringAggression;
  const cornerSpeed = maxCurv > 0.01 ? Math.min(params.targetTopSpeed, Math.sqrt(aLatMax / maxCurv)) : params.targetTopSpeed;
  // Braking distance at target decel
  const brakeDist = (prev.speedMps * prev.speedMps - cornerSpeed * cornerSpeed) / (2 * params.brakeDecel);

  const distanceToCorner = 20; // simplified; real impl would integrate curvature to corner apex
  const needsBrake = prev.speedMps > cornerSpeed && distanceToCorner < Math.max(0, brakeDist);

  // --- Avoidance: if a rival/traffic is in lookahead corridor, weave ---
  const obstacles = [...input.rivals, ...input.traffic];
  let avoidOffset = 0;
  for (const obs of obstacles) {
    const oq = queryClosest(spline, obs);
    const ds = (oq.s - prev.splineS + spline.length) % spline.length;
    if (ds > 0 && ds < 30 && Math.abs(oq.lateral - prev.lateralOffset) < 3) {
      // Avoid: shift to opposite side of their lateral offset
      avoidOffset = -Math.sign(oq.lateral - prev.lateralOffset) * 2;
      break;
    }
  }

  // --- Overtake mode ---
  let overtakeMode = prev.overtakeMode;
  let overtakeLane = prev.overtakeLane;
  if (input.player && input.player.speedMps + params.overtakeThreshold < prev.speedMps && Math.abs(prev.lateralOffset) < 1) {
    // Player ahead and slower; initiate overtake
    overtakeMode = true;
    overtakeLane = Math.sign(avoidOffset) || (Math.random() > 0.5 ? 1 : -1);
  }
  if (overtakeMode && Math.abs(prev.lateralOffset - overtakeLane * 2.5) < 0.5) {
    overtakeMode = false;
  }

  // --- Integrate lateral offset ---
  const targetOffset = (overtakeMode ? overtakeLane * 2.5 : 0) + avoidOffset;
  const lateralOffset = prev.lateralOffset + (targetOffset - prev.lateralOffset) * Math.min(1, dt * 3);

  // --- Advance splineS by current speed ---
  const newS = (prev.splineS + prev.speedMps * dt) % spline.length;

  // --- Speed control ---
  const throttleTarget = needsBrake ? 0 : prev.speedMps < cornerSpeed ? 1 : 0.4;
  const brakeTarget = needsBrake ? 1 : 0;
  const throttle = Math.max(0, Math.min(1, prev.throttle + Math.sign(throttleTarget - prev.throttle) * params.throttleRampRate * dt));
  const brake = Math.max(0, Math.min(1, prev.brake + Math.sign(brakeTarget - prev.brake) * params.throttleRampRate * dt));

  // Accelerate/decelerate from throttle/brake (simple longitudinal model)
  const accel = throttle * 3 - brake * params.brakeDecel - prev.speedMps * 0.002;
  const newSpeed = Math.max(0, Math.min(params.targetTopSpeed, prev.speedMps + accel * dt));

  // Smooth steering
  const steerCurrent = prev.steerCurrent + (steerTarget - prev.steerCurrent) * Math.min(1, dt * 6);

  return {
    splineS: newS,
    lateralOffset,
    speedMps: newSpeed,
    throttle, brake,
    steerTarget, steerCurrent,
    overtakeMode, overtakeLane,
  };
}

/** Get world position from driver state (for rendering). */
export function driverWorldPosition(state: DriverState, spline: TrackSpline): Vec2 {
  const sp = sampleAtS(spline, state.splineS);
  return {
    x: sp.p.x + sp.n.x * state.lateralOffset,
    y: sp.p.y + sp.n.y * state.lateralOffset,
  };
}
