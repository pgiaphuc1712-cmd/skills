// tests/drift.test.ts — Unit tests for drift scoring and canyon proximity.

import { describe, it, expect } from "vitest";
import {
  createDriftScoringState,
  stepDriftScoring,
  getTotalDriftScore,
  formatDriftScore,
  DEFAULT_DRIFT_CONFIG,
} from "../src/physics/drift";
import {
  createCanyonProximityState,
  stepCanyonProximity,
  formatProximityScore,
  DEFAULT_CANYON_CONFIG,
} from "../src/ai/canyon";
import { createInitialVehicleState } from "../src/physics/vehicle";

describe("Drift scoring", () => {
  it("Initial state has zero score", () => {
    const state = createDriftScoringState();
    expect(state.banked).toBe(0);
    expect(state.currentRun).toBe(0);
    expect(getTotalDriftScore(state)).toBe(0);
  });

  it("No score below min angle", () => {
    const drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.1; // below 0.25 minAngle
    vehicle.speedMps = 20;
    const next = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);
    expect(next.active).toBe(false);
    expect(next.currentRun).toBe(0);
  });

  it("No score below min speed", () => {
    const drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.4;
    vehicle.speedMps = 5; // below 10 minSpeed
    const next = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);
    expect(next.active).toBe(false);
  });

  it("Score accumulates while drifting", () => {
    const drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.4; // above minAngle
    vehicle.speedMps = 25;
    const next = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 1.0, false);
    expect(next.active).toBe(true);
    expect(next.currentRun).toBeGreaterThan(0);
    expect(next.runTime).toBeCloseTo(1.0, 1);
  });

  it("Score scales with angle × speed", () => {
    const drift1 = createDriftScoringState();
    const vehicle1 = createInitialVehicleState();
    vehicle1.driftAngle = 0.3;
    vehicle1.speedMps = 20;
    const next1 = stepDriftScoring(drift1, vehicle1, DEFAULT_DRIFT_CONFIG, 1.0, false);

    const drift2 = createDriftScoringState();
    const vehicle2 = createInitialVehicleState();
    vehicle2.driftAngle = 0.6; // 2× angle
    vehicle2.speedMps = 20;
    const next2 = stepDriftScoring(drift2, vehicle2, DEFAULT_DRIFT_CONFIG, 1.0, false);

    expect(next2.currentRun).toBeGreaterThan(next1.currentRun);
    // Score should be ~2× (angle doubles, speed same)
    expect(next2.currentRun / next1.currentRun).toBeCloseTo(2, 0);
  });

  it("Crash voids current run", () => {
    let drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.4;
    vehicle.speedMps = 25;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 1.0, false);
    expect(drift.currentRun).toBeGreaterThan(0);

    // Crash
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, true);
    expect(drift.active).toBe(false);
    expect(drift.currentRun).toBe(0);
    expect(drift.banked).toBe(0); // not committed
  });

  it("Ending drift commits score to banked", () => {
    let drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.4;
    vehicle.speedMps = 25;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 1.0, false);
    expect(drift.currentRun).toBeGreaterThan(0);

    // Stop drifting
    vehicle.driftAngle = 0.0;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);
    expect(drift.active).toBe(false);
    expect(drift.currentRun).toBe(0);
    expect(drift.banked).toBeGreaterThan(0);
    expect(drift.lastCommitted).toBeGreaterThan(0);
  });

  it("Combo window stacks multiplier", () => {
    let drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();

    // First drift
    vehicle.driftAngle = 0.4;
    vehicle.speedMps = 25;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 1.0, false);

    // End drift
    vehicle.driftAngle = 0.0;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);
    expect(drift.multiplier).toBe(1);

    // Quick second drift (within combo window)
    drift = stepDriftScoring(drift, { ...vehicle, driftAngle: 0.4 }, DEFAULT_DRIFT_CONFIG, 0.1, false);
    vehicle.driftAngle = 0.4;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);

    // End second drift
    vehicle.driftAngle = 0.0;
    drift = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 0.1, false);
    expect(drift.multiplier).toBe(2);
  });

  it("formatDriftScore returns correct status", () => {
    const idle = createDriftScoringState();
    expect(formatDriftScore(idle).status).toBe("idle");

    const drift = createDriftScoringState();
    const vehicle = createInitialVehicleState();
    vehicle.driftAngle = 0.4;
    vehicle.speedMps = 25;
    const active = stepDriftScoring(drift, vehicle, DEFAULT_DRIFT_CONFIG, 1.0, false);
    expect(formatDriftScore(active).status).toBe("active");
  });
});

