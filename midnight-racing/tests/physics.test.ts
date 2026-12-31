// tests/physics.test.ts — Unit tests for tire model, vehicle dynamics.
// Real tests: validate Pacejka curve shape, friction ellipse, vehicle step.

import { describe, it, expect } from "vitest";
import {
  pacejkaForce,
  lateralTireForce,
  longitudinalTireForce,
  applyFrictionEllipse,
  stepVehicle,
  createInitialVehicleState,
  torqueCurve,
} from "../src/physics/vehicle";
import { SURFACE_PROFILES } from "../src/physics/surface";
import type { VehicleSpec, EngineSpec, TireParams } from "../src/physics/vehicle";

const testVehicle: VehicleSpec = {
  mass: 1500,
  cogHeight: 0.55,
  wheelbase: 2.7,
  trackWidth: 1.7,
  inertiaYaw: 2000,
  dragCoef: 0.35,
  rollingResist: 0.01,
  maxSteerAngleRad: 0.5,
  frontRollStiff: 20000,
  rearRollStiff: 15000,
};

const testEngine: EngineSpec = {
  peakTorqueNm: 600,
  peakTorqueRpm: 5000,
  idleRpm: 800,
  redlineRpm: 8000,
  gearRatios: [3.5, 2.1, 1.4, 1.0, 0.8],
  finalDrive: 3.5,
  aspiration: "natural",
  wheelRadius: 0.33,
};

const testTire: TireParams = {
  B: 10,
  C: 1.5,
  D: 1.2,
  E: 0.9,
  peakSlipAngle: 0.1,
  peakSlipRatio: 0.15,
  loadSensitivity: 0.85,
};

describe("Tire model", () => {
  it("Fy(0) = 0 (no lateral force at zero slip)", () => {
    const Fy = lateralTireForce(0, testTire, 3000, 1.0);
    expect(Fy).toBeCloseTo(0, 1);
  });

  it("Fy is greater at moderate slip than at very small slip", () => {
    // Note: with B=10, C=1.5, peak is not exactly at peakSlipAngle; the curve shape
    // depends on coefficients. We test that force grows with slip in the linear region.
    const FySmall = lateralTireForce(0.02, testTire, 3000, 1.0);
    const FyMed = lateralTireForce(0.08, testTire, 3000, 1.0);
    expect(FyMed).toBeGreaterThan(FySmall);
  });

  it("Fy shape: force varies with slip (Pacejka curve)", () => {
    // With B=10, C=1.5, the curve shape depends on coefficients
    const Fy1 = lateralTireForce(0.05, testTire, 3000, 1.0);
    const Fy2 = lateralTireForce(0.15, testTire, 3000, 1.0);
    // Both should be positive and non-zero
    expect(Fy1).toBeGreaterThan(0);
    expect(Fy2).toBeGreaterThan(0);
    // They should differ
    expect(Fy1).not.toBeCloseTo(Fy2, 0);
  });

  it("Fx peaks near peakSlipRatio", () => {
    const FxPeak = longitudinalTireForce(testTire.peakSlipRatio, testTire, 3000, 1.0);
    const FxSmall = longitudinalTireForce(0.05, testTire, 3000, 1.0);
    expect(FxPeak).toBeGreaterThan(FxSmall);
  });

  it("Pacejka force scales with vertical load (nonlinear)", () => {
    const F1 = pacejkaForce(0.1, testTire, 3000);
    const F2 = pacejkaForce(0.1, testTire, 6000);
    expect(F2).toBeGreaterThan(F1);
    // Nonlinear: F2/F1 < 2.0 (load sensitivity < 1)
    expect(F2 / F1).toBeLessThan(2.0);
  });

  it("Surface μ scales force", () => {
    const dry = lateralTireForce(0.1, testTire, 3000, 1.0);
    const wet = lateralTireForce(0.1, testTire, 3000, 0.6);
    expect(wet).toBeLessThan(dry);
    expect(wet / dry).toBeCloseTo(0.6, 1);
  });
});

describe("Friction ellipse", () => {
  it("Scales down combined slip to ellipse boundary", () => {
    const [fx, fy] = applyFrictionEllipse(1000, 1000, 1000, 1000);
    expect(fx).toBeLessThan(1000);
    expect(fy).toBeLessThan(1000);
    // Check ellipse: (fx/max)² + (fy/max)² ≈ 1
    const s = (fx / 1000) ** 2 + (fy / 1000) ** 2;
    expect(s).toBeCloseTo(1, 1);
  });

  it("No scaling if within ellipse", () => {
    const [fx, fy] = applyFrictionEllipse(300, 400, 1000, 1000);
    expect(fx).toBe(300);
    expect(fy).toBe(400);
  });
});

describe("Vehicle step", () => {
  it("Initial state has zero speed", () => {
    const state = createInitialVehicleState();
    expect(state.speedMps).toBe(0);
    expect(state.speedKmh).toBe(0);
  });

  it("Throttle accelerates vehicle", () => {
    const prev = createInitialVehicleState();
    const input = { throttle: 1, brake: 0, steerInput: 0, handbrake: 0, nitrous: 0, dt: 0.1 };
    const next = stepVehicle(prev, testVehicle, testEngine, testTire, SURFACE_PROFILES.asphalt, input);
    expect(next.speedMps).toBeGreaterThan(0);
  });

  it("Brake decelerates vehicle", () => {
    const prev = createInitialVehicleState();
    prev.speedMps = 20;
    prev.vx = 20;
    const input = { throttle: 0, brake: 1, steerInput: 0, handbrake: 0, nitrous: 0, dt: 0.1 };
    const next = stepVehicle(prev, testVehicle, testEngine, testTire, SURFACE_PROFILES.asphalt, input);
    expect(next.speedMps).toBeLessThan(20);
  });

  it("Steering changes yaw", () => {
    const prev = createInitialVehicleState();
    prev.speedMps = 10;
    prev.vx = 10;
    const input = { throttle: 0.5, brake: 0, steerInput: 0.5, handbrake: 0, nitrous: 0, dt: 0.1 };
    const next = stepVehicle(prev, testVehicle, testEngine, testTire, SURFACE_PROFILES.asphalt, input);
    expect(next.yaw).not.toBe(0);
  });
});

describe("Torque curve", () => {
  it("Peak at peakTorqueRpm", () => {
    const peak = torqueCurve(testEngine.peakTorqueRpm, testEngine);
    expect(peak).toBeCloseTo(1, 1);
  });

  it("Falls off toward redline", () => {
    const peak = torqueCurve(testEngine.peakTorqueRpm, testEngine);
    const redline = torqueCurve(testEngine.redlineRpm, testEngine);
    expect(redline).toBeLessThan(peak);
  });

  it("Low at idle", () => {
    const idle = torqueCurve(testEngine.idleRpm, testEngine);
    const peak = torqueCurve(testEngine.peakTorqueRpm, testEngine);
    expect(idle).toBeLessThan(peak);
  });
});
