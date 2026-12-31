// tests/race.test.ts — Unit tests for race mode: checkpoints, laps, rubber-banding.

import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import {
  createRaceCheckpoints,
  RACE_ROUTES,
  computeRubberBandFactor,
  type RaceCheckpointSystem,
} from "../src/core/race";

describe("Race checkpoint system", () => {
  let race: RaceCheckpointSystem;

  beforeEach(() => {
    race = createRaceCheckpoints(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(100, 0, 0),
        new THREE.Vector3(100, 0, 100),
        new THREE.Vector3(0, 0, 100),
      ],
      2, // 2 laps
    );
  });

  describe("Initial state", () => {
    it("Starts at checkpoint 0", () => {
      expect(race.currentCheckpoint).toBe(0);
    });

    it("Starts at lap 0", () => {
      expect(race.lap).toBe(0);
    });

    it("Not finished", () => {
      expect(race.finished).toBe(false);
    });

    it("No lap times recorded", () => {
      expect(race.lapTimes.length).toBe(0);
    });

    it("Has correct number of checkpoints", () => {
      expect(race.checkpoints.length).toBe(4);
    });

    it("Total laps set correctly", () => {
      expect(race.totalLaps).toBe(2);
    });
  });

  describe("Checkpoint progression", () => {
    it("Passing checkpoint advances to next", () => {
      const pos = new THREE.Vector3(0, 0, 0); // At first checkpoint
      race.update(pos, 0.016);
      expect(race.currentCheckpoint).toBe(1);
    });

    it("Checkpoints must be passed in order", () => {
      const pos = new THREE.Vector3(100, 0, 100); // At 3rd checkpoint
      race.update(pos, 0.016);
      // Should NOT advance (haven't passed 1st and 2nd yet)
      expect(race.currentCheckpoint).toBe(0);
    });

    it("Passing all checkpoints completes a lap", () => {
      const positions = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(100, 0, 0),
        new THREE.Vector3(100, 0, 100),
        new THREE.Vector3(0, 0, 100),
      ];
      for (const pos of positions) {
        race.update(pos, 0.016);
      }
      expect(race.lap).toBe(1);
      expect(race.currentCheckpoint).toBe(0);
    });

    it("Completing all laps finishes the race", () => {
      const positions = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(100, 0, 0),
        new THREE.Vector3(100, 0, 100),
        new THREE.Vector3(0, 0, 100),
      ];
      // Lap 1
      for (const pos of positions) race.update(pos, 0.016);
      // Lap 2
      for (const pos of positions) race.update(pos, 0.016);
      expect(race.finished).toBe(true);
    });

    it("Records lap times", () => {
      const positions = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(100, 0, 0),
        new THREE.Vector3(100, 0, 100),
        new THREE.Vector3(0, 0, 100),
      ];
      for (const pos of positions) race.update(pos, 1.0); // 1 second per checkpoint
      expect(race.lapTimes.length).toBe(1);
      expect(race.lapTimes[0]).toBeGreaterThan(0);
    });
  });

  describe("Best lap tracking", () => {
    it("Updates best lap when faster", () => {
      const positions = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(100, 0, 0),
        new THREE.Vector3(100, 0, 100),
        new THREE.Vector3(0, 0, 100),
      ];
      // Lap 1: 4 seconds
      for (const pos of positions) race.update(pos, 1.0);
      const bestAfterLap1 = race.bestLapMs;

      // Lap 2: 2 seconds
      for (const pos of positions) race.update(pos, 0.5);
      expect(race.bestLapMs).toBeLessThan(bestAfterLap1);
    });
  });

  describe("Reset", () => {
    it("Reset clears all state", () => {
      const pos = new THREE.Vector3(0, 0, 0);
      race.update(pos, 1.0);
      race.reset();
      expect(race.currentCheckpoint).toBe(0);
      expect(race.lap).toBe(0);
      expect(race.lapTimes.length).toBe(0);
      expect(race.finished).toBe(false);
    });
  });
});

describe("Race routes", () => {
  it("Has at least 3 routes", () => {
    expect(RACE_ROUTES.length).toBeGreaterThanOrEqual(3);
  });

  it("Each route has checkpoints", () => {
    for (const route of RACE_ROUTES) {
      expect(route.checkpoints.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("Each route has valid laps", () => {
    for (const route of RACE_ROUTES) {
      expect(route.totalLaps).toBeGreaterThan(0);
    }
  });

  it("Each route has reward > 0", () => {
    for (const route of RACE_ROUTES) {
      expect(route.reward).toBeGreaterThan(0);
    }
  });

  it("Routes have unique names", () => {
    const names = RACE_ROUTES.map(r => r.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("Rubber-band AI", () => {
  it("Equal progress returns factor 1.0", () => {
    expect(computeRubberBandFactor(50, 50, 10)).toBe(1.0);
  });

  it("Within dead zone returns factor 1.0", () => {
    expect(computeRubberBandFactor(55, 50, 10)).toBe(1.0);
    expect(computeRubberBandFactor(45, 50, 10)).toBe(1.0);
  });

  it("Player ahead: AI gets boost (>1.0)", () => {
    const factor = computeRubberBandFactor(80, 50, 10);
    expect(factor).toBeGreaterThan(1.0);
  });

  it("AI ahead: AI slows down (<1.0)", () => {
    const factor = computeRubberBandFactor(20, 50, 10);
    expect(factor).toBeLessThan(1.0);
  });

  it("AI boost is capped", () => {
    const factor = computeRubberBandFactor(1000, 0, 10);
    expect(factor).toBeLessThanOrEqual(1.15);
  });

  it("AI slowdown is capped", () => {
    const factor = computeRubberBandFactor(0, 1000, 10);
    expect(factor).toBeGreaterThanOrEqual(0.9);
  });
});
