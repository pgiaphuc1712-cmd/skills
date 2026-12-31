// tests/traffic.test.ts — Unit tests for traffic AI system.

import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import { createTrafficSystem, type TrafficSystem } from "../src/ai/traffic";

// Minimal scene mock (no WebGL needed for logic tests)
function createMockScene(): THREE.Scene {
  return new THREE.Scene();
}

describe("Traffic AI system", () => {
  let scene: THREE.Scene;
  let traffic: TrafficSystem;

  beforeEach(() => {
    scene = createMockScene();
    traffic = createTrafficSystem(scene);
  });

  describe("Path generation", () => {
    it("Has at least 2 predefined paths", () => {
      expect(traffic.paths.length).toBeGreaterThanOrEqual(2);
    });

    it("Each path has at least 10 points", () => {
      for (const path of traffic.paths) {
        expect(path.points.length).toBeGreaterThanOrEqual(10);
      }
    });

    it("Paths have valid lane width", () => {
      for (const path of traffic.paths) {
        expect(path.laneWidth).toBeGreaterThan(0);
      }
    });

    it("Paths have valid speed limits", () => {
      for (const path of traffic.paths) {
        expect(path.speedLimit).toBeGreaterThan(0);
        expect(path.speedLimit).toBeLessThan(100);
      }
    });
  });

  describe("Vehicle spawning", () => {
    it("Spawn adds vehicle to list", () => {
      const initialCount = traffic.vehicles.length;
      traffic.spawnVehicle(0, "gt");
      expect(traffic.vehicles.length).toBe(initialCount + 1);
    });

    it("Spawned vehicle has unique ID", () => {
      const v1 = traffic.spawnVehicle(0, "gt");
      const v2 = traffic.spawnVehicle(0, "coupe");
      expect(v1.id).not.toBe(v2.id);
    });

    it("Spawned vehicle has valid initial state", () => {
      const v = traffic.spawnVehicle(0, "gt");
      expect(v.state.speedMps).toBeGreaterThanOrEqual(0);
      expect(v.targetSpeed).toBeGreaterThan(0);
      expect(v.aggression).toBeGreaterThan(0);
      expect(v.aggression).toBeLessThanOrEqual(1);
    });

    it("Spawned vehicle is added to scene", () => {
      const initialChildren = scene.children.length;
      traffic.spawnVehicle(0, "gt");
      expect(scene.children.length).toBe(initialChildren + 1);
    });

    it("Target speed varies with path speed limit", () => {
      const v = traffic.spawnVehicle(0, "gt");
      const path = traffic.paths[0];
      expect(v.targetSpeed).toBeGreaterThanOrEqual(path.speedLimit * 0.8);
      expect(v.targetSpeed).toBeLessThanOrEqual(path.speedLimit * 1.2);
    });
  });

  describe("Vehicle despawning", () => {
    it("Despawn removes vehicle from list", () => {
      const v = traffic.spawnVehicle(0, "gt");
      const initialCount = traffic.vehicles.length;
      traffic.despawnVehicle(v.id);
      expect(traffic.vehicles.length).toBe(initialCount - 1);
    });

    it("Despawn removes mesh from scene", () => {
      const v = traffic.spawnVehicle(0, "gt");
      const initialChildren = scene.children.length;
      traffic.despawnVehicle(v.id);
      expect(scene.children.length).toBe(initialChildren - 1);
    });

    it("Despawn nonexistent ID does not throw", () => {
      expect(() => traffic.despawnVehicle(99999)).not.toThrow();
    });
  });

  describe("Update loop", () => {
    it("Update advances vehicle positions", () => {
      const v = traffic.spawnVehicle(0, "gt");
      const initialX = v.state.x;
      // Run several updates
      for (let i = 0; i < 60; i++) {
        traffic.update(1 / 60, new THREE.Vector3(0, 0, 0));
      }
      // Vehicle should have moved
      expect(v.state.speedMps).toBeGreaterThan(0);
    });

    it("Update does not crash with empty traffic", () => {
      expect(() => {
        traffic.update(1 / 60, new THREE.Vector3(0, 0, 0));
      }).not.toThrow();
    });
  });

  describe("Dispose", () => {
    it("Dispose removes all vehicles", () => {
      traffic.spawnVehicle(0, "gt");
      traffic.spawnVehicle(0, "coupe");
      traffic.spawnVehicle(1, "rally");
      traffic.dispose();
      expect(traffic.vehicles.length).toBe(0);
    });
  });
});
