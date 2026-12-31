// physics/drift.ts — Drift scoring logic.
// Pure: no three.js, no DOM. Scores drift angle × speed × time.

import type { VehicleState } from "./vehicle";

export interface DriftScoringState {
  /** Is a drift currently being scored? */
  active: boolean;
  /** Current drift angle (rad). */
  driftAngle: number;
  /** Current banked score (accumulated this run). */
  banked: number;
  /** Current run score (not yet committed). */
  currentRun: number;
  /** Time spent drifting this run (s). */
  runTime: number;
  /** Multiplier from consecutive drifts (stacks). */
  multiplier: number;
  /** Time since last drift ended (s). Used for combo window. */
  timeSinceLastDrift: number;
  /** Last committed score (for UI feedback). */
  lastCommitted: number;
}

export interface DriftConfig {
  /** Minimum drift angle to start scoring (rad). */
  minAngle: number;
  /** Minimum speed to start scoring (m/s). */
  minSpeed: number;
  /** Score per radian per m/s per second. */
  scoreRate: number;
  /** Combo window: if new drift starts within this time, multiplier stacks. */
  comboWindowSec: number;
  /** Max multiplier cap. */
  maxMultiplier: number;
  /** Crash threshold: if lateralG exceeds this, void current run. */
  crashThresholdG: number;
}

export const DEFAULT_DRIFT_CONFIG: DriftConfig = {
  minAngle: 0.25,       // ~14°
  minSpeed: 10,         // 36 km/h
  scoreRate: 100,       // base rate
  comboWindowSec: 1.5,
  maxMultiplier: 5,
  crashThresholdG: 2.5,
};

export function createDriftScoringState(): DriftScoringState {
  return {
    active: false,
    driftAngle: 0,
    banked: 0,
    currentRun: 0,
    runTime: 0,
    multiplier: 1,
    timeSinceLastDrift: 999,
    lastCommitted: 0,
  };
}

/**
 * Advance drift scoring by dt seconds.
 * @param prev Previous drift scoring state.
 * @param vehicle Current vehicle state.
 * @param config Drift scoring config.
 * @param dt Time step (s).
 * @param crashed Whether the vehicle crashed this frame (voids run).
 */
export function stepDriftScoring(
  prev: DriftScoringState,
  vehicle: VehicleState,
  config: DriftConfig,
  dt: number,
  crashed: boolean,
): DriftScoringState {
  const angle = Math.abs(vehicle.driftAngle);
  const speed = vehicle.speedMps;
  const timeSinceLastDrift = prev.timeSinceLastDrift + dt;

  // Crash voids current run
  if (crashed || vehicle.lateralG > config.crashThresholdG) {
    return {
      ...prev,
      active: false,
      currentRun: 0,
      runTime: 0,
      multiplier: 1,
      driftAngle: angle,
      timeSinceLastDrift: 0,
    };
  }

  // Is drift active?
  const isDrifting = angle >= config.minAngle && speed >= config.minSpeed;

  if (isDrifting) {
    // Score accumulates: angle × speed × rate × multiplier × dt
    const scoreDelta = angle * speed * config.scoreRate * prev.multiplier * dt;
    return {
      ...prev,
      active: true,
      driftAngle: angle,
      currentRun: prev.currentRun + scoreDelta,
      runTime: prev.runTime + dt,
      timeSinceLastDrift: 0,
    };
  }

  // Drift ended
  if (prev.active) {
    // Commit current run to banked
    const committed = Math.round(prev.currentRun);
    // Combo check: only stack multiplier if there was a PREVIOUS committed run
    // (first drift in a sequence doesn't combo with itself)
    const multiplier = (prev.banked > 0 || prev.multiplier > 1) && timeSinceLastDrift < config.comboWindowSec
      ? Math.min(config.maxMultiplier, prev.multiplier + 1)
      : prev.multiplier;
    return {
      ...prev,
      active: false,
      banked: prev.banked + committed,
      currentRun: 0,
      runTime: 0,
      multiplier,
      lastCommitted: committed,
      timeSinceLastDrift: 0,
    };
  }

  // Not drifting, not just ended
  return {
    ...prev,
    driftAngle: angle,
    timeSinceLastDrift,
    // Decay multiplier if combo window passed
    multiplier: timeSinceLastDrift > config.comboWindowSec * 2 ? 1 : prev.multiplier,
  };
}

/**
 * Get total score (banked + current run).
 */
export function getTotalDriftScore(state: DriftScoringState): number {
  return state.banked + Math.round(state.currentRun);
}

/**
 * Format score for HUD display (with multiplier badge).
 */
export function formatDriftScore(state: DriftScoringState): { score: number; multiplier: string; status: "banked" | "active" | "idle" } {
  if (state.active) {
    return {
      score: Math.round(state.currentRun),
      multiplier: state.multiplier > 1 ? `×${state.multiplier}` : "",
      status: "active",
    };
  }
  if (state.lastCommitted > 0) {
    return { score: state.lastCommitted, multiplier: "", status: "banked" };
  }
  return { score: state.banked, multiplier: "", status: "idle" };
}
