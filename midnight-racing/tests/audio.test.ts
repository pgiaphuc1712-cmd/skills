// tests/audio.test.ts — Unit tests for engine audio DSP.
// Real tests: validate firing frequency, BOV timing, Doppler shift.

import { describe, it, expect } from "vitest";
import { computeFiringFrequency, shouldTriggerBOV } from "../src/audio/engine";
import { computeDopplerShift } from "../src/audio/world";

describe("Engine audio DSP", () => {
  it("Firing frequency at 800 RPM for 4-cyl = 26.67 Hz", () => {
    const f = computeFiringFrequency(800, 4);
    expect(f).toBeCloseTo(26.67, 1);
  });

  it("Firing frequency at 6000 RPM for 8-cyl = 400 Hz", () => {
    const f = computeFiringFrequency(6000, 8);
    expect(f).toBeCloseTo(400, 0);
  });

  it("Firing frequency scales linearly with RPM", () => {
    const f1 = computeFiringFrequency(3000, 6);
    const f2 = computeFiringFrequency(6000, 6);
    expect(f2 / f1).toBeCloseTo(2, 2);
  });

  it("BOV triggers on throttle lift from high boost", () => {
    const triggered = shouldTriggerBOV(0.8, 0.1, 10);
    expect(triggered).toBe(true);
  });

  it("BOV does not trigger at low boost", () => {
    const triggered = shouldTriggerBOV(0.8, 0.1, 3);
    expect(triggered).toBe(false);
  });

  it("BOV does not trigger without throttle lift", () => {
    const triggered = shouldTriggerBOV(0.6, 0.6, 10);
    expect(triggered).toBe(false);
  });
});

describe("Doppler shift", () => {
  it("Approaching source: frequency increases", () => {
    const base = 440;
    const shifted = computeDopplerShift(30, base);
    expect(shifted).toBeGreaterThan(base);
  });

  it("Receding source: frequency decreases", () => {
    const base = 440;
    const shifted = computeDopplerShift(-30, base);
    expect(shifted).toBeLessThan(base);
  });

  it("Stationary source: no shift", () => {
    const base = 440;
    const shifted = computeDopplerShift(0, base);
    expect(shifted).toBeCloseTo(base, 1);
  });
});
