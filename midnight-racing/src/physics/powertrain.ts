// physics/powertrain.ts — Aspiration-specific engine behavior layered on top of vehicle.ts.
// Pure: handles turbo spool, supercharger whine, EV instant-torque, hybrid blending.
import type { EngineSpec } from "./vehicle";

export interface PowertrainState {
  boostPsi: number;        // turbo/supercharger manifold pressure (0..20)
  spoolTarget: number;     // target boost (from throttle)
  boostLagTau: number;     // seconds; turbo 0.4-0.8, SC 0.05, EV 0
  evMotorFrac: number;     // hybrid: 0..1 ICE fraction
  regenBrakeNm: number;    // EV regen braking torque
}

export function createPowertrainState(e: EngineSpec): PowertrainState {
  return {
    boostPsi: 0,
    spoolTarget: 0,
    boostLagTau:
      e.aspiration === "turbo" ? 0.6 :
      e.aspiration === "supercharged" ? 0.05 : 0,
    evMotorFrac: e.aspiration === "ev" ? 1 : 0,
    regenBrakeNm: e.aspiration === "ev" ? 120 : e.aspiration === "supercharged" ? 0 : 0,
  };
}

/**
 * Advance boost/spool toward throttle target. Returns updated state.
 */
export function stepPowertrain(
  prev: PowertrainState,
  e: EngineSpec,
  throttle: number,
  rpm: number,
  dt: number,
): PowertrainState {
  const target =
    e.aspiration === "turbo" ? throttle * 18 :
    e.aspiration === "supercharged" ? throttle * 12 * (rpm / e.redlineRpm) :
    0;
  const tau = Math.max(0.001, prev.boostLagTau);
  const alpha = 1 - Math.exp(-dt / tau);
  const boostPsi = prev.boostPsi + (target - prev.boostPsi) * alpha;
  return {
    ...prev,
    boostPsi,
    spoolTarget: target,
  };
}

/**
 * Torque modifier from boost (additive % on top of base torqueCurve).
 */
export function boostTorqueModifier(boostPsi: number): number {
  return 1 + boostPsi * 0.04; // +4% per psi of boost (tune)
}

/**
 * BOV timing: opens on throttle lift from high boost. Returns probability/fraction (0..1)
 * of valve event this frame (used by audio).
 */
export function bovEvent(prev: PowertrainState, throttleNow: number, dt: number): number {
  if (prev.boostLagTau < 0.1) return 0; // no BOV on SC/EV
  if (prev.boostPsi < 6) return 0;
  if (throttleNow >= 0.3) return 0;
  // Sharp lift → flutter
  return Math.min(1, dt * 15 * (prev.boostPsi / 20));
}