describe("Canyon proximity", () => {
  it("Initial state has zero score and far gap", () => {
    const state = createCanyonProximityState();
    expect(state.score).toBe(0);
    expect(state.gapM).toBe(50);
    expect(state.dangerZone).toBe(false);
  });

  it("No score beyond max distance", () => {
    const prev = createCanyonProximityState();
    const playerPos = { x: 0, y: 0, z: 0 };
    const rivalPos = { x: 50, y: 0, z: 0 }; // 50m gap (> 40 max)
    const playerVel = { x: 0, y: 0, z: 0 };
    const rivalVel = { x: 0, y: 0, z: 0 };
    const next = stepCanyonProximity(prev, playerPos, rivalPos, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);
    expect(next.score).toBe(0);
  });

  it("Score accumulates when close", () => {
    const prev = createCanyonProximityState();
    const playerPos = { x: 0, y: 0, z: 0 };
    const rivalPos = { x: 10, y: 0, z: 0 }; // 10m gap
    const playerVel = { x: 0, y: 0, z: 0 };
    const rivalVel = { x: 0, y: 0, z: 0 };
    const next = stepCanyonProximity(prev, playerPos, rivalPos, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);
    expect(next.score).toBeGreaterThan(0);
  });

  it("Closer gap = higher score", () => {
    const prev = createCanyonProximityState();
    const playerPos = { x: 0, y: 0, z: 0 };
    const playerVel = { x: 0, y: 0, z: 0 };
    const rivalVel = { x: 0, y: 0, z: 0 };

    const rivalFar = { x: 20, y: 0, z: 0 };
    const nextFar = stepCanyonProximity(prev, playerPos, rivalFar, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);

    const rivalClose = { x: 5, y: 0, z: 0 };
    const nextClose = stepCanyonProximity(prev, playerPos, rivalClose, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);

    expect(nextClose.score).toBeGreaterThan(nextFar.score);
  });

  it("Danger zone triggers at < 3m", () => {
    const prev = createCanyonProximityState();
    const playerPos = { x: 0, y: 0, z: 0 };
    const rivalPos = { x: 2, y: 0, z: 0 }; // 2m gap (< 3 threshold)
    const playerVel = { x: 0, y: 0, z: 0 };
    const rivalVel = { x: 0, y: 0, z: 0 };
    const next = stepCanyonProximity(prev, playerPos, rivalPos, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 0.1);
    expect(next.dangerZone).toBe(true);
  });

  it("Nitrous refill rate scales with proximity", () => {
    const prev = createCanyonProximityState();
    const playerPos = { x: 0, y: 0, z: 0 };
    const playerVel = { x: 0, y: 0, z: 0 };
    const rivalVel = { x: 0, y: 0, z: 0 };

    const rivalFar = { x: 30, y: 0, z: 0 };
    const nextFar = stepCanyonProximity(prev, playerPos, rivalFar, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);

    const rivalClose = { x: 5, y: 0, z: 0 };
    const nextClose = stepCanyonProximity(prev, playerPos, rivalClose, playerVel, rivalVel, DEFAULT_CANYON_CONFIG, 1.0);

    expect(nextClose.nitrousRefillRate).toBeGreaterThan(nextFar.nitrousRefillRate);
  });

  it("formatProximityScore returns correct status", () => {
    const far = createCanyonProximityState();
    far.gapM = 30;
    expect(formatProximityScore(far).status).toBe("far");

    const close = createCanyonProximityState();
    close.gapM = 8;
    expect(formatProximityScore(close).status).toBe("close");

    const danger = createCanyonProximityState();
    danger.gapM = 2;
    danger.dangerZone = true;
    expect(formatProximityScore(danger).status).toBe("danger");
  });
});
